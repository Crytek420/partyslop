import { RoundGame, rankScores } from '../base.ts';
import type { GameDef, HostMsg } from '../../types.ts';
import type { RankingInput, Team } from '../../../shared/protocol.ts';
import type {
  MemoryBoard,
  MemoryCard,
  MemoryMode,
  MemoryPlayerView,
  MemorySettings,
  MemoryTypes,
  PlayerScore,
  TeamScore,
} from '../../../shared/games/memory.ts';

const INTRO_MS = 12_000;
/** how long a missed pair stays face up */
const MISS_MS = 2_200;
const END_MS = 3_500;

/** Card faces: distinct shapes and colors, still readable as tiny pixel emojis. */
export const SYMBOLS = [
  '🍎',
  '🍌',
  '🍇',
  '🍉',
  '🍓',
  '🥕',
  '🌽',
  '🍄',
  '🌵',
  '🌻',
  '🌈',
  '⭐',
  '🌙',
  '🔥',
  '💧',
  '❄️',
  '⚡',
  '🐸',
  '🐷',
  '🐙',
  '🦊',
  '🐧',
  '🐝',
  '🐞',
  '🦋',
  '🐢',
  '🐳',
  '🎈',
  '🎁',
  '🔔',
  '🚀',
  '🚗',
  '⚽',
  '🎲',
  '👑',
  '💎',
  '🍕',
  '🍩',
];
export const MIN_PAIRS = 4;
export const MAX_PAIRS = 30;

function shuffle<T>(a: T[], rnd = Math.random): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** A shuffled deck of `pairs` pairs (each symbol twice). */
export function makeDeck(pairs: number, rnd = Math.random): string[] {
  const syms = shuffle([...SYMBOLS], rnd).slice(0, Math.max(1, Math.min(pairs, SYMBOLS.length)));
  return shuffle([...syms, ...syms], rnd);
}

/**
 * "Pärchenjagd" (pairs). Flip two cards: a pair stays open, scores and you go again; a miss
 * passes the turn. Free-for-all: one player after the other. Teams: everybody in the team at turn
 * may flip any card – they have to agree out loud who taps what.
 */
class Memory extends RoundGame<MemoryTypes, MemorySettings> {
  syms: string[];
  cards: MemoryCard['state'][];
  foundBy: (string | undefined)[];
  /** cards that have been face up at least once */
  seen = new Set<number>();
  /** flipped this turn and not yet resolved (0–2) */
  open: number[] = [];
  mode: MemoryMode;
  teams: Team[] = [];
  teamScore = new Map<number, number>();
  /** free-for-all: turn order */
  order: string[] = [];
  turnIdx = -1;
  turnPid: string | null = null;
  turnTeam: number | null = null;
  turnNo = 0;
  streak = 0;
  endsAt = 0;
  /** a missed pair is on display */
  locked = false;
  /** the first card of the open pair had never been seen (a blind pair is "lucky") */
  firstFresh = false;

  constructor(ctx: Memory['ctx'], s: MemorySettings) {
    super(ctx, s);
    this.syms = makeDeck(s.pairs);
    this.cards = this.syms.map(() => 'down');
    this.foundBy = this.syms.map(() => undefined);
    this.teams = ctx.teams();
    this.mode = this.teams.length >= 2 ? 'teams' : 'ffa';
  }

  override start() {
    this.initScores();
    for (const tm of this.teams) this.teamScore.set(tm.id, 0);
    this.order = shuffle(this.ctx.participants());
    this.phase = 'intro';
    const info = {
      mode: this.mode,
      pairs: this.syms.length / 2,
      turnTime: this.s.turnTime,
      teams: this.teamInfo(),
      players: this.playerScores(),
    };
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt: Date.now() + INTRO_MS, ...info });
    this.ctx.allPlayers((pid) => ({
      screen: 'intro',
      key: 'intro',
      ...info,
      myTeam: this.ctx.teamOf(pid),
    }));
    this.after(INTRO_MS, () => {
      this.phase = 'play';
      this.nextTurn();
    });
  }

  teamInfo(): TeamScore[] {
    if (this.mode !== 'teams') return [];
    return this.ctx.teams().map((tm) => ({ ...tm, score: this.teamScore.get(tm.id) || 0 }));
  }

  playerScores(): PlayerScore[] {
    return [...this.scores].map(([pid, score]) => ({ pid, score }));
  }

  // ------------------------------------------------------------------ turns

  /** Passes the turn to the next player (free-for-all) or the other team. */
  nextTurn() {
    if (this.phase !== 'play') return;
    this.turnNo++;
    this.streak = 0;
    this.open = [];
    if (this.mode === 'teams') {
      this.teams = this.ctx.teams();
      const ids = this.teams.map((tm) => tm.id);
      let idx =
        this.turnTeam === null
          ? Math.floor(Math.random() * ids.length)
          : ids.indexOf(this.turnTeam) + 1;
      // skip teams without anybody online
      for (let k = 0; k < ids.length; k++, idx++) {
        const tm = this.teams[idx % ids.length];
        if (tm.members.some((p) => this.ctx.isOnline(p))) break;
      }
      this.turnTeam = ids[idx % ids.length] ?? null;
      for (const pid of this.teams.find((tm) => tm.id === this.turnTeam)?.members || [])
        this.ctx.playerEvent(pid, { e: 'yourTurn' });
    } else {
      for (let k = 0; k < this.order.length; k++) {
        this.turnIdx = (this.turnIdx + 1) % this.order.length;
        if (this.ctx.isOnline(this.order[this.turnIdx])) break;
      }
      this.turnPid = this.order[this.turnIdx] ?? null;
      if (this.turnPid) this.ctx.playerEvent(this.turnPid, { e: 'yourTurn' });
    }
    this.ctx.hostEvent({ e: 'turn' });
    this.armTimer();
    this.broadcast();
  }

  /** Nobody flipped a card in time → the turn passes on. */
  armTimer() {
    this.endsAt = Date.now() + this.s.turnTime * 1000;
    this.after(this.s.turnTime * 1000, () => {
      // the player at turn let the time run out (not: left the game) – the TV sounds sad
      if (this.phase === 'play') this.ctx.hostEvent({ e: 'timeout' });
      this.timeout();
    });
  }

  timeout() {
    if (this.phase !== 'play') return;
    for (const i of this.open) this.cards[i] = 'down';
    this.nextTurn();
  }

  mayFlip(pid: string): boolean {
    if (this.mode === 'teams')
      return this.turnTeam !== null && this.ctx.teamOf(pid) === this.turnTeam;
    return pid === this.turnPid;
  }

  flip(pid: string, i: number) {
    if (this.phase !== 'play' || this.locked || this.open.length >= 2 || !this.mayFlip(pid)) return;
    if (!Number.isInteger(i) || i < 0 || i >= this.cards.length || this.cards[i] !== 'down') return;
    const fresh = !this.seen.has(i);
    if (!this.open.length) this.firstFresh = fresh;
    this.seen.add(i);
    this.cards[i] = 'up';
    this.open.push(i);
    this.ctx.hostEvent({ e: 'flip', i });
    if (this.open.length < 2) {
      this.armTimer();
      return this.broadcast();
    }
    const [a, b] = this.open;
    if (this.syms[a] === this.syms[b]) return this.match(pid, a, b, fresh && this.firstFresh);
    // a miss although the partner of the first card had been turned over before: forgotten
    const forgot = this.cards.some(
      (c, j) =>
        c === 'down' && j !== a && j !== b && this.syms[j] === this.syms[a] && this.seen.has(j),
    );
    if (forgot)
      this.ctx.moderate({
        kind: 'forgot',
        what: `${this.pname(pid)} hat danebengegriffen, obwohl die passende Karte vorhin schon offen lag.`,
        weight: 0.35,
        stale: () => this.phase !== 'play',
      });
    // a miss: show both cards for a moment, then the next one is at turn
    this.locked = true;
    this.endsAt = 0;
    this.ctx.hostEvent({ e: 'miss' });
    this.broadcast();
    this.after(MISS_MS, () => this.hideMiss());
  }

  hideMiss() {
    this.locked = false;
    for (const i of this.open) this.cards[i] = 'down';
    this.nextTurn();
  }

  match(pid: string, a: number, b: number, lucky: boolean) {
    const { ctx } = this;
    this.cards[a] = this.cards[b] = 'gone';
    this.foundBy[a] = this.foundBy[b] = pid;
    this.open = [];
    this.streak++;
    this.addScore(pid, 1);
    if (this.mode === 'teams' && this.turnTeam !== null)
      this.teamScore.set(this.turnTeam, (this.teamScore.get(this.turnTeam) || 0) + 1);
    ctx.stat(pid, 'pairs');
    if (lucky) ctx.unlock(pid, 'lucky');
    if (this.streak === 3) {
      if (this.mode === 'teams')
        for (const m of this.teams.find((tm) => tm.id === this.turnTeam)?.members || [])
          ctx.unlock(m, 'streak');
      else ctx.unlock(pid, 'streak');
    }
    ctx.hostEvent({ e: 'match', by: pid });
    const stale = () => this.phase !== 'play';
    if (this.streak >= 3)
      ctx.moderate({
        kind: 'streak',
        what: `${this.pname(pid)} hat schon ${this.streak} Paare am Stück gefunden.`,
        weight: 0.6,
        stale,
      });
    else if (lucky)
      ctx.moderate({
        kind: 'lucky',
        what: `${this.pname(pid)} findet ein Paar mit zwei Karten, die noch nie offen lagen – pures Glück.`,
        weight: 0.5,
        stale,
      });
    if (this.cards.every((c) => c === 'gone')) return this.gameOver();
    // found a pair → same player / team goes again
    this.armTimer();
    this.broadcast();
  }

  gameOver() {
    this.phase = 'over';
    this.stopTimer();
    this.endsAt = 0;
    this.ctx.hostEvent({ e: 'done' });
    this.broadcast();
    this.after(END_MS, () => this.finish());
  }

  // ------------------------------------------------------------------ views

  board(): MemoryBoard {
    return {
      screen: 'board',
      key: 'board',
      mode: this.mode,
      pairs: this.syms.length / 2,
      cards: this.cards.map((state, i) =>
        state === 'down' ? { state, sym: null } : { state, sym: this.syms[i], by: this.foundBy[i] },
      ),
      teams: this.teamInfo(),
      players: this.playerScores(),
      turnPid: this.mode === 'ffa' ? this.turnPid : null,
      turnTeam: this.mode === 'teams' ? this.turnTeam : null,
      endsAt: this.endsAt,
      streak: this.streak,
      done: this.phase === 'over',
    };
  }

  playerView(pid: string, b = this.board()): MemoryPlayerView {
    return {
      ...b,
      myTurn: this.phase === 'play' && !this.locked && this.mayFlip(pid),
      myTeam: this.ctx.teamOf(pid),
    };
  }

  broadcast() {
    const b = this.board();
    this.ctx.host(b);
    this.ctx.allPlayers((pid) => this.playerView(pid, b));
  }

  onPlayer(pid: string, msg: MemoryTypes['playerMsg']) {
    if (msg?.a === 'flip') this.flip(pid, Number(msg.i));
  }

  override onHost(msg: HostMsg<MemoryTypes>) {
    // "Weiter": ends the intro / the miss display, or passes the turn on
    if (msg.a === 'next') this.skip();
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    if (this.mode === 'teams') {
      const teams = this.teamInfo();
      const ranked = rankScores(teams.map((tm) => ({ pid: tm.id, score: tm.score })));
      const best = ranked.filter((r) => r.rank === 1);
      if (best.length === 1)
        for (const pid of teams.find((tm) => tm.id === best[0].pid)!.members)
          ctx.unlock(pid, 'team_win');
      const ranking: RankingInput[] = [];
      for (const tm of teams)
        for (const pid of tm.members)
          ranking.push({ id: pid, score: tm.score, label: `${tm.name}: ${tm.score}` });
      return ctx.finish(ranking, { teams: teams.map((tm) => ({ id: tm.id, score: tm.score })) });
    }
    ctx.finish(
      this.standings().map((s) => ({
        id: s.pid,
        score: s.score,
        label: ctx.t('memory.pairsLabel', { n: s.score }),
      })),
    );
  }

  onJoin(pid: string) {
    if (!this.scores.has(pid)) this.scores.set(pid, 0);
    if (!this.order.includes(pid)) this.order.push(pid);
    if (this.phase === 'play' || this.phase === 'over') {
      this.ctx.player(pid, this.playerView(pid));
      this.ctx.host(this.board());
    } else this.ctx.player(pid, { screen: 'wait', key: 'wait' });
    return true;
  }

  onLeave(pid: string) {
    if (this.phase !== 'play' || this.locked) return;
    const gone =
      this.mode === 'teams'
        ? !(this.teams.find((tm) => tm.id === this.turnTeam)?.members || []).some(
            (p) => p !== pid && this.ctx.isOnline(p),
          )
        : pid === this.turnPid;
    if (gone) this.timeout();
  }
}

const memory: GameDef<MemorySettings, MemoryTypes> = {
  id: 'memory',
  order: 140,
  demo: { pairs: 8, turnTime: 15 },
  moderator: {
    talk: 0.25,
    about: 'Pärchenjagd: Karten umdrehen und Paare finden – wer sich am meisten merkt, gewinnt.',
  },
  icon: '🃏',
  minPlayers: 1,
  maxPlayers: 16,
  // free-for-all by default; the lobby can switch to two teams
  teams: { min: 2, max: 2, minPerTeam: 1, optional: true },
  achievements: [
    { id: 'streak', icon: '🔥' },
    { id: 'lucky', icon: '🍀' },
    { id: 'team_win', icon: '🏆' },
  ],
  stats: ['pairs'],

  settingsSchema() {
    return [
      { key: 'pairs', type: 'number', min: MIN_PAIRS, max: MAX_PAIRS, step: 1, default: 12 },
      { key: 'turnTime', type: 'number', min: 10, max: 60, step: 5, default: 20, unit: 's' },
    ];
  },

  create(ctx, settings) {
    return new Memory(ctx, settings);
  },
};
export default memory;
