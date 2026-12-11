/**
 * Krabbenvolley (game id `volley`): beach volleyball with crabs, seen from the side. Two teams, one
 * on each side of the net (red left, blue right), every player steers one crab: walk and jump. The
 * ball bounces off the round shells; it must not touch the sand on your own side. Uneven teams
 * are fine (2 against 1, 3 against 2 …).
 *
 * This file is the court, the ball physics and the contract – shared by the server, the TV, the
 * phones and the bots.
 *
 * Coordinates are in court pixels: the TV renders exactly W × H pixels and scales them up. x grows
 * to the right, y downwards; a crab's (x, y) is the middle of its feet, and its shell is the half
 * circle of radius CRAB_R around that point.
 */

// ------------------------------------------------------------------ the court

export const W = 480;
export const H = 270;
/** the sand line the crabs walk on */
export const GROUND = 232;
export const NET_X = W / 2;
/** half the thickness of the net post */
export const NET_HALF = 2;
/** the upper edge of the net */
export const NET_TOP = 150;

export const CRAB_R = 17;
export const BALL_R = 8;

// ------------------------------------------------------------------ physics (pixels, seconds)

export const CRAB_SPEED = 200;
/** how fast a crab reaches its speed (and stops) */
export const CRAB_ACCEL = 2600;
export const CRAB_GRAV = 1500;
export const JUMP_V = 540;
/** letting go of the jump button while rising: the rest of the rise is cut to this share */
export const JUMP_CUT = 0.45;
/** a jump pressed this long before landing still happens on landing */
export const JUMP_BUFFER_MS = 120;

export const BALL_GRAV = 470;
export const BALL_MAX = 640;
/** the ball never flies up faster than this (it would leave the screen for too long) */
export const BALL_UP_MAX = 480;
/** the ball leaves a shell at least this fast */
export const BOUNCE_MIN = 300;
/** … or with this share of the speed it came in with */
export const BOUNCE_KEEP = 0.88;
/** share of the crab's own speed that goes into the ball: sideways (running into it) and up (jumping) */
export const CARRY_X = 0.8;
export const CARRY_Y = 0.45;
/** share of the speed along the shell that is kept */
export const SLIDE_KEEP = 0.7;
export const WALL_KEEP = 0.85;
export const NET_KEEP = 0.5;
/** the same crab touching again this soon is still the same touch */
export const TOUCH_SAME_MS = 380;
/** the most touches of one team before the ball has to go over (with the rule on) */
export const TOUCH_MAX = 3;

/** the serve: the ball hangs this high over the server … */
export const SERVE_H = 112;
/** … this long, then falls (or the server hits it earlier) */
export const SERVE_HOLD_MS = 1400;

// ------------------------------------------------------------------ timing

/** one simulation step (30 per second); each one is cut into SUBSTEPS */
export const TICK_MS = 33;
export const SUBSTEPS = 4;
/** the phones (and the bots) get every n-th tick */
export const PHONE_EVERY = 3;
export const COUNTDOWN_MS = 3000;
/** after a point: the ball rolls out, then the next serve */
export const POINT_MS = 2300;
/** the game is decided: this long on the TV before the podium */
export const OVER_MS = 5500;

/** game speed presets: everything runs this much faster */
export const PACES = ['easy', 'normal', 'turbo'] as const;
export type Pace = (typeof PACES)[number];
export const PACE: Record<Pace, number> = { easy: 0.82, normal: 1, turbo: 1.2 };

// ------------------------------------------------------------------ the ball

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The side of the court a point is on: 0 = left, 1 = right. */
export const sideOf = (x: number): 0 | 1 => (x < NET_X ? 0 : 1);

/** Where a crab of a side may stand (its shell must not reach into the net or out of the court). */
export function sideRange(side: number): [number, number] {
  return side === 0
    ? [CRAB_R * 0.6, NET_X - NET_HALF - CRAB_R]
    : [NET_X + NET_HALF + CRAB_R, W - CRAB_R * 0.6];
}

/**
 * Moves the ball by dt: gravity, the side walls and the net (not the crabs, not the sand). Used by
 * the server and by the bots to see where a ball will come down. Returns what it bounced off.
 */
export function moveBall(b: Ball, dt: number): 'wall' | 'net' | null {
  const px = b.x;
  b.vy += BALL_GRAV * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  let hit: 'wall' | 'net' | null = null;
  if (b.x < BALL_R) {
    b.x = BALL_R;
    if (b.vx < 0) {
      b.vx = -b.vx * WALL_KEEP;
      hit = 'wall';
    }
  } else if (b.x > W - BALL_R) {
    b.x = W - BALL_R;
    if (b.vx > 0) {
      b.vx = -b.vx * WALL_KEEP;
      hit = 'wall';
    }
  }
  // the net: a thin post from NET_TOP down to the sand – the closest point on it pushes the ball out
  const cx = clamp(b.x, NET_X - NET_HALF, NET_X + NET_HALF);
  const cy = clamp(b.y, NET_TOP, GROUND);
  const dx = b.x - cx;
  const dy = b.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 < BALL_R * BALL_R) {
    let nx: number, ny: number;
    const d = Math.sqrt(d2);
    if (d < 1e-6) {
      // the middle went into the post: back to the side it came from
      nx = px < NET_X ? -1 : 1;
      ny = 0;
    } else {
      nx = dx / d;
      ny = dy / d;
    }
    b.x = cx + nx * BALL_R;
    b.y = cy + ny * BALL_R;
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      b.vx -= (1 + NET_KEEP) * vn * nx;
      b.vy -= (1 + NET_KEEP) * vn * ny;
      hit = 'net';
    }
  }
  return hit;
}

/**
 * Where the ball comes down to `level` (its middle reaches that height while falling), following
 * moveBall for at most `maxT` seconds. null: not in that time.
 */
export function predictBall(
  b: Ball,
  level: number,
  maxT = 3,
  dt = 1 / 60,
): { x: number; t: number } | null {
  const s = { ...b };
  for (let t = 0; t < maxT; t += dt) {
    moveBall(s, dt);
    if (s.vy > 0 && s.y >= level) return { x: s.x, t: t + dt };
  }
  return null;
}

/**
 * A ball against a crab shell (the circle of CRAB_R around its feet). Pushes the ball out and, if
 * it was coming in, sends it off: at least BOUNCE_MIN fast along the shell's normal, plus some of
 * the crab's own speed. Returns how fast the ball leaves (0: no contact).
 */
export function hitShell(
  b: Ball,
  cx: number,
  cy: number,
  cvx: number,
  cvy: number,
  grounded: boolean,
): number {
  const dx = b.x - cx;
  const dy = b.y - cy;
  const min = CRAB_R + BALL_R;
  const d2 = dx * dx + dy * dy;
  if (d2 >= min * min) return 0;
  const d = Math.sqrt(d2) || 1e-6;
  let nx = dx / d;
  let ny = dy / d;
  // a ball under a standing crab's middle would be in the sand: treat it as a hit from the side
  if (grounded && ny > -0.2) {
    nx = dx >= 0 ? 0.98 : -0.98;
    ny = -0.2;
  }
  b.x = cx + nx * min;
  b.y = cy + ny * min;
  const rx = b.vx - cvx;
  const ry = b.vy - cvy;
  const vn = rx * nx + ry * ny;
  if (vn > 40) return 0; // already leaving
  const out = Math.max(-vn * BOUNCE_KEEP, BOUNCE_MIN);
  const tx = rx - vn * nx;
  const ty = ry - vn * ny;
  b.vx = nx * out + tx * SLIDE_KEEP + cvx * CARRY_X;
  b.vy = ny * out + ty * SLIDE_KEEP + cvy * CARRY_Y;
  // a bump from a crab on the sand always goes up
  if (grounded && ny < 0.3) b.vy = Math.min(b.vy, -BOUNCE_MIN * 0.75);
  if (b.vy < -BALL_UP_MAX) b.vy = -BALL_UP_MAX;
  const sp = Math.hypot(b.vx, b.vy);
  if (sp > BALL_MAX) {
    b.vx *= BALL_MAX / sp;
    b.vy *= BALL_MAX / sp;
  }
  return Math.min(sp, BALL_MAX);
}

/**
 * After a shell pushed the ball: keeps it inside the walls and on the crab's side of the net (a
 * crab at the wall or at the net must not push it into them – or under the net to the others).
 */
export function keepInCourt(b: Ball, side: number) {
  if (b.x < BALL_R) {
    b.x = BALL_R;
    b.vx = Math.abs(b.vx) * WALL_KEEP;
  } else if (b.x > W - BALL_R) {
    b.x = W - BALL_R;
    b.vx = -Math.abs(b.vx) * WALL_KEEP;
  }
  const edge = NET_HALF + BALL_R;
  if (b.y > NET_TOP && Math.abs(b.x - NET_X) < edge) {
    const dir = side === 0 ? -1 : 1;
    b.x = NET_X + dir * edge;
    if (b.vx * dir < 0) b.vx = -b.vx * NET_KEEP;
  }
}

/** Lets a ball that already scored bounce out and roll on the sand (no crabs, no scoring). */
export function settleBall(b: Ball, dt: number) {
  moveBall(b, dt);
  if (b.y + BALL_R >= GROUND) {
    b.y = GROUND - BALL_R;
    if (b.vy > 0) b.vy = b.vy > 60 ? -b.vy * 0.35 : 0;
    b.vx *= Math.pow(0.12, dt);
  }
}

// ------------------------------------------------------------------ the wire

/** [x×10, y×10, vx×10, vy×10, flags] per crab, in `order` */
export type CrabRow = [number, number, number, number, number];
export const C_GROUND = 1;
/** the CPU plays this crab (its player is gone) */
export const C_CPU = 2;
/** serves now */
export const C_SERVE = 4;
/** touched the ball during the last few ticks */
export const C_HIT = 8;

/** [x×10, y×10, vx×10, vy×10, flags] */
export type BallRow = [number, number, number, number, number];
/** hangs in the air, waiting for the serve */
export const B_HELD = 1;
/** already scored: rolls out */
export const B_DEAD = 2;

export interface VolleyTick {
  c: CrabRow[];
  b: BallRow;
  /** touches of the team that has the ball (0 after it went over) */
  n: number;
  /** that team's side, -1: nobody */
  s: number;
}

export interface VolleySettings {
  /** points to win a set */
  points: number;
  /** at most three touches per side */
  touches: boolean;
  pace: Pace;
}

export type Phase = 'countdown' | 'serve' | 'rally' | 'point' | 'over';
export type PointReason = 'sand' | 'touches';

export interface SideInfo {
  /** 0 = left, 1 = right */
  side: number;
  /** the lobby team (name, colour) */
  team: number;
  name: string;
  color: string;
  members: string[];
  score: number;
}

export interface LastPoint {
  /** the side that won the point */
  side: number;
  reason: PointReason;
  /** who earned it (the last touch of the winning team), if anybody */
  by: string | null;
  ace: boolean;
}

export type VolleyHostView =
  | {
      screen: 'intro';
      key: string;
      endsAt: number;
      points: number;
      touches: boolean;
      pace: Pace;
      sides: SideInfo[];
    }
  | {
      screen: 'play';
      key: string;
      /** the crabs: the order of the tick rows */
      order: string[];
      /** the side of every crab, in `order` */
      sideOf: number[];
      sides: SideInfo[];
      points: number;
      touches: boolean;
      phase: Phase;
      /** the countdown ends / the point pause ends */
      phaseEndsAt: number;
      /** who serves (pid) */
      server: string | null;
      serveSide: number;
      last: LastPoint | null;
      /** a side has a set ball (one point from winning), -1: no */
      setPoint: number;
      winner: number | null;
    };

export type VolleyPlayerView =
  | { screen: 'intro'; key: string; side: number; color: string; teamName: string }
  | {
      screen: 'play';
      key: string;
      me: string;
      order: string[];
      sideOf: number[];
      side: number;
      color: string;
      teamName: string;
      /** [own score, other score] */
      score: [number, number];
      otherColor: string;
      points: number;
      phase: Phase;
      phaseEndsAt: number;
      serving: boolean;
      last: LastPoint | null;
      winner: number | null;
    };

/** what the phone sends: the stick (x, −1 … 1) and whether the jump button is held */
export type VolleyMsg = { a: 'in'; x: number; j: number };

export type VolleyHostEvent =
  | ({ e: 'tick' } & VolleyTick)
  | { e: 'touch'; i: number; x: number; y: number; power: number; spike: boolean }
  | { e: 'jump'; i: number }
  | { e: 'net'; x: number; y: number }
  | { e: 'wall'; x: number; y: number }
  | { e: 'sand'; x: number; y: number }
  | {
      e: 'point';
      side: number;
      reason: PointReason;
      by: string | null;
      ace: boolean;
      rally: number;
    }
  | { e: 'serve'; pid: string };

export type VolleyPlayerEvent =
  | ({ e: 'tick' } & VolleyTick)
  | { e: 'touch' }
  | { e: 'point'; won: boolean };

export type VolleyTypes = {
  host: VolleyHostView;
  player: VolleyPlayerView;
  hostEvent: VolleyHostEvent;
  playerEvent: VolleyPlayerEvent;
  playerMsg: VolleyMsg;
};
