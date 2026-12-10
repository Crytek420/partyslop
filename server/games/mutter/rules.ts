/** Deine Mutter Battle: the pure rules (schedule, bracket, scoring) – no I/O, tested on their own. */
import type { Roast, StageInfo } from '../../../shared/games/mutter.ts';

/** Hype per round won in a row: the 2nd in a row gives HYPE, the 3rd 2×HYPE … */
export const HYPE = 2;

/**
 * Round-robin with the circle method: every player meets every other once. Returns matchdays (each
 * player at most once per matchday; with an odd number one sits out).
 */
export function roundRobin<T>(players: T[]): [T, T][][] {
  const list: (T | null)[] = [...players];
  if (list.length % 2) list.push(null);
  const n = list.length;
  const days: [T, T][][] = [];
  for (let d = 0; d < n - 1; d++) {
    const day: [T, T][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a !== null && b !== null) day.push(d % 2 ? [b, a] : [a, b]);
    }
    days.push(day);
    // keep the first, rotate the rest
    list.splice(1, 0, list.pop()!);
  }
  return days;
}

/** The bracket size for n players: the largest power of two ≤ n (2, 4, 8). */
export function bracketSize(n: number): number {
  let s = 1;
  while (s * 2 <= n) s *= 2;
  return Math.max(2, s);
}

/** The stages of a bracket of `size` players, first to last. */
export function bracketStages(size: number): StageInfo['kind'][] {
  const all: StageInfo['kind'][] = ['quarter', 'semi', 'final'];
  return all.slice(all.length - Math.log2(size));
}

/** First-stage pairings of seeded players (seed 1 vs the last, 2 vs the second to last …), bracket order. */
export function seedPairs<T>(seeded: T[]): [T, T][] {
  const n = seeded.length;
  const order = n === 8 ? [0, 3, 2, 1] : n === 4 ? [0, 1] : [0];
  return order.map((i) => [seeded[i], seeded[n - 1 - i]]);
}

/** Best of X in a tournament stage: +2 per later stage with `escalate` (3 → 5 → 7). */
export function stageBestOf(base: number, stageIndex: number, escalate: boolean): number {
  return base + (escalate ? 2 * stageIndex : 0);
}

/**
 * How hard a joke landed: net 🔥 compared with the most it could get (3 per voter). More 🍅 than
 * 🔥 → flop.
 */
export function roastLevel(fire: number, boo: number, voters: number): Roast {
  if (boo > fire) return -1;
  const net = fire - boo;
  if (net <= 0 || voters <= 0) return 0;
  const r = net / (3 * voters);
  return r >= 2 / 3 ? 3 : r >= 1 / 3 ? 2 : 1;
}

/** The winner of a round (exchange): the joke with more net 🔥 (null: tie). */
export function roundWinner(
  a: { pid: string; net: number },
  b: { pid: string; net: number },
): string | null {
  return a.net === b.net ? null : a.net > b.net ? a.pid : b.pid;
}

/** Hype for a round won with this streak (1 = the first win: nothing yet). */
export const hypeFor = (streak: number): number => (streak >= 2 ? (streak - 1) * HYPE : 0);

/** Rounds needed to win a best-of match. */
export const roundsToWin = (bestOf: number): number => Math.floor(bestOf / 2) + 1;

/** An AI judge's rating 1–10 as the reactions of three voters (up to 9 🔥, up to 3 🍅). */
export function judgeVotes(rating: number): { fire: number; boo: number; voters: number } {
  const r = Math.min(10, Math.max(1, Math.round(rating)));
  return { fire: Math.max(0, Math.round(((r - 3) * 9) / 7)), boo: r <= 3 ? 4 - r : 0, voters: 3 };
}

/** Reads the judge's answer: the first number 1–10 in it (null: none). */
export function parseRating(text: string | null | undefined): number | null {
  const m = /\b(10|[1-9])\b/.exec(String(text ?? ''));
  return m ? Number(m[1]) : null;
}

/** How long the TV pops in a joke without a voice: about the pace of the moderator's speech. */
export const readMsOf = (text: string): number => Math.max(1600, Math.round(text.length * 65));
