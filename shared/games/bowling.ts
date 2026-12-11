/**
 * Bowling – lane geometry, scoring (10-pin rules) and the contract of the game. The throw is
 * measured on the phone (shared/bowling-swing.ts), simulated on the server
 * (server/games/bowling/sim.ts) and replayed on the TV from the recorded frames.
 */
import type { Pose } from '../items.ts';
import type { AxisOrder, SwingThrow } from '../bowling-swing.ts';

// ------------------------------------------------------------------ lane (metres, real sizes)

/** half the lane width (41.5 in) */
export const LANE_HALF = 0.527;
/** width of one gutter */
export const GUTTER = 0.235;
/** foul line → head pin */
export const HEAD_PIN = 18.29;
/** end of the pin deck (pins beyond fall into the pit) */
export const PIT = 19.25;
export const BALL_R = 0.109;
export const PIN_R = 0.06;
export const PIN_SPACING = 0.3048;
/** distance between the pin rows */
export const ROW = 0.264;

/** Pin positions (pin 1 = head pin, then rows 2–3, 4–6, 7–10 from left to right). */
export const PINS: [number, number][] = [0, 1, 2, 3].flatMap((r) =>
  Array.from(
    { length: r + 1 },
    (_, k) => [(k - r / 2) * PIN_SPACING, HEAD_PIN + r * ROW] as [number, number],
  ),
);

/** Pin numbers (1–10) in PINS order: row by row, left to right as seen from the bowler. */
export const PIN_NUMBER = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/**
 * A split: the head pin is down, and the standing pins form two groups with a gap (no standing
 * pin between them in the same or neighbouring row).
 */
export function isSplit(standing: boolean[]): boolean {
  if (standing[0]) return false;
  const left = standing
    .map((s, i) => (s ? PINS[i][0] : null))
    .filter((x): x is number => x !== null)
    .sort((a, b) => a - b);
  if (left.length < 2) return false;
  for (let i = 1; i < left.length; i++) if (left[i] - left[i - 1] > PIN_SPACING * 1.01) return true;
  return false;
}

// ------------------------------------------------------------------ scoring

export interface FrameScore {
  /** marks of the rolls: 'X', '/', '-', '1'…'9' */
  marks: string[];
  /** running total after this frame (null: not decided yet) */
  total: number | null;
}

/** Number of rolls in a frame once it is complete (the last frame: 2 or 3). */
function frameDone(rolls: number[], last: boolean): boolean {
  if (!last) return rolls[0] === 10 || rolls.length >= 2;
  if (rolls.length < 2) return false;
  if (rolls[0] === 10 || rolls[0] + rolls[1] >= 10) return rolls.length >= 3;
  return true;
}

/** Splits a list of pin counts into frames (the last frame takes up to three rolls). */
export function splitFrames(rolls: number[], frames: number): number[][] {
  const out: number[][] = [];
  let i = 0;
  for (let f = 0; f < frames && i < rolls.length; f++) {
    const last = f === frames - 1;
    const fr: number[] = [];
    while (i < rolls.length && !frameDone(fr, last)) fr.push(rolls[i++]);
    out.push(fr);
  }
  return out;
}

/** Scores a game of `frames` frames (strike: 10 + next two rolls, spare: 10 + next roll). */
export function scoreCard(rolls: number[], frames: number): FrameScore[] {
  const fr = splitFrames(rolls, frames);
  const out: FrameScore[] = [];
  let total = 0;
  let idx = 0;
  for (let f = 0; f < frames; f++) {
    const r = fr[f] || [];
    const last = f === frames - 1;
    const marks: string[] = [];
    for (let k = 0; k < r.length; k++) {
      const v = r[k];
      // a spare: the second roll clears what the first one left (in the last frame also after a strike)
      const prevOpen =
        k > 0 &&
        marks[k - 1] !== 'X' &&
        marks[k - 1] !== '/' &&
        r[k - 1] + v === 10 &&
        (k === 1 || last);
      if (prevOpen) marks.push('/');
      else if (v === 10 && (k === 0 || last)) marks.push('X');
      else marks.push(v === 0 ? '-' : String(v));
    }
    let score: number | null = null;
    if (r.length && frameDone(r, last)) {
      if (last) score = r.reduce((a, b) => a + b, 0);
      else if (r[0] === 10)
        score = rolls.length > idx + 2 ? 10 + rolls[idx + 1] + rolls[idx + 2] : null;
      else if (r[0] + r[1] === 10) score = rolls.length > idx + 2 ? 10 + rolls[idx + 2] : null;
      else score = r[0] + r[1];
    }
    if (score !== null && (f === 0 || out[f - 1].total !== null)) {
      total += score;
      out.push({ marks, total });
    } else out.push({ marks, total: null });
    idx += r.length;
  }
  return out;
}

/** Current score (frames that are decided, plus the pins of open frames). */
export function scoreNow(rolls: number[], frames: number): number {
  const card = scoreCard(rolls, frames);
  let best = 0;
  for (const f of card) if (f.total !== null) best = f.total;
  return best;
}

/** The highest possible score of a game. */
export const maxScore = (frames: number) => frames * 30;

// ------------------------------------------------------------------ effects (TV animations)

/** The 10 celebrations / commiserations after a roll. */
export const EFFECTS = [
  'strike',
  'double',
  'turkey',
  'hambone',
  'spare',
  'splitSpare',
  'split',
  'gutter',
  'miss',
  'nine',
] as const;
export type BowlingEffect = (typeof EFFECTS)[number];

/** The pose of the bowler after a roll. */
export const REACTION: Record<BowlingEffect | 'count' | 'open', Pose> = {
  strike: 'happy',
  double: 'happy',
  turkey: 'laughing',
  hambone: 'proud',
  spare: 'proud',
  splitSpare: 'surprised',
  split: 'thinking',
  gutter: 'sad',
  miss: 'angry',
  nine: 'disappointed',
  count: 'idle',
  open: 'disappointed',
};

// ------------------------------------------------------------------ simulation playback

/**
 * The recorded roll: `fps` frames, each [ballX, ballY, ...10 × (pinX, pinY, tilt, dir)].
 * tilt: 0 = standing … 1 = lying, dir = direction it falls to (radians, 0 = down the lane).
 */
export interface RollSim {
  fps: number;
  frames: number[][];
  /** the ball rolled into a gutter at this frame (−1: never) */
  gutterAt: number;
  /** the ball reached the pins at this frame (−1: never) */
  hitAt: number;
}

export const SIM_BALL = 2;
export const SIM_PIN = 4;

// ------------------------------------------------------------------ swing → lane

export interface Launch {
  /** start x on the foul line (m, + = right) */
  x: number;
  /** m/s */
  speed: number;
  /** degrees, + = right */
  angle: number;
  /** sideways acceleration of the hook in m/s² (+ = curves right) */
  hook: number;
  /** lofted ball: lands a bit further down the lane */
  loft: boolean;
}

/** Start positions on the approach (◀ ▶ on the phone): metres from the middle, in steps. */
export const POS_MAX = 0.4;
export const POS_STEP = 0.05;
export const clampPos = (x: number) =>
  Math.round(Math.round(Math.max(-POS_MAX, Math.min(POS_MAX, x)) / POS_STEP) * POS_STEP * 100) /
  100;

const dead = (v: number, d: number) => Math.sign(v) * Math.max(0, Math.abs(v) - d);

/**
 * Maps the measured swing to the lane (forgiving: nobody can aim to 0.5° with a phone).
 * `pos` is the chosen start position on the approach.
 */
export function launchOf(t: SwingThrow, pos = 0): Launch {
  const speed = Math.max(2.2, Math.min(10.5, 2.2 + t.speed * 0.95));
  // a little drift is normal, a skewed swing plane counts
  const angle = Math.max(-2.5, Math.min(2.5, dead(t.angle, 4) * 0.07));
  const x = Math.max(
    -LANE_HALF + BALL_R,
    Math.min(LANE_HALF - BALL_R, pos + Math.max(-0.25, Math.min(0.25, t.offset * 0.3))),
  );
  // the twist of the wrist: hooks on the dry back end of the lane
  const hook = Math.max(-1.5, Math.min(1.5, dead(t.spin, 2.5) * 0.24));
  return { x, speed, angle, hook, loft: t.loft };
}

/** Where a ball with this direction would reach the head pin (without hook) – the aiming line on the TV. */
export function aimAtPins(angle: number, offset: number, pos = 0): { x0: number; x1: number } {
  const l = launchOf(
    { speed: 5, angle, offset, spin: 0, timing: 0, backswing: 80, loft: false },
    pos,
  );
  return { x0: l.x, x1: l.x + Math.tan((l.angle * Math.PI) / 180) * HEAD_PIN };
}

/** Visual spin of the ball (rad/s about the direction of travel; 0 = it only rolls forward). */
export const spinOf = (wristSpin: number) =>
  Math.sign(wristSpin) * Math.min(9, dead(Math.abs(wristSpin), 2.5) * 0.9);

// ------------------------------------------------------------------ contract

export interface BowlingSettings {
  frames: number;
  /** seconds per throw (then the ball is thrown for you, weakly) */
  throwTime: number;
  /** training mode: a target per throw, the phones record the raw sensor data, players label their throws */
  training: boolean;
}

// ------------------------------------------------------------------ training mode

/** What the player should try in training mode (one after the other). */
export const TRAINING_TARGETS = ['straight', 'left', 'right', 'hookLeft', 'hookRight'] as const;
export type TrainingTarget = (typeof TRAINING_TARGETS)[number];

/** How the player felt the throw went (after the throw, on the phone). */
export interface TrainingLabel {
  dir?: 'left' | 'straight' | 'right';
  timing?: 'early' | 'good' | 'late';
}

/**
 * The raw data of one throw (training mode), sent by the phone with the throw. Times in ms from
 * the touch, acceleration in m/s² incl. gravity.
 * - v1: samples [t, gx, gy, gz, ax, ay, az] – rotation already assigned to the phone axes in the
 *   spec order (gx = beta, gy = gamma, gz = alpha; wrong on Chrome for Android)
 * - v2: samples [t, alpha, beta, gamma, ax, ay, az] – rotation (rad/s) as the browser reported it;
 *   `order` is the axis order the phone used, `tilt` its check (see detectAxisOrder)
 */
export interface TrainingRecording {
  v: 1 | 2;
  order?: AxisOrder;
  tilt?: Partial<Record<AxisOrder, number | null>>;
  /** median ms between sensor samples */
  interval: number;
  samples: number[][];
  events: { t: number; e: string }[];
  /** tops of the backswing (X1) and the hand at the release (X2), m relative to X0 (x forward, y left, z up) */
  x1s: { t: number; p: number[] }[];
  x2: number[] | null;
  /** the phone's browser */
  ua?: string;
}

/** Limits for recordings from phones. */
export const RECORDING_MAX_SAMPLES = 3000;

export interface BowlingCard {
  pid: string;
  rolls: number[];
  frames: FrameScore[];
  total: number;
}

/** What the TV and the phone show about a throw. */
export interface ThrowInfo {
  /** km/h on the lane */
  kmh: number;
  timing: SwingThrow['timing'];
  spin: number;
  /** thrown by the server (time ran out / bot / no sensors) */
  auto: boolean;
  /** played with the touch fallback */
  swipe: boolean;
}

export interface RollResult {
  /** counts up with every roll (the TV starts the animation when it changes) */
  id: number;
  pid: string;
  frame: number;
  roll: number;
  /** pins standing before the roll */
  before: boolean[];
  /** pins standing after it */
  after: boolean[];
  knocked: number;
  effect: BowlingEffect | null;
  pose: Pose;
  sim: RollSim;
  info: ThrowInfo;
  /** lofted ball (late release): it bounces at the start */
  loft: boolean;
}

export interface BowlingTurn {
  pid: string;
  /** 0-based frame */
  frame: number;
  /** 0-based roll in the frame */
  roll: number;
  standing: boolean[];
  endsAt: number;
  /** the player holds the ball (touch down on the phone) */
  holding: boolean;
  /** start position on the approach (m, + = right; ◀ ▶ on the phone) */
  pos: number;
  /** the phone is held still: the throw can start (X0) */
  steady: boolean;
  /** training mode: what to try with this throw */
  target: TrainingTarget | null;
}

export type BowlingHostView =
  | { screen: 'intro'; key: string; endsAt: number; frames: number; order: string[] }
  | {
      screen: 'lane';
      key: string;
      /** aim: somebody is up, roll: a roll plays on the TV, done: the game is over */
      phase: 'aim' | 'roll' | 'done';
      frames: number;
      order: string[];
      cards: BowlingCard[];
      /** whose turn it is (null while a roll plays or at the end) */
      turn: BowlingTurn | null;
      /** the last roll (played once when its id is new) */
      last: RollResult | null;
      done: boolean;
    };

export type BowlingPlayerView =
  | { screen: 'intro'; key: string }
  | {
      screen: 'wait';
      key: string;
      turn: string | null;
      card: BowlingCard;
      frames: number;
      done: boolean;
    }
  | {
      screen: 'aim';
      key: string;
      frame: number;
      roll: number;
      frames: number;
      standing: boolean[];
      endsAt: number;
      card: BowlingCard;
      pos: number;
      target: TrainingTarget | null;
    }
  | {
      screen: 'rolled';
      key: string;
      result: Omit<RollResult, 'sim'>;
      card: BowlingCard;
      frames: number;
      training: {
        target: TrainingTarget | null;
        label: TrainingLabel;
        angle: number;
        method: string;
        planeAngle: number | null;
      } | null;
    };

export type BowlingMsg =
  | { a: 'hold' }
  /** live while swinging: arm angle (degrees) and the current direction (dir = angle, off = offset, as in SwingThrow) */
  | { a: 'arm'; ang: number; dir?: number | null; off?: number | null }
  /** the start position (◀ ▶) */
  | { a: 'pos'; x: number }
  | { a: 'cancel' }
  | { a: 'release' }
  /** the phone is held still now (X0) – or not any more */
  | { a: 'steady'; on: boolean }
  /** rec: the raw sensor data (training mode) */
  | { a: 'throw'; swing: SwingThrow; swipe?: boolean; rec?: TrainingRecording }
  /** training mode: how the throw felt (roll = RollResult.id) */
  | { a: 'label'; roll: number; label: TrainingLabel };

export type BowlingHostEvent =
  | { e: 'hold' | 'cancel' | 'release'; pid: string }
  | { e: 'steady'; pid: string; on: boolean }
  | { e: 'arm'; pid: string; ang: number; dir: number | null; off: number };

export type BowlingTypes = {
  host: BowlingHostView;
  player: BowlingPlayerView;
  hostEvent: BowlingHostEvent;
  playerMsg: BowlingMsg;
};
