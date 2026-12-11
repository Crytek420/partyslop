/**
 * Karaoke scoring, close to SingStar / UltraStar: only pitch and timing count (no lyrics).
 *
 * The phone sends ~40 pitch frames per second ([song ms, MIDI × 10]). A frame "hits" a note when
 * it falls inside the note and its pitch is within the tolerance – octave independent. Each note
 * scores the share of its frames that hit, weighted by its length (golden notes double, freestyle
 * not at all, rap only needs a voice). 9 000 points for the notes, 1 000 for well sung lines.
 */
import { pitchDistance } from '../../../shared/pitch.ts';
import type {
  KaraokeDifficulty,
  KLine,
  LineRating,
  PitchFrames,
} from '../../../shared/games/karaoke.ts';

export const TOLERANCE: Record<KaraokeDifficulty, number> = { easy: 1.6, medium: 1.0, hard: 0.6 };
export const MAX_SCORE = 10_000;
const NOTE_POINTS = 9_000;
const LINE_POINTS = 1_000;
/** expected time between two frames */
export const FRAME_MS = 25;
/**
 * Latencies tried by the auto calibration (TV speaker incl. Bluetooth + phone mic). Kept to what
 * is realistic: a wider range would let a wrong melody "fit" by shifting it onto other notes.
 */
const OFFSETS: number[] = [];
for (let o = -60; o <= 400; o += 20) OFFSETS.push(o);

export interface TrackScore {
  /** 0…10 000 */
  total: number;
  /** share hit per line (null: nothing to score in that line) */
  lines: (number | null)[];
}

/** First index in the flat frame array whose time is ≥ t (frames sorted by time). */
function lowerBound(f: PitchFrames, t: number): number {
  let lo = 0;
  let hi = f.length / 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (f[mid * 2] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Share of a note's frames that hit it (0…1); frames are shifted back by `offset` ms. */
function noteHit(note: KLine['n'][number], f: PitchFrames, tol: number, offset: number): number {
  const from = note.t + offset;
  const to = note.t + note.d + offset;
  let count = 0;
  let hits = 0;
  for (let i = lowerBound(f, from); i * 2 < f.length && f[i * 2] < to; i++) {
    count++;
    const m = f[i * 2 + 1];
    if (!m) continue;
    if (note.k === 'r' || note.k === 'R' || pitchDistance(m / 10, note.p) <= tol) hits++;
  }
  // missing frames (e.g. a lagging phone) count as misses
  const expected = (note.d / FRAME_MS) * 0.6;
  return hits / Math.max(count, expected, 1);
}

const weight = (k: string, d: number) => (k === 'f' ? 0 : k === 'g' || k === 'R' ? 2 * d : d);

/** Scores a singer's frames against their lines; `until`: only lines that ended before (live). */
export function scoreTrack(
  lines: KLine[],
  f: PitchFrames,
  tol: number,
  offset = 0,
  until = Infinity,
): TrackScore {
  let total = 0;
  let sum = 0;
  const perLine: (number | null)[] = [];
  let bonus = 0;
  let bonusLines = 0;
  for (const l of lines) {
    let lw = 0;
    let lsum = 0;
    for (const n of l.n) {
      const w = weight(n.k, n.d);
      if (!w) continue;
      total += w;
      lw += w;
      if (l.e <= until) lsum += w * noteHit(n, f, tol, offset);
    }
    if (lw) bonusLines++;
    if (l.e > until || !lw) {
      perLine.push(null);
      continue;
    }
    sum += lsum;
    const frac = lsum / lw;
    perLine.push(frac);
    bonus += Math.min(1, frac / 0.8);
  }
  if (!total) return { total: 0, lines: perLine };
  const score = (NOTE_POINTS * sum) / total + (bonusLines ? (LINE_POINTS * bonus) / bonusLines : 0);
  return { total: Math.min(MAX_SCORE, Math.round(score)), lines: perLine };
}

/**
 * Auto calibration: the delay (TV speaker, Bluetooth, phone mic) at which the singer's frames
 * match the notes best. Small offsets win ties, so silence gives 0.
 */
export function bestOffset(lines: KLine[], f: PitchFrames, tol: number, until = Infinity): number {
  let best = 0;
  let bestScore = -1;
  const sorted = [...OFFSETS].sort((a, b) => Math.abs(a) - Math.abs(b));
  for (const o of sorted) {
    const s = scoreTrack(lines, f, tol, o, until - 0).total;
    if (s > bestScore + 50) {
      best = o;
      bestScore = s;
    }
  }
  return best;
}

export function rateLine(frac: number): LineRating {
  if (frac >= 0.85) return 'perfect';
  if (frac >= 0.65) return 'great';
  if (frac >= 0.4) return 'good';
  return 'meh';
}

/**
 * Duet pairs for each round (circle method): partners change every round; with an odd number of
 * players one sits out per round (the jury chair) and over the rounds everyone sits out once.
 */
export function duetRounds(
  pids: string[],
  rounds: number,
): { pairs: [string, string][]; sitOut: string | null }[] {
  const list: (string | null)[] = [...pids];
  if (list.length % 2) list.push(null);
  const m = list.length;
  const out: { pairs: [string, string][]; sitOut: string | null }[] = [];
  for (let r = 0; r < rounds; r++) {
    const rot = m > 2 ? r % (m - 1) : 0;
    const rest = list.slice(1);
    const turned = [list[0], ...rest.slice(rest.length - rot), ...rest.slice(0, rest.length - rot)];
    const pairs: [string, string][] = [];
    let sitOut: string | null = null;
    for (let i = 0; i < m / 2; i++) {
      const a = turned[i];
      const b = turned[m - 1 - i];
      if (a && b) pairs.push([a, b]);
      else sitOut = a || b;
    }
    out.push({ pairs, sitOut });
  }
  return out;
}

/** Validates pitch frames from a phone: [ms, MIDI × 10] pairs, sorted, within the song. */
export function cleanFrames(raw: unknown, last: number, maxT: number): PitchFrames {
  if (!Array.isArray(raw) || raw.length > 400) return [];
  const out: PitchFrames = [];
  let prev = last;
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const t = Math.round(Number(raw[i]));
    const m = Math.round(Number(raw[i + 1]));
    if (!Number.isFinite(t) || !Number.isFinite(m) || t <= prev || t > maxT) continue;
    out.push(t, m >= 240 && m <= 1080 ? m : 0);
    prev = t;
  }
  return out;
}
