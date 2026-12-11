import { h, clear, toast } from '../common/dom.js';
import { loadI18n, t } from '../common/i18n.js';
import { faceEl, emojiImg } from '../common/pixel.js';
import { confirmBtn } from '../common/ui.js';
import { renderModerator } from './moderator.js';
import { emotesPanel } from './emotes.js';
import { renderMusic } from './music.js';
import { keepScroll } from './scroll.js';
import type {
  AdminContent,
  AdminDiscord,
  AdminLobby,
  AdminMusic,
  AdminOverview,
  AdminProfile,
} from '/shared/protocol.js';
import { wordmark } from '../common/brand.js';

/**
 * The admin page (admin port, LAN only): open lobbies and games (end them), profiles (VIP on/off,
 * delete, new VIP), custom emotes (see emotes.ts) and the running version. Polls GET /api/admin/overview every few seconds.
 */
await loadI18n();

const POLL_MS = 3000;
const app = document.getElementById('app')!;

async function call(
  method: string,
  url: string,
  body?: unknown,
): Promise<{ ok: boolean; error?: string; [k: string]: unknown }> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined || method !== 'GET' ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  return { ok: res.ok, ...data };
}

const versionEl = h('div.admin-version');
const statusEl = h('div.err');
const lobbiesEl = h('div.admin-lobbies');
const profilesEl = h('div.admin-profiles');
const discordEl = h('div.admin-discord');
const moderatorEl = h('div.admin-moderator');
const trainingEl = h('div.admin-training-box');
const musicEl = h('div.admin-music');

// ------------------------------------------------------------- new VIP
const nameIn = h('input.input', {
  maxlength: '20',
  placeholder: t('admin.name'),
  autocomplete: 'off',
});
const pinIn = h('input.input.pin-input', {
  inputmode: 'numeric',
  maxlength: '8',
  placeholder: t('admin.pin'),
  autocomplete: 'off',
});
pinIn.addEventListener('input', () => {
  pinIn.value = pinIn.value.replace(/\D/g, '');
});
const createErr = h('div.err');
async function createVip() {
  createErr.textContent = '';
  if (!/^\d{4,8}$/.test(pinIn.value)) {
    createErr.textContent = t('admin.badPin');
    return;
  }
  const r = await call('POST', '/api/admin/profiles', { name: nameIn.value, pin: pinIn.value });
  if (!r.ok) {
    createErr.textContent = t(
      r.error === 'name_taken'
        ? 'admin.nameTaken'
        : r.error === 'name_empty'
          ? 'admin.nameEmpty'
          : r.error === 'bad_pin'
            ? 'admin.badPin'
            : 'admin.error',
    );
    return;
  }
  nameIn.value = '';
  pinIn.value = '';
  refresh();
}

app.append(
  h('header.admin-head', wordmark('logo'), h('h1', t('admin.title')), versionEl),
  statusEl,
  h(
    'section.panel',
    { 'data-anchor': 'panel:lobbies' },
    h('h2', emojiImg('📺', 22), ` ${t('admin.lobbies')}`),
    lobbiesEl,
  ),
  h(
    'section.panel',
    { 'data-anchor': 'panel:discord' },
    h('h2', emojiImg('📣', 22), ` ${t('discord.admin.title')}`),
    discordEl,
  ),
  h(
    'section.panel',
    { 'data-anchor': 'panel:moderator' },
    h('h2', emojiImg('🎙️', 22), ` ${t('moderator.title')}`),
    moderatorEl,
  ),
  h(
    'section.panel',
    { 'data-anchor': 'panel:music' },
    h('h2', emojiImg('🎵', 22), ` ${t('admin.music.title')}`),
    musicEl,
  ),
  h(
    'section.panel',
    { 'data-anchor': 'panel:training' },
    h('h2', emojiImg('🎳', 22), ` ${t('admin.training.title')}`),
    trainingEl,
  ),
  // loads itself (not part of the overview polling – it would close the editor)
  h(
    'section.panel',
    { 'data-anchor': 'panel:emotes' },
    h('h2', emojiImg('😂', 22), ` ${t('admin.emotes.title')}`),
    emotesPanel(call),
  ),
  h(
    'section.panel',
    { 'data-anchor': 'panel:profiles' },
    h('h2', emojiImg('👥', 22), ` ${t('admin.profiles')}`),
    h('div.muted.admin-hint', emojiImg('⭐', 16), ` ${t('admin.vipHint')}`),
    h(
      'div.row.wrap.admin-new',
      h('b', t('admin.newVip')),
      nameIn,
      pinIn,
      h(
        'button.btn.small.yellow',
        { onclick: createVip },
        emojiImg('⭐', 16),
        ` ${t('admin.create')}`,
      ),
      createErr,
    ),
    profilesEl,
  ),
);

// ------------------------------------------------------------- render
function since(ts: number): string {
  const min = Math.floor((Date.now() - ts) / 60000);
  if (min < 60) return `${min} min`;
  const hrs = Math.floor(min / 60);
  return hrs < 48 ? `${hrs} h ${min % 60} min` : `${Math.floor(hrs / 24)} d`;
}

function renderLobbies(list: AdminLobby[]) {
  const el = clear(lobbiesEl);
  if (!list.length) return void el.append(h('div.muted', t('admin.noLobbies')));
  for (const l of list) {
    const game = t(`${l.gameId || l.selectedGame}.name`);
    el.append(
      h(
        'div.admin-lobby',
        { 'data-anchor': `lobby:${l.code}` },
        h('div.admin-code', l.code),
        h(
          'div.grow',
          h(
            'div',
            h('b', t('admin.host')),
            ` ${l.owner?.name ?? '–'} · `,
            l.hosts ? t('admin.screens', { n: l.hosts }) : h('span.muted', t('admin.noScreen')),
          ),
          h(
            'div',
            h('b', t('admin.phase')),
            ` ${t(`admin.phases.${l.phase}`)}${l.phase === 'lobby' ? '' : ` – ${game}`} · ${since(l.createdAt)}`,
          ),
          h(
            'div.admin-players',
            h('b', `${t('admin.players')} (${l.players.filter((p) => p.online).length})`),
            ' ',
            ...l.players.map((p) =>
              h(
                `span.admin-player${p.online ? '' : '.off'}`,
                p.name,
                p.playing ? [' ', emojiImg('🎮', 14)] : '',
              ),
            ),
          ),
          l.discord ? h('div.muted', t('discord.admin.inChannels', { n: l.discord })) : '',
        ),
        confirmBtn('btn.red.small', t('admin.kill'), async () => {
          const r = await call('POST', `/api/admin/lobbies/${l.code}/close`);
          if (!r.ok) toast(t('admin.error'), { cls: 'err' });
          refresh();
        }),
      ),
    );
  }
}

/** The Discord bot: status, invite link and the channels it posts to (✕ = like /leave there). */
function renderDiscord(d: AdminDiscord | null) {
  const el = clear(discordEl);
  if (!d) return void el.append(h('div.muted', t('discord.admin.off')));
  const state =
    d.state === 'online'
      ? t('discord.admin.online', { user: d.user ?? '?' })
      : d.state === 'error'
        ? t('discord.admin.error', { error: d.error ?? '?' })
        : t('discord.admin.connecting');
  el.append(
    h(
      'div.row.wrap.admin-discord-head',
      h('span', h('span', { class: `dot${d.state === 'online' ? ' on' : ''}` }), state),
      d.inviteUrl
        ? h(
            'a.btn.small.yellow',
            { href: d.inviteUrl, target: '_blank', rel: 'noopener' },
            emojiImg('➕', 14),
            ` ${t('discord.admin.invite')}`,
          )
        : '',
    ),
  );
  if (d.publicUrlMissing) el.append(h('div.err', t('discord.admin.publicUrl')));
  if (d.guilds.length)
    el.append(
      h('div', h('b', `${t('discord.admin.guilds')}: `), d.guilds.map((g) => g.name).join(', ')),
    );
  el.append(h('div', h('b', `${t('discord.admin.channels')}:`)));
  if (!d.channels.length) el.append(h('div.muted', t('discord.admin.noChannels')));
  for (const c of d.channels) {
    el.append(
      h(
        'div.row.admin-discord-channel',
        { 'data-anchor': `discord:${c.id}` },
        h(
          'span.grow',
          h('b', `#${c.channelName}`),
          h(
            'span.muted',
            ` · ${c.guildName} · ${t('discord.admin.addedBy', { name: c.addedBy })} · ${since(c.addedAt)}`,
          ),
        ),
        confirmBtn('btn.ghost.small', t('discord.admin.remove'), async () => {
          const r = await call('POST', '/api/admin/discord/unsubscribe', { channelId: c.id });
          if (!r.ok) toast(t('admin.error'), { cls: 'err' });
          refresh();
        }),
      ),
    );
  }
}

/** VIP: a PIN protects the profile; VIPs host lobbies and remote-control the game from their phone. */
function vipControls(p: AdminProfile) {
  if (p.vip) {
    // SFW only: the VIP's lobbies are always family friendly (no 🔞 switch in their lobby)
    const sfw = h(
      `button.btn.small${p.sfwOnly ? '.cyan' : '.ghost'}`,
      {
        title: t('admin.sfwOnlyHint'),
        onclick: () => setSfwOnly(p.id, !p.sfwOnly),
      },
      emojiImg(p.sfwOnly ? '🧸' : '🔞', 14),
      ` ${t(p.sfwOnly ? 'admin.sfwOnly' : 'admin.sfwAllowed')}`,
    );
    return h(
      'div.row.vip-ctl',
      sfw,
      confirmBtn('btn.ghost.small', t('admin.vipRemove'), () => setVip(p.id, null)),
    );
  }
  const pin = h('input.input.pin-input', {
    inputmode: 'numeric',
    maxlength: '8',
    placeholder: t('admin.pin'),
    autocomplete: 'off',
  });
  pin.addEventListener('input', () => {
    pin.value = pin.value.replace(/\D/g, '');
  });
  // typing a PIN pauses the refresh (it would clear the field)
  pin.addEventListener('focus', () => {
    editing = true;
  });
  pin.addEventListener('blur', () => {
    editing = false;
  });
  return h(
    'div.row.vip-ctl',
    pin,
    h(
      'button.btn.small.yellow',
      {
        onclick: () => {
          if (!/^\d{4,8}$/.test(pin.value)) {
            pin.classList.add('shake');
            setTimeout(() => pin.classList.remove('shake'), 400);
            return toast(t('admin.badPin'), { cls: 'err' });
          }
          editing = false;
          setVip(p.id, pin.value);
        },
      },
      emojiImg('⭐', 14),
      t('admin.vipMake'),
    ),
  );
}

async function setVip(id: string, pin: string | null) {
  const r = await call('POST', '/api/admin/vip', { id, pin });
  if (!r.ok) toast(t(r.error === 'bad_pin' ? 'admin.badPin' : 'admin.error'), { cls: 'err' });
  refresh();
}

async function setSfwOnly(id: string, on: boolean) {
  const r = await call('POST', '/api/admin/sfw', { id, on });
  if (!r.ok) toast(t('admin.error'), { cls: 'err' });
  refresh();
}

/** Content tracking of a VIP: how much of each game's content their lobbies have used. */
const openContent = new Set<string>();
async function resetTracking(id: string, ns?: string) {
  const r = await call('POST', '/api/admin/tracking/reset', { id, ns });
  if (!r.ok) toast(t('admin.error'), { cls: 'err' });
  refresh();
}

function contentPanel(p: AdminProfile, c: AdminContent | null) {
  const used = c ? c.games.reduce((n, g) => n + g.used, 0) : 0;
  const total = c ? c.games.reduce((n, g) => n + g.total, 0) : 0;
  const cycles = c ? c.games.reduce((n, g) => n + g.cycles, 0) : 0;
  const summary = h(
    'summary',
    emojiImg('📚', 14),
    ` ${t('admin.content.title')}: `,
    h(
      'b',
      t('admin.content.summary', {
        used,
        total,
        pct: total ? Math.round((used / total) * 100) : 0,
      }),
    ),
    h(
      'span.muted',
      ` · ${t('admin.content.cycles', { n: cycles })} · ${t('admin.content.adminResets', { n: c?.adminResets ?? 0 })}`,
    ),
  );
  const box = h('details.admin-content', summary);
  if (openContent.has(p.id)) box.open = true;
  box.addEventListener('toggle', () => {
    if (box.open) openContent.add(p.id);
    else openContent.delete(p.id);
  });
  if (!c || !c.games.length) box.append(h('div.muted', t('admin.content.none')));
  for (const g of c?.games ?? []) {
    const pct = g.total ? Math.min(100, Math.round((g.used / g.total) * 100)) : 0;
    box.append(
      h(
        'div.admin-content-row',
        h('div.admin-content-game', t(`${g.ns}.name`)),
        h('div.admin-bar', h('div', { style: { width: `${pct}%` } })),
        h('div.admin-content-num', t('admin.content.used', { used: g.used, total: g.total })),
        h('div.muted', t('admin.content.cycles', { n: g.cycles })),
        confirmBtn('btn.ghost.small', t('admin.content.resetGame'), () =>
          resetTracking(p.id, g.ns),
        ),
      ),
    );
  }
  box.append(
    h(
      'div.row.admin-content-foot',
      c?.lastAdminReset
        ? h('span.muted', t('admin.content.lastReset', { since: since(c.lastAdminReset) }))
        : '',
      confirmBtn('btn.red.small', t('admin.content.resetAll'), () => resetTracking(p.id)),
    ),
  );
  return box;
}

function renderProfiles(list: AdminProfile[]) {
  const el = clear(profilesEl);
  if (!list.length) return void el.append(h('div.muted', t('admin.empty')));
  const sorted = [...list].sort(
    (a, b) => Number(!!b.vip) - Number(!!a.vip) || a.name.localeCompare(b.name),
  );
  for (const p of sorted) {
    const where = [
      p.lobby ? t('admin.inLobby', { code: p.lobby }) : null,
      p.hosting.length ? t('admin.hosting', { codes: p.hosting.join(', ') }) : null,
    ]
      .filter(Boolean)
      .join(' · ');
    // grid: face | name + status line | actions; the content panel sits under name and actions
    el.append(
      h(
        `div.profile-row${p.vip ? '.is-vip' : ''}`,
        { 'data-anchor': `profile:${p.id}` },
        h('div.profile-face', faceEl(p, 40)),
        h(
          'div.profile-info',
          h('div.pname', p.name, p.vip ? h('span.chip.vip', emojiImg('⭐', 12), 'VIP') : ''),
          h(
            'div.profile-meta',
            h(
              'span',
              h('span', { class: `dot${p.online ? ' on' : ''}` }),
              p.online ? t('admin.online') : t('admin.offline'),
            ),
            h('span.muted', t('admin.games', { n: p.gamesPlayed })),
            where ? h('span.muted', where) : '',
          ),
        ),
        h(
          'div.profile-actions',
          vipControls(p),
          confirmBtn('btn.red.small', t('admin.delete'), async () => {
            const r = await call('DELETE', `/api/admin/profiles/${encodeURIComponent(p.id)}`);
            if (!r.ok) toast(t('admin.error'), { cls: 'err' });
            refresh();
          }),
        ),
        p.vip || p.content ? contentPanel(p, p.content) : '',
      ),
    );
  }
}

// ------------------------------------------------------------- polling
let editing = false;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Bowling training data: how many throws, download all, the latest ones. */
interface TrainingRow {
  file: string;
  at: string;
  player: string;
  target: string | null;
  label: { dir?: string; timing?: string } | null;
  angle: number;
  method: string;
  knocked: number;
  samples: number;
}
async function renderTraining() {
  try {
    const res = await fetch('/api/admin/bowling-training', { cache: 'no-store' });
    if (!res.ok) return;
    const { throws } = (await res.json()) as { throws: TrainingRow[] };
    keepScroll(() => drawTraining(throws));
  } catch {
    // the server is gone – the overview says so
  }
}

function drawTraining(throws: TrainingRow[]) {
  const el = clear(trainingEl);
  el.append(h('div.muted.admin-hint', t('admin.training.hint')));
  if (!throws.length) {
    el.append(h('div.muted', t('admin.training.none')));
    return;
  }
  el.append(
    h(
      'div.row.wrap',
      h(
        'b',
        t('admin.training.count', {
          n: throws.length,
          labelled: throws.filter((x) => x.label && (x.label.dir || x.label.timing)).length,
        }),
      ),
      h(
        'a.btn.small.yellow',
        { href: '/api/admin/bowling-training/export', download: '' },
        emojiImg('💾', 16),
        ` ${t('admin.training.download')}`,
      ),
    ),
  );
  el.append(
    h(
      'table.admin-training',
      h(
        'tr',
        ['when', 'player', 'target', 'measured', 'label', 'pins'].map((k) =>
          h('th', t(`admin.training.col.${k}`)),
        ),
      ),
      throws
        .slice(0, 15)
        .map((x) =>
          h(
            'tr',
            h('td', new Date(x.at).toLocaleString()),
            h('td', x.player),
            h('td', x.target || '–'),
            h('td', `${x.angle}° (${x.method})`),
            h('td', [x.label?.dir, x.label?.timing].filter(Boolean).join(' · ') || '–'),
            h('td', String(x.knocked)),
          ),
        ),
    ),
  );
}

/** Song Quiz downloads + YouTube cookies (404: no music library on this server). */
async function refreshMusic() {
  try {
    const res = await fetch('/api/admin/music', { cache: 'no-store' });
    if (res.status === 404) return keepScroll(() => renderMusic(musicEl, null, call, refresh));
    if (!res.ok) return;
    const m = (await res.json()) as AdminMusic;
    keepScroll(() => renderMusic(musicEl, m, call, refresh));
  } catch {
    // the server is gone – the overview says so
  }
}

async function refresh() {
  clearTimeout(timer);
  renderTraining();
  refreshMusic();
  try {
    const res = await fetch('/api/admin/overview', { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    const o = (await res.json()) as AdminOverview;
    statusEl.textContent = '';
    clear(versionEl).append(
      h('span', `${t('admin.version')} `, h('b', o.version)),
      h('span.muted', ` · ${t('admin.uptime', { since: since(o.startedAt) })}`),
    );
    keepScroll(() => {
      renderLobbies(o.lobbies);
      renderDiscord(o.discord);
      renderModerator(moderatorEl, o.moderator, call);
      if (!editing) renderProfiles(o.profiles);
    });
  } catch {
    statusEl.textContent = t('admin.offlineServer');
  }
  timer = setTimeout(refresh, POLL_MS);
}
refresh();
