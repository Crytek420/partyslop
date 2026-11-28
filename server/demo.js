import { Room } from './room.js';
import { createBotBrain } from './botbrain.js';
import { BUILTIN_ITEMS, SLOTS } from '../public/js/common/items.js';

/**
 * Demo mode: anybody on the join page (no room code needed) can watch a short demo of a game,
 * played by four bots. Every demo runs in its own in-memory room – the real room, profiles,
 * stats and "recently used" content are never touched. The viewer gets the TV views (and
 * events) like a host screen, but cannot send anything (except the drawing sync).
 */
export const DEMO_MS = 60_000;
const BOT_SPEED = 0.35;
const MAX_SESSIONS = 4;
/** Waiting screens are skipped ("Weiter") after this long – intros a bit faster. */
const IDLE_MS = 7_000;
const INTRO_MS = 3_500;

/** Short settings per game (the rest are the game's defaults). Song Quiz needs music → no demo. */
export const DEMO_SETTINGS = {
  quiz: { rounds: 3, answerTime: 10 },
  price: { rounds: 3, answerTime: 10 },
  poker: { startChips: 1000, bigBlind: 100, blindEvery: 1, guessTime: 10, actionTime: 5 },
  whoami: { figures: 1, hintTime: 5, letterTime: 1 },
  bluff: { rounds: 1, writeTime: 20, voteTime: 10, doubleLast: false },
  geo: { rounds: 3, guessTime: 10, mode: 'name' },
  draw: { rounds: 1, drawTime: 30, choices: 3, hints: 2 },
  taboo: { rounds: 1, turnTime: 30, skipPenalty: false },
  durak: { cheating: true, actionTime: 10 },
  quip: { rounds: 1, writeTime: 30, voteTime: 10, finalRound: false },
};

const BOTS = [
  { name: 'Bit', color: '#3ee0d0' },
  { name: 'Byte', color: '#ff4f9a' },
  { name: 'Pixel', color: '#ffd23f' },
  { name: 'Chip', color: '#b36bff' },
];

/** A Store look-alike that lives in memory only (profiles of the demo bots). */
class MemoryStore {
  constructor() {
    this.data = { version: 1, profiles: {}, devices: {}, gameData: {} };
  }

  save() {}

  flush() {}

  profile(id) {
    return (id && this.data.profiles[id]) || null;
  }

  profiles() {
    return Object.values(this.data.profiles);
  }

  findByName(name) {
    return this.profiles().find((p) => p.name === name) || null;
  }

  gameData(gameId) {
    this.data.gameData[gameId] ??= {};
    return this.data.gameData[gameId];
  }

  addBot(i, { name, color }) {
    // every bot gets a random outfit – the demo shows off the shop too
    const equip = {};
    for (const slot of SLOTS) {
      const items = BUILTIN_ITEMS.filter((it) => it.slot === slot);
      if (Math.random() < 0.6) equip[slot] = items[Math.floor(Math.random() * items.length)].id;
    }
    const p = { id: `demo-bot-${i}`, name, color, image: 0, equip, stats: { gamesPlayed: 0, gamesWon: 0, games: {} }, achievements: {} };
    this.data.profiles[p.id] = p;
    return p;
  }
}

/** A socket stand-in for a bot inside the demo room. */
function botSocket(brainRef) {
  return {
    readyState: 1,
    send(raw) {
      brainRef.brain?.onMessage(JSON.parse(raw));
    },
    close() {},
  };
}

class DemoSession {
  constructor(deps, gameId, ws, onEnd) {
    this.ws = ws;
    this.gameId = gameId;
    this.onEnd = onEnd;
    this.ended = false;
    const store = new MemoryStore();
    // the room gets its own store and no auth – everything else (games, i18n, media …) is shared
    this.room = new Room({ ...deps, store, auth: { revokeAll() {}, revokeProfile() {} }, demo: true });
    this.room.selectedGame = gameId;
    this.bots = BOTS.map((b, i) => {
      const prof = store.addBot(i, b);
      const ref = {};
      const sock = botSocket(ref);
      ref.brain = createBotBrain({ speed: BOT_SPEED, send: (o) => this.room.onPlayerMessage(sock, { t: 'game', ...o }) });
      return { prof, sock, ref };
    });
  }

  async start() {
    const { room, ws } = this;
    room.addHost(ws);
    for (const b of this.bots) room.addPlayer(b.sock, b.prof.id);
    this.endsAt = Date.now() + DEMO_MS;
    room.send(ws, { t: 'demo', gameId: this.gameId, endsAt: this.endsAt });
    await room.startGame(this.gameId, DEMO_SETTINGS[this.gameId] || {}, ws);
    if (!room.game) return this.end('failed');
    this.stopTimer = setTimeout(() => this.end('time'), DEMO_MS);
    // the "host" presses "Weiter" on screens that just wait (intros, scores, reveals …)
    this.lastSig = null;
    this.since = Date.now();
    this.tick = setInterval(() => this.autoNext(), 500);
    return true;
  }

  autoNext() {
    const { room } = this;
    if (room.phase === 'podium' || room.phase === 'stats') {
      if (!this.podiumAt) this.podiumAt = Date.now();
      if (Date.now() - this.podiumAt > 6_000) this.end('done');
      return;
    }
    const v = room.hostView;
    const sig = JSON.stringify([v?.screen, v?.data?.screen, v?.data?.key, v?.data?.phase]);
    if (sig !== this.lastSig) {
      this.lastSig = sig;
      this.since = Date.now();
      return;
    }
    const limit = v?.data?.screen === 'intro' ? INTRO_MS : IDLE_MS;
    if (Date.now() - this.since > limit) {
      this.since = Date.now();
      room.onHostMessage(this.ws, { t: 'next' });
    }
  }

  /** Viewer messages: only the drawing sync of Kritzeln is allowed. */
  onViewerMessage(msg) {
    if (msg?.t === 'game' && msg.a === 'sync') this.room.game?.onHost?.({ a: 'sync' });
  }

  end(reason) {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.stopTimer);
    clearInterval(this.tick);
    for (const b of this.bots) b.ref.brain.stop();
    this.room.disposeGame();
    this.room.removeHost(this.ws);
    this.room.send(this.ws, { t: 'demoEnd', reason });
    setTimeout(() => this.ws.close(), 100);
    this.onEnd(this);
  }
}

/** Starts demos for viewers and enforces the limits (one per IP, MAX_SESSIONS in total). */
export class DemoManager {
  constructor(deps) {
    this.deps = deps;
    this.sessions = new Map(); // ws -> session
    this.byIp = new Map();
    this.starts = new Map(); // ip -> [timestamps]
  }

  /** Games that can be demoed: [{ id, icon, name, tagline }] */
  games() {
    if (this.deps.config.demo === false) return [];
    const t = this.deps.i18n.t;
    return [...this.deps.games.values()].filter((g) => DEMO_SETTINGS[g.id]).map((g) => ({
      id: g.id, icon: g.icon, name: t(`${g.id}.name`), tagline: t(`${g.id}.tagline`),
    }));
  }

  async start(ws, gameId, ip) {
    const send = (o) => ws.readyState === 1 && ws.send(JSON.stringify({ ...o, now: Date.now() }));
    const now = Date.now();
    const recent = (this.starts.get(ip) || []).filter((x) => now - x < 60_000);
    if (recent.length >= (this.deps.config.demoStarts ?? 8)) {
      send({ t: 'demoEnd', reason: 'too_many' });
      return ws.close();
    }
    this.starts.set(ip, [...recent, now]);
    if (this.deps.config.demo === false || !DEMO_SETTINGS[gameId] || !this.deps.games.has(gameId)) {
      send({ t: 'demoEnd', reason: 'unknown' });
      return ws.close();
    }
    // one demo per device/IP: a new one replaces the old one
    this.byIp.get(ip)?.end('replaced');
    if (this.sessions.size >= MAX_SESSIONS) {
      send({ t: 'demoEnd', reason: 'busy' });
      return ws.close();
    }
    const s = new DemoSession(this.deps, gameId, ws, (x) => {
      this.sessions.delete(x.ws);
      if (this.byIp.get(ip) === x) this.byIp.delete(ip);
    });
    this.sessions.set(ws, s);
    this.byIp.set(ip, s);
    ws.on('message', (raw) => {
      try {
        s.onViewerMessage(JSON.parse(raw));
      } catch { /* ignore */ }
    });
    ws.on('close', () => s.end('closed'));
    try {
      await s.start();
    } catch (e) {
      console.error('[demo]', e);
      s.end('failed');
    }
    return undefined;
  }
}
