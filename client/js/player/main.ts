import { h, clear, toast, wheelScrollsX, type Child } from '../common/dom.js';
import { loadI18n, t, fmt, points } from '../common/i18n.js';
import { connect, serverNow } from '../common/ws.js';
import {
  avatarEl,
  faceEl,
  emojiImg,
  iconImg,
  rawEmojiImg,
  iconText,
  gameIcon,
  emoteImg,
  refreshChangedPlayers,
  reactAvatars,
} from '../common/pixel.js';
import { cutoutEditor } from './editor.js';
import { createRemote } from './remote.js';
import { createReporter } from './report.js';
import { createArcade } from './arcade/index.js';
import { motionState, onMotionChange, probeMotion, requestMotion } from '../common/motion.js';
import { keepScreenOn } from '../common/wakelock.js';
import { createAttention } from '../common/attention.js';
import { emotionFaces, wardrobe } from './wardrobe.js';
import { BUILDS, type Build } from '/shared/items.js';
import {
  unknownPlayer,
  type ApiCall,
  type GameScreen,
  type PlayerApi,
  type PlayerModule,
} from '../common/api.js';
import type { Connection } from '../common/ws.js';
import type {
  AchievementInfo,
  Emote,
  PlayerRoomMsg,
  PlayerToServer,
  PlayerView,
  ProfileAchievement,
  ProfileDetails,
  PublicProfile,
  ServerToPlayer,
  StatLine,
} from '/shared/protocol.js';
import { wordmark } from '../common/brand.js';

await loadI18n();
// the phone is the controller: its screen should not go dark during a game
keepScreenOn();

const app = document.getElementById('app')!;
const state = {
  me: null as PublicProfile | null,
  emotes: [] as Emote[],
  palette: [] as string[],
  room: null as PlayerRoomMsg | null,
  view: null as PlayerView | null,
  ws: null as Connection<PlayerToServer> | null,
  /** the lobby code (also the address: /join/ABCDE) */
  code: null as string | null,
  /** the profile editor is open (game updates don't close it) */
  editing: false,
  /** taken out of the lobby for being idle */
  idle: false,
  /** gold, stats & achievements for the lobby screen (loaded when the lobby shows up) */
  details: null as ProfileDetails | null,
};

const vibrate = (p: number | number[]) => {
  try {
    navigator.vibrate?.(p);
  } catch {
    /* ignore */
  }
};

const call: ApiCall = async (method, url, body, raw = false) => {
  const headers: Record<string, string> = {};
  const opts: RequestInit = { method, headers };
  if (body !== undefined) {
    if (raw) {
      opts.body = body as Blob;
      headers['Content-Type'] = (body as Blob).type || 'application/octet-stream';
    } else {
      opts.body = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
    }
  }
  const res = await fetch(url, opts);
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  return { ok: res.ok, status: res.status, ...data };
};

// =================================================================== layout

/** An achievement toast (from the server or from the arcade). */
function showAchievement(ach: AchievementInfo) {
  vibrate([60, 40, 60]);
  toast(ach.name, { icon: emojiImg(ach.icon, 32), ms: 4000, cls: 'ach-toast' })
    .querySelector('span')
    ?.prepend(h('div.toast-kicker', t(ach.first ? 'player.achUnlocked' : 'player.achAgain')));
  // achievements can unlock shop items
  if (ach.items?.length)
    toast(t('shop.newItems', { items: ach.items.join(', ') }), {
      icon: emojiImg('🎁', 28),
      ms: 6000,
    });
}

const header = h('header.p-header');
const main = h('main.p-main');
const emoteBar = h('nav.emote-bar.hidden');
// PCs: the mouse wheel turns the pages of the emote bar
wheelScrollsX(emoteBar, { page: true });
app.append(header, main, emoteBar);

// 🕹️ minigames for waiting times
const arcade = createArcade({ call, onAchievement: showAchievement, vibrate });
const remote = createRemote({ send: (m) => state.ws?.send(m), room: () => state.room });
// 🚩 for VIPs: problem reports as prefilled GitHub issues (the screen goes into the report)
const reporter = createReporter({
  send: (m) => state.ws?.send({ t: 'vip', cmd: m }),
  screen: () => {
    const v = state.view;
    if (state.editing) return 'Profil-Editor';
    if (!v) return 'Verbinden';
    if (v.screen !== 'game') return v.screen;
    const d = v.data as { screen?: string } | null;
    return `${v.game}/${d?.screen ?? '?'}${v.audience ? ' (Zuschauer)' : ''}`;
  },
});

function setHeader(withProfile: boolean) {
  header.classList.remove('hidden');
  clear(header).append(wordmark('p-logo'));
  // signed out, other profile, idle …: the arcade closes with the profile
  if (!withProfile) arcade.close();
  if (withProfile && state.me) {
    header.append(
      h(
        'div.row',
        state.me.vip
          ? h(
              'button.btn.ghost.small.report-btn',
              {
                onclick: () => reporter.open(),
                'aria-label': t('report.button'),
                title: t('report.button'),
              },
              emojiImg('🚩', 22),
            )
          : null,
        state.me.vip
          ? h(
              'button.btn.yellow.small.remote-btn',
              { onclick: () => remote.open(), 'aria-label': t('remote.title') },
              iconImg('remote', 22),
            )
          : null,
        h(
          'button.btn.ghost.small.arcade-btn',
          {
            onclick: () => arcade.open(),
            'aria-label': t('arcade.button'),
            title: t('arcade.button'),
          },
          emojiImg('🕹️', 22),
        ),
        h(
          'button.profile-btn',
          { onclick: openProfileSheet, 'aria-label': t('player.stats') },
          faceEl(state.me, 40),
        ),
      ),
    );
  }
}

function screen(...children: Node[]) {
  clear(main).append(...children);
  main.scrollTop = 0;
}

// ===================================================================== boot

async function boot(code: string | null = null) {
  // the lobby code comes from the code entry, the address (/join/ABCDE, e.g. from the QR code) or ?k=ABCDE
  const params = new URLSearchParams(location.search);
  const k =
    (
      code ||
      location.pathname.match(/^\/join\/([A-Za-z]{5})$/)?.[1] ||
      params.get('k') ||
      ''
    ).toUpperCase() || null;
  // /?host: straight to the host login (a host screen whose login expired sends us here)
  if (!k && params.has('host')) {
    history.replaceState(null, '', '/');
    return showHostLogin();
  }
  let me = await call('GET', '/api/me');
  let codeError: string | null = null;
  if (k && (!me.authed || me.room !== k)) {
    const r = await call('POST', '/api/auth', { code: k });
    if (r.ok) me = await call('GET', '/api/me');
    else codeError = r.error || null;
  }
  if (!me.authed || (k && me.room !== k)) {
    // the code didn't work (wrong, lobby closed, too many tries): the code entry, not the start page
    history.replaceState(null, '', '/');
    return k ? showCodeEntry(codeError, codeError === 'too_many' ? k : '') : showLanding();
  }
  // the start page offers HOST / JOIN – also to a phone that is still in a lobby
  if (!k) return showLanding(me.room);
  // the address bar shows the lobby
  state.code = me.room;
  history.replaceState(null, '', `/join/${me.room}`);
  state.emotes = me.emotes || [];
  state.palette = me.palette || [];
  if (!me.profile) return showProfilePicker();
  state.me = me.profile;
  startPlaying();
}

// ================================================================ start page

/** The start page: HOST (a VIP opens a lobby for the TV) or JOIN (enter a lobby code). */
function showLanding(room: string | null = null) {
  setHeader(false);
  emoteBar.classList.add('hidden');
  history.replaceState(null, '', '/');
  const join = () => {
    // still in an open lobby: straight back into it
    if (room) {
      history.replaceState(null, '', `/join/${room}`);
      return boot();
    }
    showCodeEntry();
  };
  // three equal options, each with a short explanation below
  const option = (cls: string, icon: string, label: string, hint: string, onclick: () => void) =>
    h(
      'div.landing-opt',
      h(
        `button.btn.block.big.landing-btn.${cls}`,
        { onclick },
        emojiImg(icon, 28),
        h('span', label),
      ),
      h('div.muted.landing-hint', hint),
    );
  screen(
    h(
      'div.p-center.landing-page',
      h('div.landing-head', wordmark('big-logo'), h('div.landing-tagline', t('app.tagline'))),
      h(
        'div.col.landing',
        option(
          'yellow',
          '📱',
          t('landing.join'),
          room ? t('landing.backTo', { code: room }) : t('landing.joinHint'),
          join,
        ),
        option('cyan', '📺', t('landing.host'), t('landing.hostHint'), () => showHostLogin()),
        option('pink', '🎬', t('landing.demo'), t('landing.demoHint'), showDemoPicker),
      ),
    ),
  );
  // the start page is full screen: no header bar
  header.classList.add('hidden');
}

// ================================================================ host login

/** HOST: pick your VIP profile – a host login that is still valid needs no PIN. */
async function showHostLogin() {
  setHeader(false);
  emoteBar.classList.add('hidden');
  screen(h('div.muted.blink.center', t('common.loading')));
  const r = await call('GET', '/api/host/vips');
  const vips = (r.vips || []) as PublicProfile[];
  const list = h('div.profile-list');
  for (const p of vips) {
    const current = p.id === r.current;
    list.append(
      h(
        'button.card.profile-item',
        { onclick: () => (current ? openLobbyAs(p) : showHostPin(p)) },
        faceEl(p, 44),
        h('span', p.name),
        current
          ? h('span.chip.host-current', t('host.loggedIn'))
          : h('span.vip-star', { title: 'VIP' }, emojiImg('⭐', 18)),
      ),
    );
  }
  if (!vips.length) list.append(h('div.muted', t('host.noVips')));
  screen(
    h(
      'div.col',
      h('h2', emojiImg('📺', 22), ` ${t('host.title')}`),
      h('div.muted', t('host.hint')),
      list,
      h('button.btn.block.ghost', { onclick: () => showLanding() }, t('common.back')),
    ),
  );
}

/** Logs in as the VIP (with the PIN, unless the session is still valid) and opens a new lobby. */
async function openLobbyAs(
  p: PublicProfile,
  pin?: string,
): Promise<{ ok: boolean; error?: string; retry?: number }> {
  const r = await call('POST', '/api/host/login', { id: p.id, pin });
  if (!r.ok) return r;
  const l = await call('POST', '/api/host/lobby');
  if (!l.ok) {
    toast(t('errors.generic'), { cls: 'err' });
    return l;
  }
  location.href = `/host/${l.code}`;
  return l;
}

function showHostPin(p: PublicProfile) {
  const pin = pinInput('current-password');
  const err = h('div.err');
  const submit = async () => {
    err.textContent = '';
    const r = await openLobbyAs(p, pin.value);
    if (!r.ok) {
      err.textContent = pinError(r);
      pin.value = '';
      vibrate(120);
    }
  };
  screen(
    pinForm(
      p.name,
      submit,
      h('h2', emojiImg('📺', 22), ` ${t('host.title')}`),
      h('div.vip-who', faceEl(p, 56), h('b', p.name)),
      h('label.lbl', t('player.pin')),
      pin,
      err,
      h('button.btn.block.yellow', { type: 'submit' }, t('host.open')),
      h(
        'button.btn.block.ghost',
        { type: 'button', onclick: () => showHostLogin() },
        t('common.back'),
      ),
    ),
  );
  setTimeout(() => pin.focus(), 100);
}

// ================================================================= VIP PINs
// The PIN screens are real forms with the VIP's name as a hidden username, so the browser offers to
// save the PIN as this VIP's password (and fills it in next time). The lobby code is never part of
// such a form and has autocomplete off – it must not end up in the password manager.

/** A PIN field: `current-password` to log in, `new-password` when the VIP picks a new PIN. */
function pinInput(autocomplete: 'current-password' | 'new-password') {
  const el = h('input.input.code-input', {
    type: 'password',
    name: autocomplete === 'new-password' ? 'new-pin' : 'pin',
    inputmode: 'numeric',
    maxlength: '8',
    placeholder: '••••',
    autocomplete,
  });
  el.addEventListener('input', () => {
    el.value = el.value.replace(/\D/g, '');
  });
  return el;
}

/** A form around PIN fields: Enter or the submit button send it, the hidden username names the VIP. */
function pinForm(name: string, submit: () => void | Promise<void>, ...children: Child[]) {
  return h(
    'form.col',
    {
      onsubmit: (e) => {
        e.preventDefault();
        submit();
      },
    },
    h('input', {
      type: 'text',
      name: 'username',
      autocomplete: 'username',
      value: name,
      readOnly: true,
      hidden: true,
      tabindex: '-1',
      'aria-hidden': 'true',
    }),
    ...children,
  );
}

/** The message for a refused PIN: wrong, or locked after too many wrong tries. */
function pinError(r: { error?: string; retry?: number }) {
  return r.error === 'locked' || r.error === 'too_many'
    ? t('player.pinLocked', { min: Math.max(1, Math.ceil((r.retry || 60) / 60)) })
    : t('player.badPin');
}

// =============================================================== code entry

function showCodeEntry(error: string | null = null, prefill = '') {
  setHeader(false);
  emoteBar.classList.add('hidden');
  // the lobby code is no password: keep it out of password managers (unlike the VIP PIN forms)
  const input = h('input.input.code-input', {
    name: 'lobby-code',
    maxlength: '5',
    autocomplete: 'off',
    'data-1p-ignore': 'true',
    'data-lpignore': 'true',
    autocapitalize: 'characters',
    spellcheck: 'false',
    value: prefill,
    placeholder: '•••••',
  });
  const err = h(
    'div.err',
    error ? t(error === 'too_many' ? 'player.tooMany' : 'player.badCode') : '',
  );
  const submit = async () => {
    const code = input.value.trim().toUpperCase();
    if (!code) return;
    const r = await call('POST', '/api/auth', { code });
    if (!r.ok) {
      err.textContent = t(r.error === 'too_many' ? 'player.tooMany' : 'player.badCode');
      input.classList.add('shake');
      vibrate(120);
      setTimeout(() => input.classList.remove('shake'), 400);
      return;
    }
    // straight into the lobby (the address bar is "/" here – boot() without a code would show the start page)
    history.replaceState(null, '', `/join/${r.room}`);
    boot(r.room);
  };
  input.addEventListener('input', () => {
    input.value = input.value.toUpperCase().replace(/[^A-Z]/g, '');
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submit();
  });
  screen(
    h(
      'div.p-center',
      wordmark('big-logo'),
      h(
        'div.panel.col',
        h('h2', t('player.enterCode')),
        input,
        err,
        h('button.btn.block.yellow', { onclick: submit }, t('player.join')),
        h('div.muted', t('player.codeHint')),
      ),
      h('button.btn.block.ghost', { onclick: () => showLanding() }, t('common.back')),
    ),
  );
  setTimeout(() => input.focus(), 100);
}

// ================================================================= demo mode

/** Demo mode: no room code needed – pick a game and watch four bots play it (max. 60 s). */
async function showDemoPicker() {
  setHeader(false);
  emoteBar.classList.add('hidden');
  screen(h('div.muted.blink.center', t('common.loading')));
  const r = await call('GET', '/api/demo');
  const list = h('div.demo-list');
  for (const g of (r.games || []) as DemoGame[]) {
    list.append(
      h(
        'button.card.demo-game',
        { onclick: () => openDemo(g) },
        gameIcon(g.id, 36, g.icon),
        h('div.grow', h('div.demo-gname', g.name), h('div.muted.demo-gtag', g.tagline)),
      ),
    );
  }
  if (!r.games?.length) list.append(h('div.muted', t('demo.off')));
  screen(
    h(
      'div.col',
      h('h2', emojiImg('🎬', 22), ` ${t('demo.title')}`),
      h('div.muted', t('demo.hint')),
      list,
      h('button.btn.block.ghost', { onclick: () => showLanding() }, t('common.back')),
    ),
  );
}

interface DemoGame {
  id: string;
  icon: string;
  name: string;
  tagline: string;
}

/** The demo runs in an iframe at TV size (1600×900) that is scaled to fit the screen. */
function openDemo(g: DemoGame) {
  const frame = h('iframe.demo-frame', {
    src: `/demo.html?game=${encodeURIComponent(g.id)}`,
    title: g.name,
    allow: 'autoplay',
  });
  const stage = h('div.demo-stage', frame);
  const after = h(
    'div.demo-after.hidden',
    h(
      'button.btn.yellow',
      {
        onclick: () => {
          close();
          openDemo(g);
        },
      },
      emojiImg('🔁', 18),
      t('demo.again'),
    ),
    h('button.btn.cyan', { onclick: () => close() }, emojiImg('🎬', 18), t('demo.other')),
  );
  const overlay = h(
    'div.demo-overlay',
    stage,
    h(
      'button.btn.ghost.small.demo-close',
      { onclick: () => close(), 'aria-label': t('common.close') },
      '✕',
    ),
    after,
    h('div.demo-rotate', t('demo.rotate')),
  );
  const fit = () => {
    const s = Math.min(window.innerWidth / 1600, (window.innerHeight - 8) / 900);
    stage.style.transform = `scale(${s})`;
    stage.style.left = `${(window.innerWidth - 1600 * s) / 2}px`;
    stage.style.top = `${(window.innerHeight - 900 * s) / 2}px`;
  };
  const onMsg = (e: MessageEvent) => {
    if (e.origin === location.origin && e.data?.partyslopDemo === 'end')
      after.classList.remove('hidden');
  };
  function close() {
    window.removeEventListener('resize', fit);
    window.removeEventListener('message', onMsg);
    overlay.remove();
  }
  window.addEventListener('resize', fit);
  window.addEventListener('message', onMsg);
  document.body.append(overlay);
  fit();
}

// ============================================================ profile picker

async function showProfilePicker() {
  setHeader(false);
  emoteBar.classList.add('hidden');
  state.ws?.close();
  state.ws = null;
  screen(h('div.muted.blink.center', t('common.loading')));
  const r = await call('GET', '/api/profiles/free');
  if (r.status === 401) return showCodeEntry();
  const list = h('div.profile-list');
  for (const p of (r.profiles || []) as PublicProfile[]) {
    list.append(
      h(
        'button.card.profile-item',
        {
          onclick: async () => {
            // VIP profiles are protected by a PIN
            if (p.vip) return showVipLogin(p);
            const c = await call('POST', '/api/profile/claim', { id: p.id });
            if (!c.ok) {
              toast(
                t(
                  c.error === 'taken'
                    ? 'player.taken'
                    : c.error === 'vip'
                      ? 'player.vipOnly'
                      : 'errors.generic',
                ),
                { cls: 'err' },
              );
              showProfilePicker();
              return;
            }
            state.me = c.profile;
            startPlaying();
          },
        },
        faceEl(p, 44),
        h('span', p.name),
        p.vip ? h('span.vip-star', { title: 'VIP' }, emojiImg('⭐', 18)) : null,
        p.guest ? h('span.chip', t('player.guest')) : null,
      ),
    );
  }
  if (!r.profiles?.length) list.append(h('div.muted', t('player.noFree')));
  // the VIP can lock new profiles for a lobby (big parties): existing profiles and guests only
  const canCreate = r.newProfiles !== false;
  const col = h(
    'div.col',
    h('h2', t('player.whoAreYou')),
    h('div.muted', t(canCreate ? 'player.pickProfile' : 'player.newProfilesOff')),
  );
  if (canCreate)
    col.append(
      h(
        'button.btn.block.yellow',
        { onclick: () => showProfileEditor('create') },
        t('player.newProfile'),
      ),
    );
  col.append(
    h(
      'button.btn.block.cyan',
      { onclick: () => showProfileEditor('guest') },
      emojiImg('👤', 18),
      t('player.playAsGuest'),
    ),
    h('div.muted.small-hint', t('player.guestHint')),
    list,
  );
  // or just watch: the TV picture on this device (read-only, /tv/<CODE>)
  if (state.code)
    col.append(
      h('a.btn.block.ghost', { href: `/tv/${state.code}` }, emojiImg('📺', 18), t('viewer.open')),
      h('div.muted.small-hint', t('viewer.hint')),
    );
  screen(col);
}

// =============================================================== VIP login

/** A VIP profile from the list: taken with its PIN. */
function showVipLogin(p: PublicProfile) {
  const pin = pinInput('current-password');
  const err = h('div.err');
  const submit = async () => {
    err.textContent = '';
    const r = await call('POST', '/api/profile/vip', { id: p.id, pin: pin.value });
    if (!r.ok) {
      // too many wrong PINs lock the login for a while
      err.textContent = pinError(r);
      pin.value = '';
      vibrate(120);
      return;
    }
    // the form leaves the page: the browser now offers to save the PIN
    state.me = r.profile;
    startPlaying();
  };
  screen(
    pinForm(
      p.name,
      submit,
      h('h2', emojiImg('⭐', 22), ` ${t('player.vipLogin')}`),
      h('div.vip-who', faceEl(p, 56), h('b', p.name)),
      h('div.muted', t('player.vipHint')),
      h('label.lbl', t('player.pin')),
      pin,
      err,
      h('button.btn.block.yellow', { type: 'submit' }, t('player.join')),
      h('button.btn.block.ghost', { type: 'button', onclick: showProfilePicker }, t('common.back')),
    ),
  );
  setTimeout(() => pin.focus(), 100);
}

/** Profile sheet of a VIP: change the own PIN (needs the current one; the admin can still reset it). */
function changePinSection(name: string, done: () => void) {
  const current = pinInput('current-password');
  const next = pinInput('new-password');
  const again = pinInput('new-password');
  const err = h('div.err');
  const submit = async () => {
    err.textContent = '';
    if (!/^\d{4,8}$/.test(next.value)) {
      err.textContent = t('player.pinFormat');
      return;
    }
    if (next.value !== again.value) {
      err.textContent = t('player.pinMismatch');
      again.value = '';
      return;
    }
    const r = await call('POST', '/api/profile/pin', { current: current.value, pin: next.value });
    if (!r.ok) {
      err.textContent = r.error === 'bad_new_pin' ? t('player.pinFormat') : pinError(r);
      current.value = '';
      vibrate(120);
      return;
    }
    toast(t('player.pinChanged'), { icon: emojiImg('🔑', 18) });
    // closing the sheet removes the form: the browser offers to update the saved PIN
    done();
  };
  return h(
    'details.game-group.pin-change',
    h('summary', emojiImg('🔑', 20), h('span.grow', t('player.changePin'))),
    pinForm(
      name,
      submit,
      h('label.lbl', t('player.currentPin')),
      current,
      h('label.lbl', t('player.newPin')),
      next,
      h('label.lbl', t('player.newPinAgain')),
      again,
      err,
      h('button.btn.block.yellow', { type: 'submit' }, t('player.savePin')),
    ),
  );
}

// ============================================================ profile editor

/** In the profile editor during a game: a sticky bar back to the game (pulses on news). */
const gameBar = h(
  'button.btn.cyan.block.editor-game-bar.hidden',
  { onclick: () => resumeView() },
  emojiImg('🎮', 20),
  t('player.backToGame'),
);
function updateGameBar(news = false) {
  const inGame = !!state.editing && !!state.room && state.room.phase !== 'lobby';
  gameBar.classList.toggle('hidden', !inGame);
  if (inGame && news) {
    gameBar.classList.remove('pulse');
    void gameBar.offsetWidth;
    gameBar.classList.add('pulse');
  }
}

type DraftImage = { kind: 'keep' } | { kind: 'blob'; blob: Blob } | { kind: 'none' };

/** create: a saved profile, guest: a profile only for this lobby, edit: the current profile. */
function showProfileEditor(mode: 'create' | 'guest' | 'edit') {
  leaveView();
  // room/game updates (e.g. after equipping an item) must not close the editor – see renderView
  state.editing = mode === 'edit';
  setHeader(mode === 'edit');
  emoteBar.classList.add('hidden');
  const base = mode === 'edit' ? state.me : null;
  const draft = {
    name: base?.name || '',
    color:
      base?.color || state.palette[Math.floor(Math.random() * state.palette.length)] || '#ff4f9a',
    build: (base?.build || 'normal') as Build,
    image: { kind: 'keep' } as DraftImage,
    previewUrl: base?.avatar || null,
  };

  const previewBox = h('div.editor-preview-box');
  const drawPreview = () => {
    const live = state.me;
    // no emotion selfies here: the "happy" one would hide the main picture being edited
    clear(previewBox).append(
      avatarEl(
        {
          name: draft.name,
          color: draft.color,
          build: draft.build,
          avatar: draft.previewUrl,
          equip: live?.equip,
          title: live?.title,
        },
        { pose: 'happy', scale: 4, name: true },
      ),
    );
  };
  // emotion selfies and the wardrobe save at once (they need an existing profile)
  const onProfile = (p: PublicProfile) => {
    state.me = p;
    drawPreview();
  };
  const extras =
    mode === 'edit'
      ? [
          h('h3', t('player.emotions')),
          emotionFaces({
            call,
            me: () => ({ ...state.me!, color: draft.color, build: draft.build }),
            onProfile,
          }),
          h('h3', t('shop.title')),
          wardrobe({
            call,
            me: () => ({ ...state.me!, color: draft.color, build: draft.build }),
            onProfile,
          }),
        ]
      : [h('div.muted.small-hint', t('player.moreAfterCreate'))];

  const nameInput = h('input.input', {
    value: draft.name,
    maxlength: '16',
    placeholder: t('player.namePlaceholder'),
    autocomplete: 'off',
  });
  nameInput.addEventListener('input', () => {
    draft.name = nameInput.value;
  });

  // body build: slim, normal or fat
  const buildRow = h('div.row.wrap.build-row');
  const drawBuilds = () => {
    clear(buildRow);
    for (const b of BUILDS) {
      buildRow.append(
        h(
          `button.btn.small${draft.build === b ? '.selected' : '.ghost'}`,
          {
            onclick: () => {
              draft.build = b;
              drawBuilds();
              drawPreview();
            },
          },
          t(`player.builds.${b}`),
        ),
      );
    }
  };
  drawBuilds();
  const swatches = h('div.swatches');
  const drawSwatches = () => {
    clear(swatches);
    for (const c of state.palette) {
      swatches.append(
        h(`button.swatch${c === draft.color ? '.on' : ''}`, {
          style: { background: c },
          onclick: () => {
            draft.color = c;
            drawSwatches();
            drawPreview();
          },
        }),
      );
    }
  };

  // two inputs: `capture` opens the front camera straight away, without it the phone offers its photos
  const cameraInput = h('input', {
    type: 'file',
    accept: 'image/*',
    capture: 'user',
    class: 'hidden',
  });
  const fileInput = h('input', { type: 'file', accept: 'image/*', class: 'hidden' });
  for (const input of [cameraInput, fileInput]) {
    input.addEventListener('change', async () => {
      const f = input.files?.[0];
      input.value = '';
      if (!f) return;
      const blob = await cutoutEditor(f);
      if (!blob) return;
      draft.image = { kind: 'blob', blob };
      if (draft.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(draft.previewUrl);
      draft.previewUrl = URL.createObjectURL(blob);
      drawPreview();
    });
  }

  const err = h('div.err');
  const saveBtn = h(
    'button.btn.block.green',
    { onclick: save },
    t(
      mode === 'edit'
        ? 'common.save'
        : mode === 'guest'
          ? 'player.playAsGuest'
          : 'player.createProfile',
    ),
  );

  async function save() {
    err.textContent = '';
    const name = nameInput.value.trim();
    if (!name) {
      err.textContent = t('player.nameEmpty');
      return;
    }
    saveBtn.disabled = true;
    try {
      let r;
      if (mode !== 'edit')
        r = await call('POST', '/api/profiles', {
          name,
          color: draft.color,
          build: draft.build,
          guest: mode === 'guest',
        });
      else
        r = await call('PATCH', '/api/profile', { name, color: draft.color, build: draft.build });
      if (!r.ok) {
        err.textContent = t(
          r.error === 'name_taken'
            ? 'player.nameTaken'
            : r.error === 'name_empty'
              ? 'player.nameEmpty'
              : r.error === 'new_profiles_off'
                ? 'player.newProfilesOff'
                : 'errors.generic',
        );
        return;
      }
      state.me = r.profile;
      let ir = null;
      if (draft.image.kind === 'blob')
        ir = await call('POST', '/api/profile/image', draft.image.blob, true);
      else if (draft.image.kind === 'none' && mode === 'edit')
        ir = await call('DELETE', '/api/profile/image');
      if (ir) {
        if (ir.ok) state.me = ir.profile;
        else toast(t('player.uploadFailed'), { cls: 'err' });
      }
      if (mode === 'edit') resumeView();
      else startPlaying();
    } finally {
      saveBtn.disabled = false;
    }
  }

  drawSwatches();
  drawPreview();
  screen(
    h(
      'div.col',
      mode === 'edit' ? gameBar : null,
      h(
        'h2',
        t(
          mode === 'edit'
            ? 'player.editProfile'
            : mode === 'guest'
              ? 'player.guestTitle'
              : 'player.createProfile',
        ),
      ),
      mode === 'guest' || (mode === 'edit' && state.me?.guest)
        ? h('div.muted', t('player.guestHint'))
        : null,
      previewBox,
      h('label.lbl', t('player.name')),
      nameInput,
      h('label.lbl', t('player.color')),
      swatches,
      h('label.lbl', t('player.build')),
      buildRow,
      h('label.lbl', t('player.picture')),
      h(
        'div.row.pic-buttons',
        h(
          'button.btn.small',
          { onclick: () => cameraInput.click() },
          emojiImg('📷', 20),
          t('player.selfie'),
        ),
        h(
          'button.btn.small',
          { onclick: () => fileInput.click() },
          emojiImg('📁', 20),
          t('player.gallery'),
        ),
        h(
          'button.btn.small.ghost',
          {
            onclick: () => {
              draft.image = { kind: 'none' };
              draft.previewUrl = null;
              drawPreview();
            },
          },
          t('player.noPicture'),
        ),
      ),
      cameraInput,
      fileInput,
      err,
      saveBtn,
      ...extras,
      mode === 'edit'
        ? h('button.btn.block.ghost', { onclick: resumeView }, t('common.cancel'))
        : h('button.btn.block.ghost', { onclick: showProfilePicker }, t('common.back')),
    ),
  );
  updateGameBar();
}

// ============================================================ profile sheet

async function openProfileSheet() {
  const body = h('div.sheet-body', h('div.muted.blink', t('common.loading')));
  const sheet = h(
    'div.sheet-bg',
    {
      onclick: (e) => {
        if (e.target === sheet) sheet.remove();
      },
    },
    h(
      'div.panel.sheet',
      h('button.btn.ghost.small.sheet-close', { onclick: () => sheet.remove() }, '✕'),
      body,
    ),
  );
  document.body.append(sheet);
  const res = await call('GET', '/api/profile/details');
  if (!res.ok) {
    sheet.remove();
    return;
  }
  const d = res as unknown as ProfileDetails;
  state.details = d;
  const close = () => sheet.remove();
  clear(body).append(
    h(
      'div.sheet-head',
      avatarEl(d.profile, { pose: 'proud', scale: 3 }),
      h(
        'div.sheet-who',
        h('h2', d.profile.name),
        d.profile.title
          ? h(
              'div.sheet-title',
              emojiImg(d.profile.title.icon, 16, 'inline'),
              ' ',
              ...iconText(d.profile.title.text),
            )
          : null,
        h(
          'button.btn.small.block',
          {
            onclick: () => {
              close();
              showProfileEditor('edit');
            },
          },
          t('player.editProfile'),
        ),
        h(
          'button.btn.small.block.ghost',
          {
            onclick: async () => {
              close();
              await call('POST', '/api/profile/release');
              state.me = null;
              showProfilePicker();
            },
          },
          t('player.switchProfile'),
        ),
        h('div.shop-gold.sheet-gold', emojiImg('🪙', 22), t('shop.gold', { n: fmt(d.gold) })),
      ),
    ),
    ...(d.profile.vip ? [changePinSection(d.profile.name, close)] : []),
    h('h3', t('player.stats')),
    statsSection(d.stats),
    h(
      'h3',
      `${t('player.achievements')} (${d.achievements.filter((a) => a.unlocked).length}/${d.achievements.length})`,
    ),
    achievementsSection(d.achievements),
  );
}

/** Groups items by game, in order of first appearance; items without a game come first as `null`. */
function byGame<T>(items: T[], key: (x: T) => string | null): [string | null, T[]][] {
  const groups = new Map<string | null, T[]>([[null, []]]);
  for (const x of items) {
    const k = key(x);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(x);
  }
  return [...groups];
}

/** A collapsible group of a game in the profile sheet (closed until tapped). */
function gameGroup(
  head: { gameId?: string | null; icon?: string; name: string },
  extra: string,
  content: HTMLElement,
): HTMLElement {
  const icon =
    head.gameId && head.gameId !== 'arcade'
      ? gameIcon(head.gameId, 20, head.icon)
      : emojiImg(head.icon || '🎮', 20);
  return h(
    'details.game-group',
    h('summary', icon, h('span.grow', head.name), h('span.muted', extra)),
    content,
  );
}

/** Stats: the global ones directly, each game's as a collapsible group. */
function statsSection(stats: StatLine[]): HTMLElement {
  const lines = (ls: StatLine[]) =>
    h(
      'div.stat-lines',
      ls.flatMap((l) => [h('div', l.label), h('div.v', fmt(l.value))]),
    );
  const box = h('div.col.profile-groups');
  for (const [game, ls] of byGame(stats, (l) => l.game || null)) {
    if (!game) box.append(lines(ls));
    else
      box.append(gameGroup({ gameId: ls[0].gameId, icon: ls[0].icon, name: game }, '', lines(ls)));
  }
  return box;
}

/** Achievements: the core ones directly, each game's as a collapsible group (unlocked first). */
function achievementsSection(list: ProfileAchievement[]): HTMLElement {
  const items = (as: ProfileAchievement[]) =>
    h(
      'div.ach-list',
      [...as]
        .sort((a, b) => Number(b.unlocked) - Number(a.unlocked))
        .map((a) =>
          h(
            `div.ach${a.unlocked ? '' : '.locked'}`,
            emojiImg(a.icon, 36),
            h(
              'div.grow',
              h('div.ach-name', a.name, a.count > 1 ? ` ×${a.count}` : ''),
              h('div.ach-desc', a.desc),
            ),
          ),
        ),
    );
  const box = h('div.col.profile-groups');
  for (const [gameId, as] of byGame(list, (a) => a.gameId)) {
    if (!as.length) continue;
    if (!gameId) box.append(items(as));
    else
      box.append(
        gameGroup(
          { gameId, icon: as[0].gameIcon, name: as[0].game || gameId },
          `${as.filter((a) => a.unlocked).length}/${as.length}`,
          items(as),
        ),
      );
  }
  return box;
}

// ================================================================== playing

function startPlaying() {
  state.editing = false;
  setHeader(true);
  renderEmoteBar();
  state.view = null;
  screen(h('div.muted.blink.center', t('common.connecting')));
  state.ws?.close();
  state.idle = false;
  state.ws = connect<ServerToPlayer, PlayerToServer>(onMessage, {
    query: () => (state.code ? `room=${state.code}` : ''),
    onOpen: () => {
      sendHeartbeat();
      sendCaps();
    },
    onClose: () => toast(t('common.reconnecting'), { cls: 'err', ms: 1500 }),
    onFinal: (code, reason) => {
      state.ws = null;
      // idle/away: back in the lobby right away if the phone is in use again (else when it is)
      if (code === 4003) {
        showIdle();
        if (document.visibilityState === 'visible') rejoin();
      } else if (code === 4004) {
        toast(t('player.lobbyClosed'), { cls: 'err' });
        history.replaceState(null, '', '/');
        showCodeEntry();
      } else if (code === 4002) {
        toast(t(reason === 'other_lobby' ? 'player.otherLobby' : 'player.kicked'), { cls: 'err' });
        showCodeEntry();
      } else showProfilePicker();
    },
  });
}

// ------------------------------------------------------------------ presence
// Heartbeats tell the server that this phone is really there (and whether the app is visible).
// A phone that sleeps or stays in the background too long is taken out of the lobby.
function sendHeartbeat() {
  state.ws?.send({ t: 'hb', v: document.visibilityState === 'visible' });
}
setInterval(sendHeartbeat, 10_000);
document.addEventListener('visibilitychange', () => {
  sendHeartbeat();
  // back from the background after being taken out: rejoin right away
  if (document.visibilityState === 'visible' && state.idle) rejoin();
});

// ------------------------------------------------------------------ sensors
// The phone's motion sensors (Bowling): probed once, reported to the server for the TV lobby.
function sendCaps() {
  probeMotion().then((motion) => state.ws?.send({ t: 'caps', motion }));
}
onMotionChange((motion) => {
  state.ws?.send({ t: 'caps', motion });
  if (state.view?.screen === 'lobby') renderView();
});

/** Lobby hint when the selected game needs motion sensors this phone doesn't deliver. */
function motionHint(): HTMLElement | null {
  if (!state.room?.selectedNeeds?.includes('motion')) return null;
  const s = motionState();
  if (s === 'ok' || s === 'unknown') return null;
  return h(
    'div.panel.motion-hint',
    emojiImg(s === 'ask' ? '📱' : '⚠️', 28),
    h('div', t(`motion.${s}`)),
    s === 'ask'
      ? h(
          'button.btn.yellow',
          {
            onclick: () => {
              vibrate(10);
              requestMotion();
            },
          },
          t('motion.allow'),
        )
      : null,
  );
}

function rejoin() {
  if (!state.idle) return;
  state.idle = false;
  boot();
}

function showIdle() {
  state.idle = true;
  setHeader(false);
  emoteBar.classList.add('hidden');
  screen(
    h(
      'div.p-center',
      emojiImg('💤', 80),
      h('h2', t('player.idleTitle')),
      h('div.muted', t('player.idleText')),
      h('button.btn.big.yellow', { onclick: rejoin }, t('player.rejoin')),
    ),
  );
}

const looks = (p: PublicProfile | null) =>
  JSON.stringify([
    p?.name,
    p?.avatar,
    p?.color,
    p?.build,
    p?.vip,
    p?.faces,
    p?.equip,
    p?.title,
    p?.glassesY,
  ]);

const viewKey = (v: PlayerView | null) =>
  v
    ? `${v.screen}/${v.screen === 'game' ? `${v.game}/${(v.data as { screen?: string } | null)?.screen ?? ''}` : ''}`
    : '';

function onMessage(m: ServerToPlayer) {
  switch (m.t) {
    case 'room': {
      if (state.room)
        refreshChangedPlayers(new Map(state.room.players.map((p) => [p.id, p])), m.players);
      const pauseChanged = isPaused() !== (m.phase === 'game' && m.paused);
      state.room = m;
      if (pauseChanged) renderView();
      updateGameBar();
      const me = m.players.find((p) => p.id === state.me?.id);
      // everything that changes how I look (gear, title, emotion selfies …) updates right away
      if (me && looks(me) !== looks(state.me)) {
        state.me = me;
        setHeader(true);
      }
      if (state.view?.screen === 'lobby') renderView();
      remote.onRoom();
      break;
    }
    case 'view':
      // a new screen in the game (not just an update of the current one) needs the player
      if (
        arcade.isOpen() &&
        viewKey(m.view) !== viewKey(state.view) &&
        m.view.screen !== 'lobby' &&
        m.view.screen !== 'spectate' &&
        !('audience' in m.view && m.view.audience)
      )
        arcade.nudge();
      state.view = m.view;
      renderView();
      break;
    case 'gameEvent':
      current.inst?.onEvent?.(m.data);
      break;
    case 'emotes':
      // the admin changed the emotes
      state.emotes = m.emotes || [];
      renderEmoteBar();
      break;
    case 'pong': {
      const done = pings.get(m.n);
      pings.delete(m.n);
      done?.(0);
      break;
    }
    case 'settings':
      remote.onSettings(m);
      break;
    case 'report':
      reporter.onResult(m);
      break;
    case 'error':
      toast(t(m.key, m.params || {}), { cls: 'err', icon: emojiImg('⚠️', 24) });
      break;
    case 'achievement':
      showAchievement(m.ach);
      break;
    default:
  }
}

// ------------------------------------------------------------------ views

type Screen = Partial<GameScreen<unknown>>;
let current: { key: string | null; inst: Screen | null } = { key: null, inst: null };

// 📳 "your turn" / "hurry up" buzzes of the game screens
const attention = createAttention(vibrate, serverNow);
/** screen + key of the last game view: a new one clears the pending attention */
let attentionScope: string | null = null;

function leaveView() {
  attention.set(null);
  attentionScope = null;
  current.inst?.destroy?.();
  current = { key: null, inst: null };
}

function resumeView() {
  state.editing = false;
  setHeader(true);
  renderEmoteBar();
  if (state.ws) renderView();
  else startPlaying();
}

const gameModules = new Map<string, Promise<PlayerModule>>();
const gameApi: PlayerApi = {
  send: (msg) => state.ws?.send({ t: 'game', ...(msg as object) }),
  me: () => state.me,
  player: (pid) => state.room?.players.find((p) => p.id === pid) || unknownPlayer(pid),
  room: () => state.room,
  audience: false,
  t,
  fmt,
  points,
  h,
  serverNow,
  vibrate,
  attention: (a) => attention.set(a),
  ping,
  emotes: () => state.emotes,
  emote: (id) => state.ws?.send({ t: 'emote', id }),
  emoteImg,
  avatarEl,
  faceEl,
  emojiImg,
  rawEmojiImg,
  iconText,
  gameIcon,
};

/** pings waiting for their pong: n → resolve */
const pings = new Map<number, (ms: number) => void>();
let pingN = 0;
function ping(): Promise<number> {
  const n = ++pingN;
  const at = performance.now();
  return new Promise((resolve, reject) => {
    if (!state.ws) return reject(new Error('offline'));
    pings.set(n, () => resolve(performance.now() - at));
    setTimeout(() => {
      if (pings.delete(n)) reject(new Error('lost'));
    }, 5000);
    state.ws.send({ t: 'ping', n });
  });
}

function mountView(key: string, factory: (el: HTMLElement) => Screen | void): Screen {
  if (current.key === key && current.inst) return current.inst;
  current.inst?.destroy?.();
  const el = h('div.view');
  screen(el);
  const inst = factory(el) || {};
  current = { key, inst };
  return inst;
}

function isPaused(): boolean {
  return state.room?.phase === 'game' && !!state.room.paused;
}

let seq = 0;
async function renderView() {
  const s = ++seq;
  const v = state.view;
  if (!v) return;
  // the profile editor stays open until it is left – also during a game (changing your look
  // while it isn't your turn). Game updates only make the "back to the game" bar pulse.
  if (state.editing) {
    updateGameBar(true);
    return;
  }
  if (v.screen !== 'game') {
    attention.set(null);
    attentionScope = null;
  }
  // the host paused the game: a pause screen until it goes on (then the game screen is mounted fresh)
  if (v.screen === 'game' && isPaused()) {
    if (current.key === 'paused') return;
    leaveView();
    current = { key: 'paused', inst: {} };
    screen(
      h(
        'div.p-center',
        emojiImg('☕', 96),
        h('h2', t('game.paused')),
        h('div.muted', t('player.pausedText')),
      ),
    );
    return;
  }
  if (v.screen === 'lobby') {
    const entering = current.key !== 'lobby';
    current.inst?.destroy?.();
    if (entering) loadDetails();
    current = { key: 'lobby', inst: {} };
    const mine = state.room?.players.find((p) => p.id === state.me?.id);
    const watching = !!mine?.watching;
    const teams = state.room?.teams;
    const game = state.room?.selectedName ? { name: state.room.selectedName } : null;
    let teamPicker = null;
    if (teams?.enabled && !watching) {
      teamPicker = h(
        'div.panel.team-picker',
        h('div.lbl', t('player.pickTeam')),
        h(
          'div.team-btns',
          teams.list.map((tm) => {
            const members = (state.room?.players || []).filter(
              (p) => p.online && p.team === tm.id && !p.watching,
            );
            return h(
              `button.btn.team-btn${mine?.team === tm.id ? '.on' : ''}`,
              {
                style: { background: tm.color },
                onclick: () => {
                  vibrate(10);
                  state.ws?.send({ t: 'team', team: tm.id });
                },
              },
              h('span', tm.name),
              h(
                'span.team-faces',
                members.map((p) => faceEl(p, 20)),
              ),
            );
          }),
        ),
      );
    }
    const avatarBox = h('div.lobby-avatar');
    const view = h(
      'div.p-center.lobby-view',
      avatarBox,
      lobbyInfo(),
      h('div.big', t(watching ? 'player.watchingLobby' : 'player.inLobby')),
      h('div.muted', game ? t('player.nextGame', { name: game.name }) : t('player.waitHost')),
      teamPicker,
      motionHint(),
      h(
        `button.btn.small${watching ? '.yellow' : '.ghost'}`,
        { onclick: () => state.ws?.send({ t: 'watch', on: !watching }) },
        emojiImg('👀', 18),
        t(watching ? 'player.playAgain' : 'player.watchOnly'),
      ),
    );
    screen(view);
    fitLobbyAvatar(avatarBox, watching);
  } else if (v.screen === 'spectate') {
    leaveView();
    current = { key: 'spectate', inst: {} };
    screen(
      h(
        'div.p-center',
        emojiImg('🍿', 96),
        h('div.big', t(v.audience ? 'player.audience' : 'player.spectate')),
      ),
    );
  } else if (v.screen === 'result') {
    leaveView();
    current = { key: 'result', inst: {} };
    showResult(v);
  } else if (v.screen === 'game') {
    if (!gameModules.has(v.game)) gameModules.set(v.game, import(`/games/${v.game}/player.js`));
    const mod = await gameModules.get(v.game)!;
    if (s !== seq) return;
    // audience members get the same game module with api.audience = true
    const aud = !!v.audience;
    const d = v.data as { screen?: string; key?: string } | null;
    const scope = `${v.game}:${aud}:${d?.screen}:${d?.key}`;
    if (scope !== attentionScope) {
      attention.set(null);
      attentionScope = scope;
    }
    // the audience owes nothing: no buzzes
    mountView(`game:${v.game}${aud ? ':audience' : ''}`, (el) =>
      mod.mount(el, { ...gameApi, audience: aud, attention: aud ? () => {} : gameApi.attention }),
    ).update?.(v.data);
  }
}

// ------------------------------------------------------------------ lobby

/** Loads gold, stats & achievements for the lobby's info line (then redraws it). */
async function loadDetails() {
  const r = await call('GET', '/api/profile/details');
  if (!r.ok) return;
  state.details = r as unknown as ProfileDetails;
  const el = document.querySelector('.lobby-info');
  if (!el) return;
  el.replaceWith(lobbyInfo());
  lobbyFit?.();
}

/** Gold, games played/won and achievements of the player, under the avatar in the lobby. */
function lobbyInfo(): HTMLElement {
  const d = state.details;
  if (!d || d.profile.id !== state.me?.id) return h('div.lobby-info');
  const stat = (icon: string, v: string, title: string) =>
    h('span.lobby-stat', { title }, emojiImg(icon, 18), v);
  const global = d.stats.filter((l) => !l.game);
  return h(
    'div.lobby-info',
    stat('🪙', fmt(d.gold), t('shop.gold', { n: fmt(d.gold) })),
    stat('🎮', fmt(global[0]?.value ?? 0), global[0]?.label ?? ''),
    stat('🏆', fmt(global[1]?.value ?? 0), global[1]?.label ?? ''),
    stat(
      '⭐',
      `${d.achievements.filter((a) => a.unlocked).length}/${d.achievements.length}`,
      t('player.achievements'),
    ),
  );
}

/**
 * The lobby avatar as big as fits: the lobby screen never scrolls (the emote bar stays in reach).
 * Starts at the full size and shrinks until the page fits, also when the window size changes.
 */
let lobbyFit: (() => void) | null = null;
addEventListener('resize', () => lobbyFit?.());

function fitLobbyAvatar(box: HTMLElement, watching: boolean) {
  const draw = (scale: number) =>
    clear(box).append(
      avatarEl(state.me, { pose: watching ? 'disappointed' : 'idle', scale, name: true }),
    );
  lobbyFit = () => {
    if (!box.isConnected) {
      lobbyFit = null;
      return;
    }
    let scale = 6;
    draw(scale);
    while (scale > 2 && main.scrollHeight > main.clientHeight) draw(--scale);
  };
  lobbyFit();
}

function showResult(v: Extract<PlayerView, { screen: 'result' }>) {
  const won = v.rank === 1 && v.total > 1 && !v.noWinner;
  if (won) vibrate([100, 50, 100, 50, 300]);
  const earned = h('div.col');
  for (const a of v.earned) {
    earned.append(
      h(
        'div.card.ach',
        emojiImg(a.icon, 40),
        h(
          'div.grow',
          h('div.ach-name', a.name, (a.count ?? 0) > 1 ? ` ×${a.count}` : ''),
          h('div.ach-desc', a.desc),
        ),
        a.first ? h('span.badge-new', t('statsScreen.new')) : null,
      ),
    );
  }
  screen(
    h(
      'div.p-center.result-view',
      won
        ? h('div.result-title.pop-in', t('player.resultWin'))
        : h(
            'div.result-title',
            v.noWinner
              ? t('player.resultNoWinner')
              : t('player.resultPlace', { rank: v.rank, total: v.total }),
          ),
      avatarEl(state.me, { pose: v.pose, scale: 6 }),
      h('div.big', v.label || points(v.score)),
      v.gold
        ? h('div.result-gold.pop-in', emojiImg('🪙', 28), t('shop.gold', { n: `+${v.gold}` }))
        : null,
      v.earned.length ? h('h3', t('player.earned')) : null,
      earned,
    ),
  );
}

// ------------------------------------------------------------------ emotes

/** Emotes per page of the emote bar: it scrolls (and snaps) a whole page at a time. */
const EMOTES_PER_PAGE = 5;

/** M / L emotes: when this phone may send the next one of that size (the server checks too) */
const emoteCoolUntil: Partial<Record<string, number>> = {};

function coolDown(size: string, ms: number) {
  emoteCoolUntil[size] = Date.now() + ms;
  for (const b of emoteBar.querySelectorAll<HTMLElement>(`.emote-btn[data-size="${size}"]`)) {
    b.classList.remove('cool');
    // restart the draining bar
    void b.offsetWidth;
    b.style.setProperty('--cd', `${ms}ms`);
    b.classList.add('cool');
  }
  setTimeout(() => {
    if ((emoteCoolUntil[size] ?? 0) <= Date.now())
      for (const b of emoteBar.querySelectorAll(`.emote-btn[data-size="${size}"]`))
        b.classList.remove('cool');
  }, ms + 20);
}

function renderEmoteBar() {
  clear(emoteBar);
  for (const e of state.emotes) {
    const size = e.size ?? 'S';
    const left = (emoteCoolUntil[size] ?? 0) - Date.now();
    const btn = h(
      `button.emote-btn${left > 0 ? '.cool' : ''}`,
      {
        'data-size': size,
        style: left > 0 ? { '--cd': `${left}ms` } : undefined,
        onclick: (ev) => {
          if ((emoteCoolUntil[size] ?? 0) > Date.now()) return void vibrate(30);
          state.ws?.send({ t: 'emote', id: e.id });
          vibrate(8);
          if (e.cooldown) coolDown(size, e.cooldown);
          // my own avatar (lobby, header) acts the emotion out too – like on the TV
          if (e.emotion) reactAvatars(state.me?.id, e.emotion, app);
          const b = ev.currentTarget as HTMLElement;
          const r = b.getBoundingClientRect();
          const fly = h(
            'div.emote-local',
            { style: { left: `${r.left + r.width / 2}px`, top: `${r.top}px` } },
            emoteImg(e, 32),
          );
          document.body.append(fly);
          setTimeout(() => fly.remove(), 700);
        },
      },
      emoteImg(e, 34),
      // big emotes are marked (and have a cooldown)
      size !== 'S' ? h('span.emote-size', size) : null,
    );
    emoteBar.append(btn);
  }
  // empty places fill the last page, so it can snap like the others
  const rest = (EMOTES_PER_PAGE - (state.emotes.length % EMOTES_PER_PAGE)) % EMOTES_PER_PAGE;
  for (let i = 0; i < rest; i++)
    emoteBar.append(h('div.emote-btn.emote-pad', { 'aria-hidden': 'true' }));
  emoteBar.classList.toggle('hidden', !state.emotes.length);
}

boot().catch((e) => {
  console.error(e);
  screen(
    h(
      'div.p-center',
      h('div.err', t('errors.generic')),
      h('button.btn', { onclick: () => location.reload() }, 'Reload'),
    ),
  );
});
