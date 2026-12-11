/**
 * Mühle (Nine Men's Morris) – the board geometry (used by server, TV, phones and bots) and the
 * contract of the game. Up to four boards are played in parallel, two players each.
 */

/** 0 = white (moves first), 1 = black. */
export type Side = 0 | 1;

/**
 * The 24 points: three rings (0 = outer, 2 = inner) with 8 points each, clockwise from the top
 * left corner. Point index = ring * 8 + position.
 *
 *   0 ------- 1 ------- 2
 *   |  8 ---- 9 ---- 10 |
 *   |  | 16- 17 -18  |  |
 *   7-15-23      19-11- 3
 *   |  | 22- 21 -20  |  |
 *   | 14 ---- 13 --- 12 |
 *   6 ------- 5 ------- 4
 */
export const POINTS = 24;

/** Grid coordinates (0…6) of every point, for drawing. */
export const XY: [number, number][] = Array.from({ length: POINTS }, (_, i) => {
  const r = Math.floor(i / 8);
  const p = i % 8;
  const lo = r;
  const hi = 6 - r;
  const xs = [lo, 3, hi, hi, hi, 3, lo, lo];
  const ys = [lo, lo, lo, 3, hi, hi, hi, 3];
  return [xs[p], ys[p]];
});

/** Neighbours of every point. */
export const ADJ: number[][] = Array.from({ length: POINTS }, (_, i) => {
  const r = Math.floor(i / 8);
  const p = i % 8;
  const out = [r * 8 + ((p + 1) % 8), r * 8 + ((p + 7) % 8)];
  // the midpoints connect the rings
  if (p % 2 === 1) {
    if (r > 0) out.push(i - 8);
    if (r < 2) out.push(i + 8);
  }
  return out;
});

/** All 16 mills (three points in a row). */
export const MILLS: number[][] = [
  ...[0, 1, 2].flatMap((r) =>
    [0, 2, 4, 6].map((p) => [r * 8 + p, r * 8 + p + 1, r * 8 + ((p + 2) % 8)]),
  ),
  ...[1, 3, 5, 7].map((p) => [p, p + 8, p + 16]),
];

/** The mills a point belongs to (always two). */
export const MILLS_AT: number[][][] = Array.from({ length: POINTS }, (_, i) =>
  MILLS.filter((m) => m.includes(i)),
);

/** Lines of the board as pairs of points (for drawing). */
export const LINES: [number, number][] = ADJ.flatMap((ns, i) =>
  ns.filter((j) => j > i).map((j) => [i, j] as [number, number]),
);

// ------------------------------------------------------------------ contract

export interface MuehleSettings {
  /** with three pieces left, a player may jump to any free point */
  flying: boolean;
  /** seconds per move (then a random move is made) */
  moveTime: number;
}

export type MuehleEnd = 'pieces' | 'blocked' | 'quiet' | 'repeat';

/** One board as everybody sees it. */
export interface MuehleBoard {
  id: number;
  /** [white, black] */
  pids: [string, string];
  cells: (Side | null)[];
  /** pieces still to place */
  hand: [number, number];
  turn: Side;
  /** the player to move has closed a mill and takes a piece */
  removing: boolean;
  /** flying with three pieces is allowed */
  flying: boolean;
  last: { from: number | null; to: number | null; removed: number | null };
  /** the points of the mill that was just closed */
  mill: number[];
  endsAt: number;
  /** moves without a capture since both players placed all pieces (draw at QUIET_LIMIT) */
  quiet: number;
  result: { winner: Side | null; reason: MuehleEnd } | null;
}

/** Draw after this many moves without a capture in the moving phase. */
export const QUIET_LIMIT = 50;

/** What the player to move may do (legal targets only). */
export type MuehleAct =
  | { kind: 'place'; to: number[] }
  | { kind: 'move'; fly: boolean; moves: Record<string, number[]> }
  | { kind: 'remove'; from: number[] };

export type MuehleEvent =
  | { e: 'place' | 'move'; board: number; pid: string }
  | { e: 'mill'; board: number; pid: string }
  | { e: 'remove'; board: number; pid: string }
  | { e: 'over'; board: number; winner: string | null; reason: MuehleEnd };

export type MuehleHostView =
  | {
      screen: 'intro';
      key: string;
      endsAt: number;
      pairs: [string, string][];
      bench: string[];
      flying: boolean;
    }
  | { screen: 'play'; key: string; boards: MuehleBoard[]; bench: string[]; done: boolean };

export type MuehlePlayerView =
  | { screen: 'intro'; key: string; side: Side; opponent: string; flying: boolean }
  | { screen: 'play'; key: string; board: MuehleBoard; me: Side; act: MuehleAct | null }
  | { screen: 'bench'; key: string };

export type MuehleMsg =
  | { a: 'place'; p: number }
  | { a: 'move'; from: number; to: number }
  | { a: 'remove'; p: number };

export type MuehleTypes = {
  host: MuehleHostView;
  player: MuehlePlayerView;
  hostEvent: MuehleEvent;
  playerEvent: MuehleEvent | { e: 'error'; error: string };
  playerMsg: MuehleMsg;
};
