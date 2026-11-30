/**
 * Bowling physics: a top-down 2D simulation of the ball and the ten pins (real sizes in metres).
 *
 * - The ball skids on the oiled front of the lane and hooks on the dry back end: a sideways
 *   acceleration from the spin that ramps up after HOOK_FROM.
 * - Balls that leave the lane drop into a gutter and roll past the pins.
 * - Pins and ball are circles with elastic impulses (restitution PIN_E). A pin hit hard enough
 *   starts to fall (tilt 0 → 1 in the direction it was hit) and keeps sliding as a lying pin
 *   (pin action: flying pins take others down). Pins bounce off the side kickbacks and drop into
 *   the pit behind the deck.
 *
 * The recorded frames are replayed on the TV, the server keeps the result: nobody has to agree on
 * floating point maths.
 */
import { BALL_R, GUTTER, HEAD_PIN, LANE_HALF, PINS, PIN_R, PIT, type RollSim } from '../../../shared/games/bowling.ts';
import type { SwingThrow } from '../../../shared/bowling-swing.ts';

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

const DT = 1 / 240;
const FPS = 25;
const BALL_M = 6.5;
const PIN_M = 1.5;
/** restitution ball–pin and pin–pin */
const PIN_E = 0.62;
/** where the oil ends and the ball starts to hook */
const HOOK_FROM = 7;
const HOOK_FULL = 13;
/** rolling resistance of the ball (m/s²) */
const BALL_DRAG = 0.12;
/** sliding friction of pins (m/s²): standing pins stop quickly, lying ones slide */
const PIN_FRICTION = 4.5;
const LYING_FRICTION = 2.6;
/** impulse speed that makes a pin fall */
const KNOCK_SPEED = 0.55;
/** seconds a pin needs to fall over */
const FALL_TIME = 0.28;
/** kickback walls (pins bounce off, the ball rolls in the gutter) */
const WALL = LANE_HALF + GUTTER;
/** the simulation ends at the latest after this many seconds */
const MAX_T = 12;

/** Maps the measured swing to the lane. Forgiving: nobody can aim to 0.5° with a phone. */
export function launchOf(t: SwingThrow): Launch {
  const speed = Math.max(2.2, Math.min(10.5, 2.2 + t.speed * 0.95));
  // a little drift is normal, a skewed swing plane counts
  const dead = (v: number, d: number) => Math.sign(v) * Math.max(0, Math.abs(v) - d);
  const angle = Math.max(-2.5, Math.min(2.5, dead(t.angle, 4) * 0.07));
  const x = Math.max(-0.25, Math.min(0.25, t.offset * 0.3));
  // the twist of the wrist: hooks on the dry back end of the lane
  const hook = Math.max(-1.5, Math.min(1.5, dead(t.spin, 2.5) * 0.24));
  return { x, speed, angle, hook, loft: t.loft };
}

interface Pin {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 0 standing … 1 lying */
  tilt: number;
  falling: boolean;
  dir: number;
  /** fell into the pit / off the deck */
  gone: boolean;
}

export interface SimResult {
  sim: RollSim;
  after: boolean[];
  gutter: boolean;
  /** the ball touched a pin */
  hit: boolean;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Simulates one roll. `standing` = pins on the deck before the roll; `rnd` adds tiny variations
 * (a real pin never stands exactly on its spot).
 */
export function simulate(l: Launch, standing: boolean[], rnd: () => number = Math.random): SimResult {
  const pins: Pin[] = PINS.map(([x, y], i) => ({
    x: x + (rnd() - 0.5) * 0.02,
    y: y + (rnd() - 0.5) * 0.02,
    vx: 0,
    vy: 0,
    tilt: standing[i] ? 0 : 1,
    falling: false,
    dir: 0,
    gone: !standing[i],
  }));
  const a = (l.angle * Math.PI) / 180;
  const b = { x: l.x, y: l.loft ? 1.2 : 0, vx: Math.sin(a) * l.speed, vy: Math.cos(a) * l.speed, gutter: false };
  const frames: number[][] = [];
  let gutterAt = -1;
  let hitAt = -1;
  let t = 0;
  let step = 0;
  let quiet = 0;
  const perFrame = Math.round(1 / (FPS * DT));

  const record = () => {
    const f = [r3(b.x), r3(b.y)];
    for (const p of pins) f.push(r3(p.x), r3(p.gone ? PIT + 1 : p.y), Math.round(p.tilt * 100) / 100, Math.round(p.dir * 100) / 100);
    frames.push(f);
  };
  record();

  const knock = (p: Pin, dx: number, dy: number) => {
    if (p.tilt > 0 || p.falling || p.gone) return;
    p.falling = true;
    p.dir = Math.atan2(dx, dy);
  };

  while (t < MAX_T) {
    t += DT;
    step++;
    // ---------------------------------------------------------- ball
    if (b.y < PIT + 0.5) {
      if (!b.gutter && Math.abs(b.x) > LANE_HALF) {
        b.gutter = true;
        b.vx = 0;
        b.x = Math.sign(b.x) * (LANE_HALF + GUTTER / 2);
        if (gutterAt < 0) gutterAt = frames.length;
      }
      if (!b.gutter) {
        const ramp = Math.max(0, Math.min(1, (b.y - HOOK_FROM) / (HOOK_FULL - HOOK_FROM)));
        // once the ball rolls into the pins it doesn't hook any more
        if (b.y < HEAD_PIN - 0.4) b.vx += l.hook * ramp * DT;
      }
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > 0.01) {
        const k = Math.max(0, sp - BALL_DRAG * DT) / sp;
        b.vx *= k;
        b.vy *= k;
      }
      b.x += b.vx * DT;
      b.y += b.vy * DT;
    }
    // ---------------------------------------------------------- collisions
    if (!b.gutter && b.y > HEAD_PIN - 0.5 && b.y < PIT) {
      for (const p of pins) {
        if (p.gone) continue;
        if (collide(b, BALL_R, BALL_M, p, PIN_R, PIN_M)) {
          if (hitAt < 0) hitAt = frames.length;
          knock(p, p.vx, p.vy);
        }
      }
    }
    for (let i = 0; i < pins.length; i++) {
      const p = pins[i];
      if (p.gone) continue;
      for (let j = i + 1; j < pins.length; j++) {
        const q = pins[j];
        if (q.gone) continue;
        // lying pins are long: a bigger reach
        const rp = PIN_R * (1 + p.tilt * 0.8);
        const rq = PIN_R * (1 + q.tilt * 0.8);
        const rel = Math.hypot(p.vx - q.vx, p.vy - q.vy);
        if (collide(p, rp, PIN_M, q, rq, PIN_M)) {
          if (rel > KNOCK_SPEED) {
            knock(p, p.vx, p.vy);
            knock(q, q.vx, q.vy);
          }
        }
      }
    }
    // ---------------------------------------------------------- pins
    for (const p of pins) {
      if (p.gone) continue;
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > KNOCK_SPEED && p.tilt === 0) knock(p, p.vx, p.vy);
      if (p.falling) {
        p.tilt = Math.min(1, p.tilt + DT / FALL_TIME);
        if (p.tilt >= 1) p.falling = false;
        if (sp > 0.05) p.dir = Math.atan2(p.vx, p.vy);
      }
      const fr = p.tilt > 0.5 ? LYING_FRICTION : PIN_FRICTION;
      if (sp > 0) {
        const k = Math.max(0, sp - fr * DT) / sp;
        p.vx *= k;
        p.vy *= k;
      }
      p.x += p.vx * DT;
      p.y += p.vy * DT;
      // kickbacks
      if (Math.abs(p.x) > WALL - PIN_R) {
        p.x = Math.sign(p.x) * (WALL - PIN_R);
        p.vx = -p.vx * 0.5;
      }
      if (p.y > PIT || p.y < HEAD_PIN - 3) p.gone = true;
    }

    if (step % perFrame === 0) record();
    // done: the ball is gone and nothing moves
    const moving = pins.some((p) => !p.gone && (Math.hypot(p.vx, p.vy) > 0.02 || p.falling));
    if (b.y > PIT + 0.5 || (b.vy < 0.05 && b.y > 1)) {
      quiet = moving ? 0 : quiet + DT;
      if (quiet > 0.6) break;
    }
  }
  record();
  const after = pins.map((p) => !p.gone && p.tilt === 0);
  return { sim: { fps: FPS, frames, gutterAt, hitAt }, after, gutter: b.gutter && hitAt < 0, hit: hitAt >= 0 };
}

interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** Circle collision with an elastic impulse; true if they touched and moved towards each other. */
function collide(a: Body, ra: number, ma: number, b: Body, rb: number, mb: number): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = ra + rb;
  if (d >= min || d === 0) return false;
  const nx = dx / d;
  const ny = dy / d;
  // separate
  const overlap = min - d;
  const ta = mb / (ma + mb);
  a.x -= nx * overlap * ta;
  a.y -= ny * overlap * ta;
  b.x += nx * overlap * (1 - ta);
  b.y += ny * overlap * (1 - ta);
  const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (vn >= 0) return true;
  const j = (-(1 + PIN_E) * vn) / (1 / ma + 1 / mb);
  a.vx -= (j * nx) / ma;
  a.vy -= (j * ny) / ma;
  b.vx += (j * nx) / mb;
  b.vy += (j * ny) / mb;
  return true;
}

/** A throw for bots and when the time is up: `skill` 0…1. */
export function randomThrow(skill: number, rnd: () => number = Math.random): SwingThrow {
  const n = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  return {
    speed: 2.5 + skill * 3 + n() * 1.2,
    angle: n() * (16 - skill * 10),
    offset: n() * 0.15,
    spin: n() * 3 + (rnd() < 0.3 ? n() * 6 : 0),
    timing: n() * (40 - skill * 30),
    backswing: 60 + rnd() * 40,
    loft: false,
  };
}
