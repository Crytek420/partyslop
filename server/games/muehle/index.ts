import { RoundGame } from '../base.ts';
import { shuffle } from '../../util.ts';
import { MuehleEngine, type MoveResult } from './engine.ts';
import type { GameDef } from '../../types.ts';
import type {
  MuehleBoard,
  MuehleEvent,
  MuehleMsg,
  MuehleSettings,
  MuehleTypes,
  Side,
} from '../../../shared/games/muehle.ts';

const INTRO_MS = 12_000;
const END_MS = 6_000;
/** players who are offline move (randomly) after this long */
const OFFLINE_MS = 3_000;
export const MAX_BOARDS = 4;

interface Board {
  id: number;
  pids: [string, string];
  g: MuehleEngine;
  endsAt: number;
  cancel: (() => void) | null;
  /** mills closed in a row per side (achievement "Zwickmühle") */
  streak: [number, number];
}

/**
 * Mühle (Nine Men's Morris): two players per board, up to four boards in parallel with random
 * pairings. With an odd number of players one of them sits out. Every board has its own move
 * timer; the game ends when the last board is decided.
 */
class Muehle extends RoundGame<MuehleTypes, MuehleSettings> {
  boards: Board[] = [];
  bench: string[] = [];
  boardOf = new Map<string, Board>();

  constructor(ctx: Muehle['ctx'], s: MuehleSettings) {
    super(ctx, s);
    const order = shuffle(ctx.participants());
    const n = Math.min(MAX_BOARDS, Math.floor(order.length / 2));
    for (let i = 0; i < n; i++) {
      const b: Board = {
        id: i,
        pids: [order[2 * i], order[2 * i + 1]],
        g: new MuehleEngine({ flying: s.flying }),
        endsAt: 0,
        cancel: null,
        streak: [0, 0],
      };
      this.boards.push(b);
      for (const pid of b.pids) this.boardOf.set(pid, b);
    }
    this.bench = order.slice(2 * n);
  }

  override start() {
    this.phase = 'intro';
    this.ctx.host({
      screen: 'intro',
      key: 'intro',
      endsAt: Date.now() + INTRO_MS,
      pairs: this.boards.map((b) => b.pids),
      bench: this.bench,
      flying: this.s.flying,
    });
    this.ctx.allPlayers((pid) => {
      const b = this.boardOf.get(pid);
      if (!b) return { screen: 'bench', key: 'bench' };
      const side = b.pids.indexOf(pid) as Side;
      return {
        screen: 'intro',
        key: 'intro',
        side,
        opponent: b.pids[1 - side],
        flying: this.s.flying,
      };
    });
    this.after(INTRO_MS, () => {
      this.phase = 'play';
      for (const b of this.boards) this.arm(b);
      this.broadcast();
    });
  }

  // ------------------------------------------------------------------ flow

  /** Starts the move timer of the player to move on a board. */
  arm(b: Board) {
    b.cancel?.();
    b.cancel = null;
    if (b.g.over) {
      b.endsAt = 0;
      return;
    }
    const pid = b.pids[b.g.turn];
    const ms = this.ctx.isOnline(pid) ? this.s.moveTime * 1000 : OFFLINE_MS;
    b.endsAt = Date.now() + ms;
    b.cancel = this.ctx.timer(ms, () => {
      b.cancel = null;
      const a = b.g.randomAction();
      if (a) this.play(b, pid, a);
    });
  }

  /** Applies a move of `pid` on board `b`; false if it was not allowed. */
  play(b: Board, pid: string, msg: MuehleMsg): boolean {
    const side = b.pids.indexOf(pid) as Side;
    const g = b.g;
    const kind = msg.a;
    let r: MoveResult;
    if (msg.a === 'place') r = g.place(side, Number(msg.p));
    else if (msg.a === 'move') r = g.move(side, Number(msg.from), Number(msg.to));
    else if (msg.a === 'remove') r = g.remove(side, Number(msg.p));
    else return false;
    if (!r.ok) {
      this.ctx.playerEvent(pid, { e: 'error', error: r.error });
      return false;
    }
    const { ctx } = this;
    const evs: MuehleEvent[] = [];
    if (kind === 'place' || kind === 'move') {
      evs.push({ e: kind, board: b.id, pid });
      if (r.mill) {
        evs.push({ e: 'mill', board: b.id, pid });
        const opp = b.pids[1 - side];
        ctx.moderate({
          kind: 'mill',
          what: `${this.pname(pid)} schließt eine Mühle gegen ${this.pname(opp)} und darf einen Stein wegnehmen.`,
          weight: 0.3,
          stale: () => !!b.g.over,
        });
        ctx.stat(pid, 'mills');
        if (kind === 'move' && ++b.streak[side] === 3) ctx.unlock(pid, 'zwickmuehle');
      } else if (kind === 'move') b.streak[side] = 0;
    } else {
      evs.push({ e: 'remove', board: b.id, pid });
      ctx.stat(pid, 'taken');
    }
    for (const ev of evs) this.emit(b, ev);
    if (g.result) this.boardOver(b);
    this.arm(b);
    this.broadcast();
    if (this.boards.every((x) => x.g.over)) this.allOver();
    return true;
  }

  /** An event for the TV and both players of the board. */
  emit(b: Board, ev: MuehleEvent) {
    this.ctx.hostEvent(ev);
    for (const p of b.pids) this.ctx.playerEvent(p, ev);
  }

  boardOver(b: Board) {
    const { ctx } = this;
    const res = b.g.result!;
    const winner = res.winner === null ? null : b.pids[res.winner];
    this.emit(b, { e: 'over', board: b.id, winner, reason: res.reason });
    const [p0, p1] = b.pids;
    ctx.moderate({
      kind: 'over',
      what: winner
        ? `${this.pname(winner)} gewinnt die Partie gegen ${this.pname(winner === p0 ? p1 : p0)}.`
        : `Die Partie zwischen ${this.pname(p0)} und ${this.pname(p1)} endet unentschieden.`,
      facts: { grund: res.reason },
      weight: 0.8,
    });
    if (res.winner === null) return;
    const w = res.winner;
    if (b.g.onBoard(w) + b.g.hand[w] === 9) ctx.unlock(winner!, 'flawless');
    if (res.reason === 'blocked') ctx.unlock(winner!, 'blockade');
    if (b.g.onBoard(w) === 3 && b.g.hand[w] === 0) ctx.unlock(winner!, 'three_legs');
  }

  allOver() {
    if (this.phase === 'done') return;
    this.phase = 'done';
    this.broadcast();
    this.after(END_MS, () => this.ctx.finish(this.ranking()));
  }

  ranking() {
    const { ctx } = this;
    return this.boards.flatMap((b) => {
      const res = b.g.result;
      return b.pids.map((pid, i) => {
        const opp = ctx.profile(b.pids[1 - i])?.name || '?';
        if (!res || res.winner === null)
          return { id: pid, score: 1, label: ctx.t('muehle.label.draw', { name: opp }) };
        return res.winner === i
          ? { id: pid, score: 2, label: ctx.t('muehle.label.win', { name: opp }) }
          : { id: pid, score: 0, label: ctx.t('muehle.label.loss', { name: opp }) };
      });
    });
  }

  // ------------------------------------------------------------------ views

  boardView(b: Board): MuehleBoard {
    const g = b.g;
    return {
      id: b.id,
      pids: b.pids,
      cells: [...g.cells],
      hand: [...g.hand] as [number, number],
      turn: g.turn,
      removing: g.removing,
      flying: g.flying,
      last: { ...g.last },
      mill: g.mill,
      endsAt: b.endsAt,
      quiet: g.quiet,
      result: g.result,
    };
  }

  broadcast() {
    const views = new Map(this.boards.map((b) => [b, this.boardView(b)]));
    this.ctx.host({
      screen: 'play',
      key: 'play',
      boards: [...views.values()],
      bench: this.bench,
      done: this.phase === 'done',
    });
    this.ctx.allPlayers((pid) => {
      const b = this.boardOf.get(pid);
      if (!b) return { screen: 'bench', key: 'bench' };
      const me = b.pids.indexOf(pid) as Side;
      return {
        screen: 'play',
        key: 'play',
        board: views.get(b)!,
        me,
        act: this.phase === 'play' && b.g.turn === me ? b.g.act() : null,
      };
    });
  }

  // --------------------------------------------------------------- messages

  onPlayer(pid: string, msg: MuehleMsg) {
    if (this.phase !== 'play' || !msg || typeof msg !== 'object') return;
    const b = this.boardOf.get(pid);
    if (!b || b.g.over) return;
    this.play(b, pid, msg);
  }

  onJoin() {
    // the pairings are fixed – late joiners watch
    return false;
  }

  override dispose() {
    super.dispose();
    for (const b of this.boards) b.cancel?.();
  }
}

const muehle: GameDef<MuehleSettings, MuehleTypes> = {
  id: 'muehle',
  order: 130,
  demo: { flying: true, moveTime: 10 },
  moderator: { talk: 0.25, about: 'Mühle: Das klassische Brettspiel für zwei.' },
  /** BETA: only in :beta images (or with BETA_GAMES=1), marked with a badge */
  beta: true,
  icon: '⚪',
  minPlayers: 2,
  maxPlayers: MAX_BOARDS * 2,
  achievements: [
    { id: 'zwickmuehle', icon: '🔁' },
    { id: 'flawless', icon: '💎' },
    { id: 'blockade', icon: '🧱' },
    { id: 'three_legs', icon: '🦵' },
  ],
  stats: ['mills', 'taken'],

  async settingsSchema({ i18n }) {
    return [
      { key: 'flying', type: 'bool', default: true },
      { key: 'moveTime', type: 'number', min: 10, max: 120, step: 5, default: 30, unit: 's' },
      {
        key: 'pairs',
        type: 'info',
        icon: '👥',
        text: i18n.t('muehle.settings.pairsInfo', { n: MAX_BOARDS }),
      },
    ];
  },

  create(ctx, settings) {
    return new Muehle(ctx, settings);
  },
};
export default muehle;
