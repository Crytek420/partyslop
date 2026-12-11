import { h, clear } from '../common/dom.js';
import { showEmoteSpace } from '../host/emote-space.js';
import { loadI18n, t, fmt, points } from '../common/i18n.js';
import { serverNow, syncClock } from '../common/ws.js';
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
import { unknownPlayer, type GameScreen, type HostApi, type HostModule } from '../common/api.js';
import type { HostView, RoomPlayer, ServerToHost } from '/shared/protocol.js';
import { wordmark } from '../common/brand.js';

/**
 * Demo viewer (/demo.html?game=<id>): shows the TV screens of a demo game played by bots
 * (server/demo.ts). It is a stripped-down host screen: no lobby, no controls – it only watches.
 * Usually shown in an iframe of the phone app, scaled to fit.
 */
await loadI18n();

const gameId = new URLSearchParams(location.search).get('game') || '';
const app = document.getElementById('app')!;
const state = {
  players: new Map<string, RoomPlayer>(),
  endsAt: null as number | null,
  gameName: '',
};

const api: HostApi = {
  send: () => {},
  // the viewer can't control the game – only Kritzeln's drawing sync is passed on
  game: (msg) => {
    if ((msg as { a?: string })?.a === 'sync')
      ws.readyState === 1 && ws.send(JSON.stringify({ t: 'game', a: 'sync' }));
  },
  player: (pid) => state.players.get(pid) || unknownPlayer(pid),
  players: () => [...state.players.values()],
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

// ------------------------------------------------------------------ banner
const timeEl = h('span.demo-time');
const soundBtn = h(
  'button.btn.small.ghost',
  {
    onclick: () => {
      audio.unlock();
      soundBtn.classList.add('hidden');
    },
  },
  emojiImg('🔊', 18),
  t('demo.sound'),
);
const titleEl = h('span.demo-title');
document.body.append(
  h('div.demo-banner', h('span.demo-badge', 'DEMO'), titleEl, h('span.grow'), soundBtn, timeEl),
);
setInterval(() => {
  if (!state.endsAt) return;
  timeEl.textContent = `${Math.max(0, Math.ceil((state.endsAt - serverNow()) / 1000))} s`;
}, 250);

// &emotes=1 (layout check): what emotes keep free on the game screen, updated twice a second
if (new URLSearchParams(location.search).get('emotes'))
  setInterval(() => showEmoteSpace(current.inst), 500);

// ------------------------------------------------------------------ screens
type Screen = Partial<GameScreen<unknown>>;
let current: { key: string | null; inst: Screen | null } = { key: null, inst: null };
let mod: HostModule | null = null;
function mount(key: string, factory: (el: HTMLElement) => Screen | void): Screen {
  if (current.key === key && current.inst) return current.inst;
  current.inst?.destroy?.();
  clear(app);
  const el = h('div.screen');
  app.append(el);
  const inst = factory(el) || {};
  current = { key, inst };
  return inst;
}

function loading(text = t('common.loading')) {
  mount(`loading-${text}`, (el) => {
    el.classList.add('center-screen');
    el.append(h('h2.blink', text));
  });
}

/** End of the game: a simple ranking (the real podium lives in the host app). */
function ranking(view: Extract<HostView, { screen: 'podium' }>) {
  mount('podium', (el) => {
    el.classList.add('center-screen', 'demo-podium');
    audio.fanfare();
    el.append(
      h('h1', t('podium.title')),
      h(
        'div.demo-ranking',
        view.ranking.map((r) => {
          const p = api.player(r.id);
          return h(
            'div.demo-rank',
            h('div.demo-place', `${r.rank}.`),
            avatarEl(p, { pose: r.pose, scale: r.rank === 1 ? 6 : 4, name: true }),
            h('div.demo-score', r.label || points(r.score)),
          );
        }),
      ),
    );
  });
}

function ended(reason: string) {
  current.inst?.destroy?.();
  current = { key: 'end', inst: {} };
  audio.fadeOutMusic(0.5);
  const texts: Record<string, string> = {
    busy: t('demo.busy'),
    too_many: t('demo.tooMany'),
    failed: t('demo.failed'),
    unknown: t('demo.failed'),
  };
  const text = texts[reason] || t('demo.over');
  clear(app).append(
    h(
      'div.screen.center-screen',
      wordmark('logo demo-end-logo'),
      h('h2', text),
      h('div.muted', t('demo.joinHint')),
    ),
  );
  window.parent?.postMessage({ partyslopDemo: 'end', reason }, location.origin);
}

// ------------------------------------------------------------------ socket
const ws = new WebSocket(
  `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/demo?game=${encodeURIComponent(gameId)}`,
);
let done = false;
loading();
ws.onmessage = async (e) => {
  let m: ServerToHost;
  try {
    m = JSON.parse(e.data);
  } catch {
    return;
  }
  syncClock(m.now);
  switch (m.t) {
    case 'room': {
      state.players = new Map(m.players.map((p) => [p.id, p]));
      const g = m.games?.find((x) => x.id === gameId);
      if (g) titleEl.textContent = g.name;
      break;
    }
    case 'demo':
      state.endsAt = m.endsAt;
      break;
    case 'view': {
      const v = m.view;
      if (!v) return;
      if (v.screen === 'game') {
        const game: HostModule = (mod ??= await import(`/games/${v.game}/host.js`));
        mount(`game:${v.game}`, (el) => game.mount(el, api)).update?.(v.data);
      } else if (v.screen === 'podium') ranking(v);
      else if (v.screen !== 'stats') loading();
      break;
    }
    case 'gameEvent':
      current.inst?.onEvent?.(m.data);
      break;
    case 'demoEnd':
      done = true;
      ended(m.reason);
      break;
    default:
  }
};
ws.onclose = () => {
  if (!done) ended('closed');
};
