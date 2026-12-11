import { h, clear } from '../common/dom.js';
import { showEmoteSpace } from '../host/emote-space.js';
import { loadI18n, t, fmt, points } from '../common/i18n.js';
import { serverNow } from '../common/ws.js';
import { audio } from '../common/audio.js';
import {
  avatarEl,
  faceEl,
  emojiImg,
  rawEmojiImg,
  iconText,
  gameIcon,
  crownEl,
  chipStack,
} from '../common/pixel.js';
import { unknownPlayer, type HostApi, type HostModule } from '../common/api.js';
import { fakePlayers, type Fixture, type Fixtures, type PreviewCtx } from './fixture.js';
import type { RoomPlayer } from '/shared/protocol.js';

/**
 * TV preview (/preview.html): a game's host screen rendered from sample data – no lobby, no
 * server game, no bots, no timers to wait for. For working on TV layouts and for screenshots
 * (scripts/shoot.ts).
 *
 *   /preview.html                                    index: every game and fixture
 *   /preview.html?game=poker&fixture=bet&players=8   one screen
 *   …&seed=3                                         other fake players (outfits, builds)
 *
 * Fixtures: client/games/<id>/fixtures.ts (see ./fixture.ts). When the screen is ready,
 * <html data-preview="ready"> is set (or "error"), after flying chips & co. have landed
 * (…&nosettle: right away); errors are collected in window.__previewErrors.
 */

/** Games with client/games/<id>/fixtures.ts – the server lists them (GET /preview/games.json). */
async function previewGames(): Promise<string[]> {
  const res = await fetch('/preview/games.json');
  if (!res.ok) throw new Error(`/preview/games.json: HTTP ${res.status}`);
  return (await res.json()).games;
}

declare global {
  interface Window {
    __previewErrors: string[];
    /** index mode: game → fixture ids with their default and allowed player counts */
    __previewGames?: Record<
      string,
      { id: string; title: string; players: number; min: number; max: number }[]
    >;
  }
}

window.__previewErrors = [];
window.addEventListener('error', (e) => window.__previewErrors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) =>
  window.__previewErrors.push(String(e.reason?.stack || e.reason)),
);

await loadI18n();

const q = new URLSearchParams(location.search);
const app = document.getElementById('app')!;
let players: RoomPlayer[] = [];

const api: HostApi = {
  send: () => {},
  game: () => {},
  player: (pid) => players.find((p) => p.id === pid) || unknownPlayer(pid),
  players: () => players,
  room: () => null,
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

const loadFixtures = async (id: string): Promise<Fixtures<any>> =>
  (await import(`/games/${id}/fixtures.js`)).fixtures;
const range = (f: Fixture<unknown>) => ({
  players: f.players ?? 4,
  min: f.min ?? 1,
  max: f.max ?? 8,
});

async function index() {
  const games: NonNullable<Window['__previewGames']> = {};
  const screen = h(
    'div.screen.preview-index',
    h('h1', 'TV preview'),
    h(
      'div.muted',
      'Sample data instead of a running game. Add fixtures in client/games/<id>/fixtures.ts.',
    ),
  );
  for (const id of await previewGames()) {
    const fx = await loadFixtures(id);
    games[id] = Object.entries(fx).map(([fid, f]) => ({ id: fid, title: f.title, ...range(f) }));
    screen.append(
      h('h2', t(`${id}.name`)),
      h(
        'ul',
        games[id].map((f) => {
          const url = (n?: number) => `?game=${id}&fixture=${f.id}${n ? `&players=${n}` : ''}`;
          const counts = [...new Set([f.min, 3, 6, f.max])]
            .filter((n) => n >= f.min && n <= f.max && n !== f.players)
            .sort((a, b) => a - b);
          return h(
            'li',
            h('a', { href: url() }, f.id),
            ` – ${f.title}`,
            h(
              'span.counts',
              counts.map((n) => h('a', { href: url(n) }, `${n}P`)),
            ),
          );
        }),
      ),
    );
  }
  app.append(screen);
  window.__previewGames = games;
}

async function show(gameId: string) {
  const fx = await loadFixtures(gameId);
  const fid = q.get('fixture') || Object.keys(fx)[0];
  const f = fx[fid];
  if (!f) throw new Error(`no fixture "${fid}" for ${gameId} (has: ${Object.keys(fx).join(', ')})`);
  const r = range(f);
  const n = Math.min(r.max, Math.max(r.min, Number(q.get('players')) || r.players));
  players = fakePlayers(n, Number(q.get('seed')) || 1);
  const ctx: PreviewCtx = { players, now: Date.now() };
  document.title = `${gameId} · ${fid} · ${n}P – Preview`;
  // the TV's top bar (Weiter / Abbrechen / sound) – game headers leave room for it
  document.body.append(
    h(
      'div.topbar',
      h('button.btn.ghost.small', ...iconText(t('game.skip'))),
      h('button.btn.red.small', t('game.abort')),
      h('button.btn.ghost.icon.music-btn', emojiImg('🎵', 28)),
      h('button.btn.ghost.icon', emojiImg('🔊', 28)),
    ),
  );
  const mod: HostModule = await import(`/games/${gameId}/host.js`);
  const el = h('div.screen');
  app.append(el);
  const screen = mod.mount(el, api);
  const views = f.view(ctx);
  for (const [i, v] of (Array.isArray(views) ? views : [views]).entries()) {
    if (i) await frames(2);
    screen.update(v);
  }
  for (const e of f.events?.(ctx) || []) screen.onEvent?.(e);
  if (f.emotes) await frames(2);
  for (const { pid, emote } of f.emotes?.(ctx) || []) screen.onEmote?.(pid, emote);
  // &emotes=1: what emotes keep free on this screen, and where a burst of them would land
  if (q.get('emotes')) {
    await frames(2);
    showEmoteSpace(screen);
  }
}

const frames = (n: number) =>
  new Promise<void>((r) => {
    const next = (k: number) => (k ? requestAnimationFrame(() => next(k - 1)) : r());
    next(n);
  });

/**
 * Waits until the screen has settled: no scripted animation (flying chips …) has run for
 * `quietMs` – they often start after a delay. CSS animations (pop-ins, banners, idle bobbing)
 * don't count. Gives up after `maxMs`.
 */
async function settle(quietMs = 600, maxMs = 6000) {
  const start = performance.now();
  let busyAt = start;
  while (performance.now() - start < maxMs) {
    await new Promise((r) => setTimeout(r, 100));
    const busy = document
      .getAnimations()
      .some(
        (a) =>
          !(a instanceof CSSAnimation) &&
          !(a instanceof CSSTransition) &&
          a.playState === 'running',
      );
    if (busy) busyAt = performance.now();
    else if (performance.now() - busyAt >= quietMs) return;
  }
}

try {
  const game = q.get('game');
  if (game) await show(game);
  else await index();
  await document.fonts.ready;
  // layout code that measures (ResizeObserver, fit-to-size loops) has run, chips have landed
  await frames(2);
  if (game && !q.has('nosettle')) await settle();
  document.documentElement.dataset.preview = window.__previewErrors.length ? 'error' : 'ready';
} catch (err) {
  const msg = String((err as Error)?.stack || err);
  window.__previewErrors.push(msg);
  clear(app).append(h('div.screen', h('h2', 'Preview failed'), h('pre', msg)));
  document.documentElement.dataset.preview = 'error';
}
