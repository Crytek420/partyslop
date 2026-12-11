import { h, clear, toast } from '../common/dom.js';
import { loadI18n, t, fmt, points } from '../common/i18n.js';
import { connect, serverNow } from '../common/ws.js';
import { audio } from '../common/audio.js';
import {
  avatarEl,
  faceEl,
  emojiImg,
  rawEmojiImg,
  iconText,
  gameIcon,
  emoteImg,
  crownEl,
  chipStack,
  reactAvatars,
  refreshChangedPlayers,
  type Pose,
} from '../common/pixel.js';
import { mountLobby } from './lobby.js';
import { createModerator } from './moderator.js';
import { mountPodium, mountStats } from './results.js';
import { confirmBtn, trackName } from '../common/ui.js';
import { unknownPlayer, type HostApi, type HostModule } from '../common/api.js';
import type {
  AchievementMsg,
  Emote,
  EmoteSize,
  HostRoomMsg,
  HostToServer,
  HostView,
  RoomPlayer,
  SchemaField,
  ServerToHost,
  Settings,
} from '/shared/protocol.js';
import { tvBuddy, wordmark } from '../common/brand.js';

/** A mounted TV screen: the lobby, a game, the podium … (every hook is optional). */
export interface HostScreen {
  update?(data: any): void;
  onEvent?(e: unknown): void;
  destroy?(): void;
  reactions?: boolean;
  onEmote?(pid: string, emote: Emote): boolean;
  onSettings?(m: { gameId: string; schema: SchemaField[]; values: Settings | null }): void;
  onSettingsChanged?(gameId: string): void;
}

await loadI18n();

const app = document.getElementById('app')!;
const state = {
  room: null as HostRoomMsg | null,
  view: null as HostView | null,
  players: new Map<string, RoomPlayer>(),
  emotes: new Map<string, Emote>(),
  started: false,
  connected: false,
  closed: false,
  // every lobby has its own address (/host/ABCDE) – a reload returns to it
  code:
    (location.pathname.match(/^\/(?:host|tv)\/([A-Za-z]{5})$/)?.[1] || '').toUpperCase() || null,
};
/**
 * /tv/ABCDE: the read-only TV view – players watch the TV picture on their own screen (instead of
 * a laggy stream). It gets everything the TV gets but can't control anything: no buttons, nothing
 * is sent (except Kritzeln's canvas re-sync). Only sound on/off stays, that is local.
 */
const viewer = location.pathname.startsWith('/tv/');
if (viewer) document.body.classList.add('viewer');

// without a lobby in the address: open one on the start page (HOST)
if (!state.code) location.replace(viewer ? '/' : '/?host');

// the TV view needs the lobby code entered on this device (like a phone, without a profile)
if (viewer && state.code) {
  const me = (await fetch('/api/me')
    .then((r) => r.json())
    .catch(() => null)) as { authed?: boolean; room?: string } | null;
  if (!me?.authed || me.room !== state.code) {
    const r = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: state.code }),
    }).catch(() => null);
    if (!r?.ok) state.closed = true;
  }
}

const ws = connect<ServerToHost, HostToServer>(onMessage, {
  path: viewer ? '/ws/tv' : '/ws/host',
  query: () => (state.code ? `room=${state.code}` : ''),
  onOpen: () => {
    state.connected = true;
    musicReported = '';
    reportMusic(true);
  },
  onClose: () => {
    if (state.connected) toast(t('common.reconnecting'), { cls: 'err', ms: 2000 });
    state.connected = false;
  },
  onFinal: (code) => {
    if (viewer) return showClosed();
    // the host login expired (or the VIP status was removed): log in again on the start page
    if (code === 4401) return location.replace('/?host');
    if (code === 4403) return showForeign();
    showClosed();
  },
});

/** The lobby belongs to another VIP. */
function showForeign() {
  state.closed = true;
  current.inst?.destroy?.();
  current = { key: 'closed', inst: {} };
  clear(app).append(
    h(
      'div.screen.center-screen.closed-screen',
      wordmark('logo'),
      h('h2', t('lobby.notYours')),
      h(
        'button.btn.big.yellow',
        {
          onclick: () => {
            location.href = '/?host';
          },
        },
        emojiImg('🎉', 28),
        t('lobby.openNew'),
      ),
    ),
  );
}

/** The lobby was closed (here or from a VIP phone): offer a new one. */
function showClosed() {
  state.closed = true;
  current.inst?.destroy?.();
  current = { key: 'closed', inst: {} };
  audio.fadeOutMusic(0.5);
  try {
    sessionStorage.removeItem('pp_started');
  } catch {
    /* ignore */
  }
  clear(app).append(
    h(
      'div.screen.center-screen.closed-screen',
      wordmark('logo'),
      h('h2', t('lobby.closed')),
      viewer
        ? h('a.btn.big.yellow.viewer-exit', { href: '/' }, emojiImg('📱', 28), t('viewer.toStart'))
        : h(
            'button.btn.big.yellow',
            {
              onclick: () => {
                location.href = '/?host';
              },
            },
            emojiImg('🎉', 28),
            t('lobby.openNew'),
          ),
    ),
  );
}
if (state.closed) showClosed();

// ------------------------------------------------------------- heartbeat
// The server closes a lobby that hears nothing from its TV for HOST_TIMEOUT (no AI moderator
// tokens for forgotten lobbies). The beat comes from a worker: Chrome throttles the page's own
// timers to once a minute when the tab is in the background, a worker's timers keep running.
const HEARTBEAT_MS = 5_000;
function heartbeat() {
  if (!viewer && state.connected && !state.closed) ws.send({ t: 'hb' });
}
try {
  const src = `setInterval(() => postMessage(0), ${HEARTBEAT_MS});`;
  const worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  worker.onmessage = heartbeat;
} catch {
  setInterval(heartbeat, HEARTBEAT_MS);
}
document.addEventListener('visibilitychange', heartbeat);

/** API handed to screens and game modules */
const api: HostApi = {
  // the TV view sends nothing (the server would drop it anyway) – but Kritzeln needs its canvas
  send: (msg) => {
    if (!viewer) ws.send(msg);
  },
  game: (msg) => {
    if (!viewer || (msg as { a?: string }).a === 'sync') ws.send({ t: 'game', ...msg });
  },
  player: (pid) => state.players.get(pid) || unknownPlayer(pid),
  players: () => [...state.players.values()],
  room: () => state.room,
  audio,
  t,
  fmt,
  points,
  h,
  serverNow,
  avatarEl,
  faceEl,
  emojiImg,
  rawEmojiImg,
  iconText,
  gameIcon,
  crownEl,
  chipStack,
};

// ------------------------------------------------------------- top bar

const sfxBtn = h('button.btn.ghost.icon', {
  title: t('lobby.muteSfx'),
  onclick: () => {
    audio.unlock();
    audio.setSfxMuted(!audio.sfxMuted);
    updateMute();
  },
});
// the music button opens a small popover: current track, mute switch and volume slider
const musicBtn = h('button.btn.ghost.icon.music-btn', {
  'aria-haspopup': 'true',
  'aria-expanded': 'false',
  onclick: () => {
    audio.unlock();
    toggleMusicPop();
  },
});
const musicMuteBtn = h('button.btn.ghost.icon.small', {
  onclick: () => {
    audio.unlock();
    // unmuting with the slider at zero would stay silent: bring the volume back up
    if (audio.musicMuted && audio.musicLevel === 0) audio.setMusicLevel(0.5);
    audio.setMusicMuted(!audio.musicMuted);
    updateMute();
  },
});
const musicSlider = h('input.music-slider', {
  type: 'range',
  min: '0',
  max: '100',
  step: '10',
  'aria-label': t('music.volume'),
  oninput: () => {
    audio.unlock();
    const v = Number(musicSlider.value);
    audio.setMusicLevel(v / 100);
    if (audio.musicMuted !== (v === 0)) audio.setMusicMuted(v === 0);
    updateMute();
  },
}) as HTMLInputElement;
const musicPct = h('span.music-pct');
const musicTrack = h('span.music-track-name');
const musicPop = h(
  'div.panel.music-pop.hidden',
  { role: 'dialog', 'aria-label': t('music.title') },
  h(
    'div.music-pop-track',
    emojiImg('🎶', 18),
    h('div', h('div.music-pop-label', t('music.nowPlaying')), musicTrack),
  ),
  h('div.music-pop-row', musicMuteBtn, musicSlider, musicPct),
);
const musicWrap = h('div.music-wrap', musicBtn, musicPop);

function updateTrack() {
  musicTrack.textContent = trackName(audio.currentTrack);
  reportMusic();
}

// the VIP remotes show the music volume and track: tell the server (debounced – the slider fires often)
let musicReported = '';
let musicReportTimer: ReturnType<typeof setTimeout> | null = null;
function reportMusic(now = false) {
  if (viewer) return;
  if (musicReportTimer) clearTimeout(musicReportTimer);
  musicReportTimer = setTimeout(
    () => {
      musicReportTimer = null;
      const music = {
        vol: audio.musicMuted ? 0 : Math.round(audio.musicLevel * 100),
        muted: audio.musicMuted,
        track: audio.currentTrack,
      };
      const s = JSON.stringify(music);
      if (s === musicReported) return;
      musicReported = s;
      ws.send({ t: 'audio', music });
    },
    now ? 0 : 150,
  );
}
audio.onTrackChange(updateTrack);
updateTrack();

function toggleMusicPop(open = musicPop.classList.contains('hidden')) {
  musicPop.classList.toggle('hidden', !open);
  musicBtn.setAttribute('aria-expanded', String(open));
  if (open) updateTrack();
}
// a click anywhere else or Escape closes it
document.addEventListener('pointerdown', (e) => {
  if (!musicWrap.contains(e.target as Node)) toggleMusicPop(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') toggleMusicPop(false);
});

function updateMute() {
  clear(sfxBtn).append(emojiImg(audio.sfxMuted ? '🔇' : '🔊', 28));
  clear(musicBtn).append(emojiImg('🎵', 28));
  musicBtn.classList.toggle('off', audio.musicMuted);
  musicBtn.title = t(audio.musicMuted ? 'music.titleOff' : 'music.title');
  clear(musicMuteBtn).append(emojiImg(audio.musicMuted ? '🔇' : '🔊', 18));
  musicMuteBtn.title = t(audio.musicMuted ? 'music.unmute' : 'music.mute');
  const pct = audio.musicMuted ? 0 : Math.round(audio.musicLevel * 100);
  musicSlider.value = String(pct);
  musicSlider.style.setProperty('--fill', `${pct}%`);
  musicPct.textContent = `${pct}%`;
  reportMusic();
  sfxBtn.title = t(audio.sfxMuted ? 'lobby.sfxOff' : 'lobby.muteSfx');
}
updateMute();
// a game can change the music volume too (Song Quiz turns muted music back on)
audio.onVolumeChange(updateMute);
const skipBtn = h(
  'button.btn.ghost.small',
  { onclick: () => ws.send({ t: 'next' }) },
  ...iconText(t('game.skip')),
);
const abortBtn = confirmBtn('btn.red.small', t('game.abort'), () => ws.send({ t: 'abort' }));
// pause: the game's timers stand still, the phones wait (real-time games can't be paused)
const pauseBtn = h('button.btn.ghost.small', {
  onclick: () => ws.send({ t: state.room?.paused ? 'resume' : 'pause' }),
});
skipBtn.classList.add('hidden');
abortBtn.classList.add('hidden');
pauseBtn.classList.add('hidden');
const topbar = viewer
  ? h(
      'div.topbar',
      h('span.chip.viewer-chip', emojiImg('📺', 18), t('viewer.badge')),
      musicWrap,
      sfxBtn,
    )
  : h('div.topbar', pauseBtn, skipBtn, abortBtn, musicWrap, sfxBtn);
document.body.append(topbar);

// ------------------------------------------------------------- screens

let current: { key: string | null; inst: HostScreen | null } = { key: null, inst: null };
const gameModules = new Map<string, Promise<HostModule>>();

async function loadGame(id: string): Promise<HostModule> {
  if (!gameModules.has(id)) gameModules.set(id, import(`/games/${id}/host.js`));
  return gameModules.get(id)!;
}

function mountScreen(key: string, factory: (el: HTMLElement) => HostScreen): HostScreen {
  if (current.key === key && current.inst) return current.inst;
  current.inst?.destroy?.();
  clear(app);
  const el = h('div.screen');
  app.append(el);
  const inst = factory(el);
  current = { key, inst };
  return inst;
}

let renderSeq = 0;
async function render() {
  const seq = ++renderSeq;
  if (state.closed) return;
  if (!state.started) {
    mountScreen('start', mountStart);
    return;
  }
  const room = state.room;
  if (!room) return;
  const inGame = room.phase === 'game';
  const paused = inGame && room.paused;
  skipBtn.classList.toggle('hidden', paused || !(inGame || room.phase === 'podium'));
  abortBtn.classList.toggle('hidden', room.phase === 'lobby');
  pauseBtn.classList.toggle('hidden', !(inGame && room.pausable));
  clear(pauseBtn).append(...iconText(t(paused ? 'game.resume' : 'game.pause')));
  pauseBtn.classList.toggle('yellow', paused);
  pauseBtn.classList.toggle('ghost', !paused);

  if (room.phase === 'lobby' || !state.view) {
    if (room.phase === 'lobby') {
      mountScreen('lobby', (el) => mountLobby(el, api)).update?.(room);
      audio.playMusic('menu');
    } else {
      mountScreen('loading', (el) => {
        el.classList.add('center-screen');
        el.append(h('h2.blink', t('common.loading')));
        return {};
      });
    }
    return;
  }
  // paused: the game screen goes away (its countdowns and sounds stop) and comes back fresh
  if (paused) {
    mountScreen('paused', (el) => {
      el.classList.add('center-screen', 'paused-screen');
      el.append(
        emojiImg('☕', 120),
        h('h1', t('game.paused')),
        h('div.muted', t('game.pausedHint')),
      );
      return {};
    });
    return;
  }
  const v = state.view;
  if (v.screen === 'game') {
    const mod = await loadGame(v.game);
    if (seq !== renderSeq) return;
    mountScreen(`game:${v.game}`, (el) => mod.mount(el, api)).update?.(v.data);
  } else if (v.screen === 'podium') {
    mountScreen('podium', (el) => mountPodium(el, api, v));
  } else if (v.screen === 'stats') {
    mountScreen('stats', (el) => mountStats(el, api, v));
  } else {
    mountScreen('loading', (el) => {
      el.classList.add('center-screen');
      el.append(h('h2.blink', t('common.loading')));
      return {};
    });
  }
}

function mountStart(el: HTMLElement): HostScreen {
  el.classList.add('start-screen');
  const demo: { color: string; pose: Pose }[] = [
    { color: '#ff4f9a', pose: 'happy' },
    { color: '#3ee0d0', pose: 'proud' },
    { color: '#ffd23f', pose: 'idle' },
    { color: '#6fdc4a', pose: 'disappointed' },
    { color: '#4a8cff', pose: 'sad' },
  ];
  const tv = tvBuddy();
  el.append(
    wordmark('logo', tv.el),
    h(
      'div.avatars-row',
      demo.map((d) => avatarEl(d, { pose: d.pose, scale: 5 })),
    ),
    h('div.press.blink', t('start.press')),
    h('div.muted', t('start.hint')),
  );
  const go = () => {
    window.removeEventListener('keydown', go);
    audio.unlock();
    audio.join();
    markStarted();
    render();
  };
  el.addEventListener('click', go);
  window.addEventListener('keydown', go);
  return {
    destroy: () => {
      window.removeEventListener('keydown', go);
      tv.destroy();
    },
  };
}

function markStarted() {
  state.started = true;
  try {
    sessionStorage.setItem('pp_started', '1');
  } catch {
    /* private mode */
  }
}

// A TV browser may never get a click: the VIP remote wakes the screen up, and the first key press
// or click at any time unlocks sound (browsers only allow audio after a user gesture).
const soundHint = h(
  'button.btn.yellow.small.sound-hint.hidden',
  { onclick: () => audio.unlock() },
  emojiImg('🔇', 20),
  t('remote.pressForSound'),
);
document.body.append(soundHint);
const unlockAudio = () => {
  audio.unlock();
  setTimeout(() => soundHint.classList.toggle('hidden', audio.ready || !state.started), 50);
};
window.addEventListener('keydown', unlockAudio);
window.addEventListener('pointerdown', unlockAudio);

/** Skip PRESS START without a click (sound then needs one key press – the hint says so). */
function wake() {
  if (state.started) return;
  markStarted();
  render();
  soundHint.classList.toggle('hidden', audio.ready);
}

// A reload of the same tab, a running game or a lobby that already has players: no start screen.
try {
  if (sessionStorage.getItem('pp_started') === '1') state.started = true;
} catch {
  /* ignore */
}
if (state.started) soundHint.classList.remove('hidden');

/** The VIP's remote sets the music volume (0–100); zero mutes. */
function onRemoteVolume(vol: number) {
  audio.setMusicLevel(vol / 100);
  if (audio.musicMuted !== (vol === 0)) audio.setMusicMuted(vol === 0);
  updateMute();
}

function onRemote(cmd: string) {
  wake();
  if (cmd === 'music') {
    // unmuting at volume zero would stay silent (as with the TV's own switch)
    if (audio.musicMuted && audio.musicLevel === 0) audio.setMusicLevel(0.5);
    audio.setMusicMuted(!audio.musicMuted);
    updateMute();
  } else if (cmd === 'sfx') {
    audio.setSfxMuted(!audio.sfxMuted);
    updateMute();
  }
}

// ------------------------------------------------------------- messages

// the AI moderator (only talks when the server has an API key and the VIP switched it on)
const moderator = createModerator({
  enabled: () => !!state.room?.moderator?.prefs.on,
  subtitles: () => state.room?.moderator?.prefs.subtitles !== false,
});

function onMessage(m: ServerToHost) {
  switch (m.t) {
    case 'room':
      // the address bar shows the lobby code
      if (m.code && m.code !== state.code) {
        state.code = m.code;
        history.replaceState(null, '', `/host/${m.code}`);
      }
      state.room = m;
      // somebody changed their look (e.g. new hat mid-game): repaint their avatars in place
      refreshChangedPlayers(state.players, m.players);
      state.players = new Map(m.players.map((p) => [p.id, p]));
      state.emotes = new Map((m.emotes || []).map((e) => [e.id, e]));
      if (m.phase === 'lobby') state.view = null;
      if (m.phase !== 'lobby' || m.players.some((p) => p.online)) wake();
      render();
      break;
    case 'view':
      state.view = m.view;
      render();
      break;
    case 'settings':
      current.inst?.onSettings?.(m);
      break;
    case 'settingsChanged':
      current.inst?.onSettingsChanged?.(m.gameId);
      break;
    case 'emote':
      spawnEmote(m);
      break;
    case 'joined':
      if (state.started) audio.join();
      break;
    case 'achievement':
      showAchievement(m);
      break;
    case 'gameEvent':
      current.inst?.onEvent?.(m.data);
      break;
    case 'remote':
      // the VIP's remote controls the TV's sound – a TV view keeps its own settings
      if (viewer) break;
      if (m.cmd === 'musicVol') onRemoteVolume(m.vol);
      else onRemote(m.cmd);
      break;
    case 'mod':
      moderator.say(m);
      break;
    case 'error':
      toast(t(m.key, m.params || {}), { cls: 'err', icon: emojiImg('⚠️', 28) });
      break;
    default:
  }
}

// ---------------------------------------------------------------- emotes

const emoteLayer = document.getElementById('emote-layer')!;
/** emote height on the TV per size (vh): S, and 2× / 4× – just as many more pixels as they have */
const EMOTE_VH: Record<EmoteSize, number> = { S: 7, M: 14, L: 28 };
const EMOTE_RISE = 450;
const EMOTE_FADE = 500;
/** animated emotes: the GIF once, a fresh object URL per emote – so it starts at its first frame */
const gifBlobs = new Map<string, Promise<Blob | null>>();
function gifBlob(url: string) {
  let p = gifBlobs.get(url);
  if (!p)
    gifBlobs.set(
      url,
      (p = fetch(url)
        .then((r) => (r.ok ? r.blob() : null))
        .catch(() => null)),
    );
  return p;
}

async function spawnEmote({ id, pid }: { id: string; pid: string }) {
  const e = state.emotes.get(id);
  if (!e) return;
  // the game shows it itself (e.g. over the player's head)
  if (current.inst?.onEmote?.(pid, e)) {
    if (state.started) audio.pop();
    return;
  }
  if (emoteLayer.childElementCount > 80) return;
  let shown = e;
  let objectUrl: string | null = null;
  if (e.animated && e.url) {
    const blob = await gifBlob(e.url);
    if (blob) shown = { ...e, url: (objectUrl = URL.createObjectURL(blob)) };
  }
  const size = e.size ?? 'S';
  const vh = EMOTE_VH[size];
  // fast up from below the screen to 25–50 % of its height, hold, fade out
  const W = window.innerWidth;
  const side = (vh / 100) * window.innerHeight;
  const left = W * 0.02 + Math.random() * Math.max(0, W * 0.96 - side);
  const bottom = 25 + Math.random() * 25;
  const el = h(
    `div.emote-fly.size-${size}`,
    { style: { left: `${left}px`, bottom: `${bottom}vh`, '--emote-vh': `${vh}vh` } },
    emoteImg(shown, 64, '', true),
  );
  emoteLayer.append(el);
  const hold = e.hold ?? 2000;
  const total = EMOTE_RISE + hold + EMOTE_FADE;
  const anim = el.animate(
    [
      {
        transform: `translateY(${bottom + vh + 4}vh) scale(0.6)`,
        opacity: 0,
        offset: 0,
        easing: 'cubic-bezier(.2,.9,.3,1)',
      },
      {
        transform: 'translateY(-1.5vh) scale(1.06)',
        opacity: 1,
        offset: (EMOTE_RISE * 0.75) / total,
      },
      { transform: 'translateY(0) scale(1)', opacity: 1, offset: EMOTE_RISE / total },
      { transform: 'translateY(0) scale(1)', opacity: 1, offset: (EMOTE_RISE + hold) / total },
      { transform: 'translateY(0) scale(1)', opacity: 0, offset: 1 },
    ],
    { duration: total, fill: 'forwards' },
  );
  anim.onfinish = () => {
    el.remove();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  };
  if (state.started) audio.pop();
  // the sender's avatar acts the emotion out – if the screen shows it and doesn't opt out
  // (a game module can return `reactions: false` from mount())
  if (e.emotion && current.inst?.reactions !== false) reactAvatars(pid, e.emotion);
}

// ---------------------------------------------------------- achievements

const achLayer = document.getElementById('ach-layer')!;
function showAchievement({ pid, ach }: AchievementMsg) {
  const p = api.player(pid || '');
  const el = h(
    'div.ach-toast.panel',
    faceEl(p, 44, '', 'idle', { react: false }),
    emojiImg(ach.icon, 44),
    h('div', h('div.ach-name', ach.name), h('div.who', `${p.name}${ach.first ? '' : ' (×)'}`)),
  );
  achLayer.append(el);
  if (state.started) audio.achievement();
  setTimeout(() => el.classList.add('out'), 4200);
  setTimeout(() => el.remove(), 4700);
  while (achLayer.childElementCount > 5) achLayer.firstChild?.remove();
}

render();
