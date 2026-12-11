import {
  ADJ,
  MILLS_AT,
  POINTS,
  QUIET_LIMIT,
  type MuehleAct,
  type MuehleEnd,
  type Side,
} from '../../../shared/games/muehle.ts';

export type MoveResult = { ok: true; mill: number[] | null } | { ok: false; error: string };

const PIECES = 9;

/**
 * The rules of Mühle for one board: 9 pieces each, placing phase, then moving along the lines
 * (flying with three pieces left, if enabled). Closing a mill takes an opponent's piece – one that
 * is not in a mill, unless all of them are. Fewer than three pieces or no move left loses.
 * Draw after QUIET_LIMIT moves without a capture or when a position comes up the third time.
 */
export class MuehleEngine {
  cells: (Side | null)[] = Array(POINTS).fill(null);
  hand: [number, number] = [PIECES, PIECES];
  turn: Side = 0;
  removing = false;
  flying: boolean;
  quiet = 0;
  last: { from: number | null; to: number | null; removed: number | null } = {
    from: null,
    to: null,
    removed: null,
  };
  mill: number[] = [];
  result: { winner: Side | null; reason: MuehleEnd } | null = null;
  seen = new Map<string, number>();

  constructor({ flying = true }: { flying?: boolean } = {}) {
    this.flying = flying;
  }

  get over() {
    return !!this.result;
  }

  onBoard(s: Side) {
    return this.cells.filter((c) => c === s).length;
  }

  /** In the moving phase with three pieces (and flying allowed). */
  flies(s: Side) {
    return this.flying && this.hand[s] === 0 && this.onBoard(s) === 3;
  }

  /** The mill through `p` closed by side `s` (null if none). */
  millAt(p: number, s: Side): number[] | null {
    const m = MILLS_AT[p].filter((m) => m.every((q) => this.cells[q] === s));
    return m.length ? [...new Set(m.flat())] : null;
  }

  /** Pieces of the side that is not `s` which `s` may take. */
  removable(s: Side): number[] {
    const o: Side = s === 0 ? 1 : 0;
    const all = this.cells.map((c, i) => (c === o ? i : -1)).filter((i) => i >= 0);
    const free = all.filter((i) => !this.millAt(i, o));
    return free.length ? free : all;
  }

  /** from → targets for side `s` in the moving phase. */
  moves(s: Side): Record<string, number[]> {
    const out: Record<string, number[]> = {};
    const empty = this.cells.map((c, i) => (c === null ? i : -1)).filter((i) => i >= 0);
    const fly = this.flies(s);
    this.cells.forEach((c, i) => {
      if (c !== s) return;
      const to = fly ? empty : ADJ[i].filter((j) => this.cells[j] === null);
      if (to.length) out[i] = to;
    });
    return out;
  }

  /** What the player to move may do now. */
  act(): MuehleAct | null {
    if (this.result) return null;
    const s = this.turn;
    if (this.removing) return { kind: 'remove', from: this.removable(s) };
    if (this.hand[s] > 0)
      return {
        kind: 'place',
        to: this.cells.map((c, i) => (c === null ? i : -1)).filter((i) => i >= 0),
      };
    return { kind: 'move', fly: this.flies(s), moves: this.moves(s) };
  }

  place(s: Side, p: number): MoveResult {
    const err = this.check(s, 'place');
    if (err) return err;
    if (!this.free(p)) return { ok: false, error: 'occupied' };
    this.cells[p] = s;
    this.hand[s]--;
    this.last = { from: null, to: p, removed: null };
    return this.afterMove(s, p);
  }

  move(s: Side, from: number, to: number): MoveResult {
    const err = this.check(s, 'move');
    if (err) return err;
    if (!this.moves(s)[from]?.includes(to)) return { ok: false, error: 'illegal' };
    this.cells[from] = null;
    this.cells[to] = s;
    this.last = { from, to, removed: null };
    if (!this.hand[0] && !this.hand[1]) this.quiet++;
    return this.afterMove(s, to);
  }

  remove(s: Side, p: number): MoveResult {
    const err = this.check(s, 'remove');
    if (err) return err;
    if (!this.removable(s).includes(p)) return { ok: false, error: 'protected' };
    this.cells[p] = null;
    this.last = { ...this.last, removed: p };
    this.removing = false;
    this.quiet = 0;
    // a capture changes the position for good
    this.seen.clear();
    this.endTurn();
    return { ok: true, mill: null };
  }

  /** A random legal action of the player to move (time is up). */
  randomAction(
    rnd = Math.random,
  ):
    | { a: 'place'; p: number }
    | { a: 'move'; from: number; to: number }
    | { a: 'remove'; p: number }
    | null {
    const act = this.act();
    if (!act) return null;
    const pick = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];
    if (act.kind === 'place') return { a: 'place', p: pick(act.to) };
    if (act.kind === 'remove') return { a: 'remove', p: pick(act.from) };
    const from = pick(Object.keys(act.moves));
    return { a: 'move', from: Number(from), to: pick(act.moves[from]) };
  }

  // ------------------------------------------------------------------ internals

  private free(p: number) {
    return Number.isInteger(p) && p >= 0 && p < POINTS && this.cells[p] === null;
  }

  private check(s: Side, kind: MuehleAct['kind']): MoveResult | null {
    if (this.result) return { ok: false, error: 'over' };
    if (s !== this.turn) return { ok: false, error: 'not_your_turn' };
    const act = this.act()!;
    if (act.kind !== kind) return { ok: false, error: `must_${act.kind}` };
    return null;
  }

  private afterMove(s: Side, p: number): MoveResult {
    const mill = this.millAt(p, s);
    this.mill = mill || [];
    if (mill && this.removable(s).length) {
      this.removing = true;
      return { ok: true, mill };
    }
    this.endTurn();
    return { ok: true, mill };
  }

  private endTurn() {
    const s = this.turn;
    const o: Side = s === 0 ? 1 : 0;
    this.turn = o;
    if (this.onBoard(o) + this.hand[o] < 3) return this.end(s, 'pieces');
    if (this.hand[o] === 0 && !Object.keys(this.moves(o)).length) return this.end(s, 'blocked');
    if (this.quiet >= QUIET_LIMIT) return this.end(null, 'quiet');
    if (!this.hand[0] && !this.hand[1]) {
      const key = `${o}${this.cells.map((c) => (c === null ? '.' : c)).join('')}`;
      const n = (this.seen.get(key) || 0) + 1;
      this.seen.set(key, n);
      if (n >= 3) return this.end(null, 'repeat');
    }
  }

  private end(winner: Side | null, reason: MuehleEnd) {
    this.result = { winner, reason };
  }
}
