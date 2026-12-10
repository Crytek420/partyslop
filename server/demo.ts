import { Room } from './room.ts';
import { isUntranslated } from './content.ts';
import { createBotBrain, type BotBrain } from './botbrain.ts';
import { Store } from './store.ts';
import { randomOutfit } from './lobbybots.ts';
import type { Auth } from './auth.ts';
import type { Deps, PlayerSocket, Profile, Socket } from './types.ts';
import type { HostToServer, Settings } from '../shared/protocol.ts';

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
export const DEMO_SETTINGS: Record<string, Settings> = {
  quiz: { rounds: 3, answerTime: 10 },
  price: { rounds: 3, answerTime: 10 },
  poker: { startChips: 1000, bigBlind: 100, blindEvery: 1, guessTime: 10, actionTime: 5 },
  whoami: { figures: 1, hintTime: 5, letterTime: 1 },
  bluff: { rounds: 1, writeTime: 20, voteTime: 10, doubleLast: false },
  geo: { rounds: 3, guessTime: 10, mode: 'name' },
  draw: { rounds: 1, drawTime: 30, choices: 3, hints: 2 },
  taboo: { rounds: 1, turnTime: 30, skipPenalty: false },
  durak: { cheating: true, schieben: true, actionTime: 10 },
  quip: { rounds: 1, writeTime: 30, voteTime: 10, finalRound: false },
  salad: { rounds: 1, writeTime: 30, buildTime: 45, voteTime: 10, finalRound: false },
  rap: { rounds: 1, wordTime: 20, writeTime: 45, voteTime: 10, voice: false },
  muehle: { flying: true, moveTime: 10 },
  memory: { pairs: 8, turnTime: 15 },
  bowling: { frames: 2, throwTime: 20 },
  blast: { rounds: 2, roundTime: 90, arenas: 'auto', mix: 'ladder', final: false, items: ['bomb', 'range', 'speed', 'boots', 'fuse', 'pierce', 'bubble', 'mystery'], startKit: 'loaded', ghosts: true },
  snapshot: { duration: 45, cooldown: 4, items: true, pickups: ['speed', 'cloak', 'tiny', 'grenade', 'banana', 'claymore'], respawn: 20 },
  karaoke: { mode: 'battle', judge: 'pitch', difficulty: 'medium', length: 'excerpt', rounds: 1, vocals: 80 },
};

const BOTS = [
  { name: 'Bit', color: '#3ee0d0' },
  { name: 'Byte', color: '#ff4f9a' },
  { name: 'Pixel', color: '#ffd23f' },
  { name: 'Chip', color: '#b36bff' },
];

/** A store that lives in memory only (profiles of the demo bots). */
class MemoryStore extends Store {
  constructor() {
    super(null);
  }

  addBot(i: number, { name, color }: { name: string; color: string }): Profile {
    // every bot gets a random outfit – the demo shows off the shop too
    const equip = randomOutfit();
    const p: Profile = { id: `demo-bot-${i}`, name, color, image: 0, skin: 'robot', equip, createdAt: Date.now(), stats: { gamesPlayed: 0, gamesWon: 0, games: {} }, achievements: {} };
    this.data.profiles[p.id] = p;
    return p;
  }
}

/** Demo rooms never touch real devices: an auth stand-in that does nothing. */
const NO_AUTH = { revokeAll() {}, revokeProfile() {}, revokeRoom() {}, renameRoom() {}, forgetRoom() {} } as unknown as Auth;

/** A socket stand-in for a bot inside the demo room (only send and close are used). */
function botSocket(brainRef: { brain?: BotBrain }): PlayerSocket {
  const sock = {
    readyState: 1,
    send(raw: string) {
      brainRef.brain?.onMessage(JSON.parse(raw));
    },
    close() {},
  };
  return sock as unknown as PlayerSocket;
}

interface Bot {
  prof: Profile;
  sock: PlayerSocket;
  ref: { brain?: BotBrain };
}

class DemoSession {
  ws: Socket;
  gameId: string;
  onEnd: (s: DemoSession) => void;
  ended = false;
  room: Room;
  bots: Bot[];
  endsAt = 0;
  stopTimer?: NodeJS.Timeout;
  tick?: NodeJS.Timeout;
  /** what the TV showed last (to detect screens that just wait) */
  lastSig: string | null = null;
  since = 0;
  podiumAt = 0;

  constructor(deps: Deps, gameId: string, ws: Socket, onEnd: (s: DemoSession) => void) {
    this.ws = ws;
    this.gameId = gameId;
    this.onEnd = onEnd;
    const store = new MemoryStore();
    // the room gets its own store and no auth – everything else (games, i18n, media …) is shared
    this.room = new Room({ ...deps, store, auth: NO_AUTH });
    this.room.selectedGame = gameId;
    this.bots = BOTS.map((b, i) => {
      const prof = store.addBot(i, b);
      const ref: Bot['ref'] = {};
      const sock = botSocket(ref);
      ref.brain = createBotBrain({ speed: BOT_SPEED, texts: deps.i18n.list, send: (o) => this.room.onPlayerMessage(sock, { t: 'game', ...o }) });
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
    // every game view has a screen and a key (and some a phase)
    const data = (v?.screen === 'game' ? v.data : null) as { screen?: string; key?: string; phase?: string } | null;
    const sig = JSON.stringify([v?.screen, data?.screen, data?.key, data?.phase]);
    if (sig !== this.lastSig) {
      this.lastSig = sig;
      this.since = Date.now();
      return;
    }
    const limit = data?.screen === 'intro' ? INTRO_MS : IDLE_MS;
    if (Date.now() - this.since > limit) {
      this.since = Date.now();
      room.onHostMessage(this.ws, { t: 'next' });
    }
  }

  /** Viewer messages: only the drawing sync of Kritzeln is allowed. */
  onViewerMessage(msg: HostToServer | null) {
    if (msg?.t === 'game' && msg.a === 'sync') this.room.game?.onHost?.({ a: 'sync' });
  }

  end(reason: string) {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.stopTimer);
    clearInterval(this.tick);
    for (const b of this.bots) b.ref.brain?.stop();
    this.room.disposeGame();
    this.room.removeHost(this.ws);
    this.room.send(this.ws, { t: 'demoEnd', reason });
    setTimeout(() => this.ws.close(), 100);
    this.onEnd(this);
  }
}

/** Starts demos for viewers and enforces the limits (one per IP, MAX_SESSIONS in total). */
export class DemoManager {
  deps: Deps;
  sessions = new Map<Socket, DemoSession>();
  byIp = new Map<string, DemoSession>();
  /** ip → start times of the last minute */
  starts = new Map<string, number[]>();

  constructor(deps: Deps) {
    this.deps = deps;
  }

  /** Games that can be demoed: [{ id, icon, name, tagline }] */
  games(): { id: string; icon: string; name: string; tagline: string }[] {
    if (this.deps.config.demo === false) return [];
    const t = this.deps.i18n.t;
    return [...this.deps.games.values()].filter((g) => DEMO_SETTINGS[g.id] && !isUntranslated(g, this.deps.config)).map((g) => ({
      id: g.id, icon: g.icon, name: t(`${g.id}.name`), tagline: t(`${g.id}.tagline`),
    }));
  }

  async start(ws: Socket, gameId: string, ip: string) {
    const send = (o: object) => ws.readyState === 1 && ws.send(JSON.stringify({ ...o, now: Date.now() }));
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
        s.onViewerMessage(JSON.parse(String(raw)));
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
