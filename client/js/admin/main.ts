import { h, clear, toast } from '../common/dom.js';
import { loadI18n, t } from '../common/i18n.js';
import { faceEl, emojiImg } from '../common/pixel.js';
import { confirmBtn } from '../common/ui.js';
import type { AdminLobby, AdminOverview, AdminProfile } from '/shared/protocol.js';

/**
 * The admin page (admin port, LAN only): open lobbies and games (end them), profiles (VIP on/off,
 * delete, new VIP) and the running version. Polls GET /api/admin/overview every few seconds.
 */
await loadI18n();

const POLL_MS = 3000;
const app = document.getElementById('app')!;

async function call(method: string, url: string, body?: unknown): Promise<{ ok: boolean; error?: string; [k: string]: unknown }> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined || method !== 'GET' ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  return { ok: res.ok, ...data };
}

const versionEl = h('div.admin-version');
const statusEl = h('div.err');
const lobbiesEl = h('div.admin-lobbies');
const profilesEl = h('div.admin-profiles');

// ------------------------------------------------------------- new VIP
const nameIn = h('input.input', { maxlength: '20', placeholder: t('admin.name'), autocomplete: 'off' });
const pinIn = h('input.input.pin-input', { inputmode: 'numeric', maxlength: '8', placeholder: t('admin.pin'), autocomplete: 'off' });
pinIn.addEventListener('input', () => { pinIn.value = pinIn.value.replace(/\D/g, ''); });
const createErr = h('div.err');
async function createVip() {
  createErr.textContent = '';
  if (!/^\d{4,8}$/.test(pinIn.value)) {
    createErr.textContent = t('admin.badPin');
    return;
  }
  const r = await call('POST', '/api/admin/profiles', { name: nameIn.value, pin: pinIn.value });
  if (!r.ok) {
    createErr.textContent = t(r.error === 'name_taken' ? 'admin.nameTaken' : r.error === 'name_empty' ? 'admin.nameEmpty' : r.error === 'bad_pin' ? 'admin.badPin' : 'admin.error');
    return;
  }
  nameIn.value = '';
  pinIn.value = '';
  refresh();
}

app.append(
  h('header.admin-head', h('div.logo', t('app.name')), h('h1', t('admin.title')), versionEl),
  statusEl,
  h('section.panel', h('h2', emojiImg('📺', 22), ` ${t('admin.lobbies')}`), lobbiesEl),
  h('section.panel',
    h('h2', emojiImg('👥', 22), ` ${t('admin.profiles')}`),
    h('div.muted.admin-hint', emojiImg('⭐', 16), ` ${t('admin.vipHint')}`),
    h('div.row.wrap.admin-new', h('b', t('admin.newVip')), nameIn, pinIn,
      h('button.btn.small.yellow', { onclick: createVip }, emojiImg('⭐', 16), ` ${t('admin.create')}`), createErr),
    profilesEl));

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
    el.append(h('div.admin-lobby',
      h('div.admin-code', l.code),
      h('div.grow',
        h('div', h('b', t('admin.host')), ` ${l.owner?.name ?? '–'} · `, l.hosts ? t('admin.screens', { n: l.hosts }) : h('span.muted', t('admin.noScreen'))),
        h('div', h('b', t('admin.phase')), ` ${t(`admin.phases.${l.phase}`)}${l.phase === 'lobby' ? '' : ` – ${game}`} · ${since(l.createdAt)}`),
        h('div.admin-players', h('b', `${t('admin.players')} (${l.players.filter((p) => p.online).length})`), ' ',
          ...l.players.map((p) => h(`span.admin-player${p.online ? '' : '.off'}`, p.name, p.playing ? ' 🎮' : '')))),
      confirmBtn('btn.red.small', t('admin.kill'), async () => {
        const r = await call('POST', `/api/admin/lobbies/${l.code}/close`);
        if (!r.ok) toast(t('admin.error'), { cls: 'err' });
        refresh();
      })));
  }
}

/** VIP: a PIN protects the profile; VIPs host lobbies and remote-control the game from their phone. */
function vipControls(p: AdminProfile) {
  if (p.vip) {
    return h('div.row.vip-ctl', h('span.chip.vip', emojiImg('⭐', 14), 'VIP'),
      confirmBtn('btn.ghost.small', t('admin.vipRemove'), () => setVip(p.id, null)));
  }
  const pin = h('input.input.pin-input', { inputmode: 'numeric', maxlength: '8', placeholder: t('admin.pin'), autocomplete: 'off' });
  pin.addEventListener('input', () => { pin.value = pin.value.replace(/\D/g, ''); });
  // typing a PIN pauses the refresh (it would clear the field)
  pin.addEventListener('focus', () => { editing = true; });
  pin.addEventListener('blur', () => { editing = false; });
  return h('div.row.vip-ctl', pin, h('button.btn.small.yellow', {
    onclick: () => {
      if (!/^\d{4,8}$/.test(pin.value)) {
        pin.classList.add('shake');
        setTimeout(() => pin.classList.remove('shake'), 400);
        return toast(t('admin.badPin'), { cls: 'err' });
      }
      editing = false;
      setVip(p.id, pin.value);
    },
  }, emojiImg('⭐', 14), t('admin.vipMake')));
}

async function setVip(id: string, pin: string | null) {
  const r = await call('POST', '/api/admin/vip', { id, pin });
  if (!r.ok) toast(t(r.error === 'bad_pin' ? 'admin.badPin' : 'admin.error'), { cls: 'err' });
  refresh();
}

function renderProfiles(list: AdminProfile[]) {
  const el = clear(profilesEl);
  if (!list.length) return void el.append(h('div.muted', t('admin.empty')));
  const sorted = [...list].sort((a, b) => Number(!!b.vip) - Number(!!a.vip) || a.name.localeCompare(b.name));
  for (const p of sorted) {
    const where = [p.lobby ? t('admin.inLobby', { code: p.lobby }) : null, p.hosting.length ? t('admin.hosting', { codes: p.hosting.join(', ') }) : null].filter(Boolean).join(' · ');
    el.append(h('div.profile-row',
      faceEl(p, 40),
      h('div.pname', p.name),
      h('div', h('span', { class: `dot${p.online ? ' on' : ''}` }), p.online ? t('admin.online') : t('admin.offline'), where ? h('span.muted', ` · ${where}`) : ''),
      h('div.muted', t('admin.games', { n: p.gamesPlayed })),
      vipControls(p),
      confirmBtn('btn.red.small', t('admin.delete'), async () => {
        const r = await call('DELETE', `/api/admin/profiles/${encodeURIComponent(p.id)}`);
        if (!r.ok) toast(t('admin.error'), { cls: 'err' });
        refresh();
      })));
  }
}

// ------------------------------------------------------------- polling
let editing = false;
let timer: ReturnType<typeof setTimeout> | undefined;

async function refresh() {
  clearTimeout(timer);
  try {
    const res = await fetch('/api/admin/overview', { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    const o = (await res.json()) as AdminOverview;
    statusEl.textContent = '';
    clear(versionEl).append(h('span', `${t('admin.version')} `, h('b', o.version)), h('span.muted', ` · ${t('admin.uptime', { since: since(o.startedAt) })}`));
    renderLobbies(o.lobbies);
    if (!editing) renderProfiles(o.profiles);
  } catch {
    statusEl.textContent = t('admin.offlineServer');
  }
  timer = setTimeout(refresh, POLL_MS);
}
refresh();
