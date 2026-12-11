/**
 * Bowling: turns the inertial data of a phone into a throw (no IR camera like the Wii – only
 * gyroscope and accelerometer). Runs on the phone; the result (`SwingThrow`) goes to the server.
 *
 * How the phone is held: upright in the throwing hand, screen towards you, thumb on the screen.
 * The arm swings like a pendulum from the shoulder; the phone turns with the hand about its x axis.
 * Tuned and tested with recorded throws (test/fixtures/bowling-imu-2026-11-30.json.gz).
 *
 * Model (dead reckoning over ~2 s, which a phone gyro handles well):
 * - On touch the gravity direction is averaged → world "up" in phone coordinates. "Forward"
 *   (towards the lane) is the horizontal part of (y − z): the back of an upright phone points to
 *   the lane, the top of a phone held flat as well. "Right" completes the frame.
 * - Every gyro sample turns these world vectors back (they are fixed, the phone turns), so every
 *   rotation can be split into world parts: the swing (about "right"), a skewed swing plane
 *   (about "forward"/"up") and the twist of the wrist (about the phone's long axis).
 * - The bottom of the pendulum – "arm orthogonal to the ground" – is where the swing is fastest.
 *   The phone keeps recording ~300 ms after the finger lifts (the arm swings on), finds that
 *   peak and measures how many degrees before (early) or after (late) it the ball was let go.
 *   This does not depend on how exactly the phone sits in the hand.
 * - Ball speed = swing rate at the release × arm length, capped by the backswing (the higher
 *   the arm went back, the more power is possible) and reduced by bad timing.
 * - Direction: a swing plane that is turned to one side moves the hand sideways
 *   (v = ω × arm: sideways speed = rate about "forward" × arm length) – its angle against the
 *   forward speed is the direction, its integral over the forward swing the sideways offset of
 *   the hand at the release. The twist of the wrist right at the release becomes spin (hook).
 *   (Only the fallback now, see below.)
 *
 * Direction from positions (X0 / X1 / X2): the throw starts from a still phone (SteadyDetector:
 * X0, velocity 0). The acceleration (gravity removed, in world coordinates x forward, y left,
 * z up) is integrated twice. At the top of the backswing (X1: the swing turns from backwards to
 * forwards) the hand stands still for a moment – the velocity the integration shows there is
 * drift: it is taken as a constant sensor bias, the path is corrected and the bias is removed
 * from then on (zero-velocity update; the same whenever the phone is still again). The throwing
 * direction is the angle between X1→X0 (the backswing) and X1→X2 (X2 = the hand at the release),
 * seen from above. It doesn't depend on how the phone is held. A practice swing (back, forward,
 * not let go, back again) simply gives a new X1; X0 stays. Without a usable X1 the direction
 * falls back to the tilt of the swing plane (gyroscope only).
 */

export interface ImuSample {
  /** ms */
  t: number;
  /** rotation rate in rad/s about the phone axes (x right, y top, z out of the screen) */
  gx: number;
  gy: number;
  gz: number;
  /** acceleration including gravity in m/s² (at rest: points up, |a| ≈ 9.81) */
  ax: number;
  ay: number;
  az: number;
  /** the browser's rotationRate (alpha, beta, gamma in rad/s) before it was assigned to axes */
  raw?: [number, number, number];
}

/** What the phone sends when the ball leaves the hand. */
export interface SwingThrow {
  /** ball speed in m/s (hand speed at the release, after penalties) */
  speed: number;
  /** direction in degrees: 0 = straight down the lane, + = to the right */
  angle: number;
  /** sideways offset of the hand at the release in m (+ = right) */
  offset: number;
  /** twist of the wrist in rad/s (+ = turned to the right → curves to the right) */
  spin: number;
  /** degrees between the release and the bottom of the swing (− = too early, + = too late) */
  timing: number;
  /** how far the arm went back in degrees (from the bottom of the swing) */
  backswing: number;
  /** the ball was thrown upwards (late release) – it bounces */
  loft: boolean;
  /** how the direction was found: X0/X1/X2 positions, or the tilt of the swing plane */
  method?: 'position' | 'plane';
  /** the direction by the tilt of the swing plane (for comparison in the training data) */
  planeAngle?: number;
}

/** A point in world coordinates (m): x forward, y left, z up – relative to X0. */
export type Point = [number, number, number];

export type SwingTiming = 'perfect' | 'good' | 'early' | 'late' | 'wayEarly' | 'wayLate';

export const G = 9.81;
/** shoulder → hand in m (fixture: centripetal ~33 m/s² at ~7 rad/s) */
export const ARM_LENGTH = 0.65;
/** |timing| up to this many degrees counts as perfect */
export const PERFECT_DEG = 12;
export const GOOD_DEG = 25;
export const BAD_DEG = 55;
/** a backswing of this many degrees gives the full power potential */
export const FULL_BACKSWING = 85;
/** the fastest ball in m/s (a very strong swing) */
export const MAX_SPEED = 9;
/** how long the phone keeps recording after the finger lifted */
export const FOLLOW_MS = 300;
/** twist below this (rad/s) is just the natural turn of the hand */
export const SPIN_DEADZONE = 2.5;
/** a backswing (rad) that counts for X1 – smaller ones are wobbles */
export const MIN_BACKSWING = 0.5;
/** the hand must have moved this far from X1 (m, seen from above) before a direction is told */
export const MIN_TRACE = 0.25;

export function timingClass(deg: number): SwingTiming {
  const a = Math.abs(deg);
  if (a <= PERFECT_DEG) return 'perfect';
  if (a <= GOOD_DEG) return 'good';
  if (a <= BAD_DEG) return deg < 0 ? 'early' : 'late';
  return deg < 0 ? 'wayEarly' : 'wayLate';
}

/** Ball speed factor of a release timing. */
export function timingFactor(deg: number): number {
  const a = Math.abs(deg);
  if (a <= PERFECT_DEG) return 1;
  if (a <= GOOD_DEG) return 1 - 0.1 * ((a - PERFECT_DEG) / (GOOD_DEG - PERFECT_DEG));
  return Math.max(0.35, 0.9 - 0.5 * ((a - GOOD_DEG) / (90 - GOOD_DEG)));
}

type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const norm = (a: V3): V3 => scale(a, 1 / (len(a) || 1));
const DEG = 180 / Math.PI;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round = (v: number, k: number) => Math.round(v * k) / k;

/** Rotates v about the unit axis k by `ang` radians (Rodrigues). */
function rotate(v: V3, k: V3, ang: number): V3 {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const kv = cross(k, v);
  const kd = dot(k, v) * (1 - c);
  return [
    v[0] * c + kv[0] * s + k[0] * kd,
    v[1] * c + kv[1] * s + k[1] * kd,
    v[2] * c + kv[2] * s + k[2] * kd,
  ];
}

// ------------------------------------------------------------------ sensor check

/** What a phone's sensors delivered during a short probe. */
export interface MotionProbe {
  samples: number;
  /** median ms between samples */
  interval: number;
  /** rotation rate reported on all three axes */
  gyro: boolean;
  /** acceleration incl. gravity reported on all three axes (|a| near 9.81) */
  accel: boolean;
}

/** Enough data for the swing: rotation and acceleration on all axes, at least ~20 Hz. */
export function motionOk(p: MotionProbe): boolean {
  return p.gyro && p.accel && p.samples >= 5 && p.interval > 0 && p.interval <= 50;
}

// ------------------------------------------------------------------ swing

interface Hist {
  t: number;
  /** swing rate (rad/s, forward positive) = rotation about "right" */
  sw: number;
  /** rotation about "forward" (rad/s): a skewed swing plane */
  sk: number;
  /** twist about the phone's long axis (rad/s) */
  tw: number;
  /** swing angle so far (rad, relative to the press) */
  ang: number;
}

export type SwingStage = 'ready' | 'back' | 'forward';

/**
 * Follows one swing: `new SwingTracker(recent)` on touch (recent = the last samples before it,
 * for the gravity direction), `push()` every sample, `release()` when the finger lifts, more
 * `push()` for FOLLOW_MS, then `result()`.
 */
export class SwingTracker {
  up: V3;
  fwd: V3;
  right: V3;
  last: number;
  hist: Hist[] = [];
  releasedAt: number | null = null;
  /** sign that makes the forward swing positive (+1: the instructed grip, swing about +x) */
  dir = 1;
  /** gravity as this phone measures it (|a| at rest) */
  g0: number;
  /** the hand relative to X0 (m), its velocity and the estimated sensor bias (world) */
  pos: Point = [0, 0, 0];
  vel: Point = [0, 0, 0];
  bias: Point = [0, 0, 0];
  /** the last moment the hand stood still (X0, the phone at rest, or X1) */
  zuptAt: number;
  /** the top of the current backswing (null: no backswing yet since the phone was still) */
  x1: { t: number; p: Point } | null = null;
  /** every X1 so far (practice swings give several) */
  x1s: { t: number; p: Point }[] = [];
  /** highest swing angle since the last X1 / rest (to tell a real backswing) */
  swingHigh = 0;
  /** fastest backwards swing since the last X1 / rest (rad/s, negative) */
  backRate = 0;
  /** the phone is at rest (set by the ThrowSession): no integration, velocity 0 */
  resting = false;
  /** the hand position at every sample (X2 at the release, training records) */
  posAt: { t: number; p: Point }[] = [];

  constructor(recent: ImuSample[]) {
    if (!recent.length) throw new Error('no samples');
    let g: V3 = [0, 0, 0];
    for (const s of recent.slice(-10)) g = [g[0] + s.ax, g[1] + s.ay, g[2] + s.az];
    // some browsers report the acceleration with the opposite sign: held upright, y must point up
    if (g[1] < -0.3 * len(g)) g = scale(g, -1);
    this.up = len(g) > 1e-6 ? norm(g) : [0, 1, 0];
    let f = sub([0, 1, -1], scale(this.up, dot([0, 1, -1], this.up)));
    if (len(f) < 1e-3) f = sub([0, 0, -1], scale(this.up, dot([0, 0, -1], this.up)));
    this.fwd = norm(f);
    this.right = cross(this.fwd, this.up);
    this.g0 = len(g) / Math.min(10, recent.length);
    const s0 = recent[recent.length - 1];
    this.last = s0.t;
    this.zuptAt = s0.t;
    this.hist.push({ t: s0.t, sw: 0, sk: 0, tw: 0, ang: 0 });
  }

  /**
   * Zero-velocity update: the hand stands still now, so the velocity is pure drift from a constant
   * bias since the last still moment – remove it from the path (closed form: ½·b·T²) and from now on.
   */
  zupt(t: number) {
    const T = (t - this.zuptAt) / 1000;
    if (T > 0.05) {
      for (let k = 0; k < 3; k++) {
        const b = this.vel[k] / T;
        this.pos[k] -= (b * T * T) / 2;
        this.bias[k] += b;
      }
    }
    this.vel = [0, 0, 0];
    this.zuptAt = t;
  }

  /** The phone came to rest again (button still held): velocity 0, a new potential throw. */
  rest(t: number) {
    this.zupt(t);
    this.resting = true;
    // a new potential throw: X0 stays, earlier backswings don't count any more
    this.x1 = null;
    this.x1s = [];
    this.swingHigh = this.hist[this.hist.length - 1].ang;
    this.backRate = 0;
  }

  /** The phone leaves the rest: a swing may begin. */
  unrest(t: number) {
    this.resting = false;
    this.zuptAt = t;
  }

  /** Feeds one sample. */
  push(s: ImuSample) {
    const dt = clamp((s.t - this.last) / 1000, 0, 0.1);
    if (s.t <= this.last) return;
    this.last = s.t;
    const w: V3 = [s.gx, s.gy, s.gz];
    // world parts of the rotation (with the orientation before this step). The twist about the
    // phone's long axis (≈ the arm) doesn't move the hand – it is spin, not swing: left out here.
    // The forward swing turns the phone about "right" (checked with the fixture): forward positive.
    const ws: V3 = [s.gx, 0, s.gz];
    const sw = dot(ws, this.right);
    const sk = dot(ws, this.fwd);
    const wl = len(w);
    if (wl > 1e-9 && dt > 0) {
      const k = scale(w, 1 / wl);
      this.up = norm(rotate(this.up, k, -wl * dt));
      const f = rotate(this.fwd, k, -wl * dt);
      this.fwd = norm(sub(f, scale(this.up, dot(f, this.up))));
      this.right = cross(this.fwd, this.up);
    }
    const prev = this.hist[this.hist.length - 1];
    const ang = prev.ang + sw * dt;
    this.hist.push({ t: s.t, sw, sk, tw: s.gy, ang });
    if (this.hist.length > 1000) this.hist.shift();

    const a: V3 = [s.ax, s.ay, s.az];
    if (this.resting) {
      // at rest: level the orientation softly with the measured gravity (against gyro drift)
      const an = len(a);
      if (an > 1) {
        this.up = norm(add(scale(this.up, 0.95), scale(a, 0.05 / an)));
        this.fwd = norm(sub(this.fwd, scale(this.up, dot(this.fwd, this.up))));
        this.right = cross(this.fwd, this.up);
      }
      this.posAt.push({ t: s.t, p: [...this.pos] });
      return;
    }
    // the hand's acceleration in the world (x forward, y left, z up), gravity and bias removed
    const aw: Point = [
      dot(a, this.fwd) - this.bias[0],
      -dot(a, this.right) - this.bias[1],
      dot(a, this.up) - this.g0 - this.bias[2],
    ];
    for (let k = 0; k < 3; k++) {
      this.vel[k] += aw[k] * dt;
      this.pos[k] += this.vel[k] * dt;
    }
    this.posAt.push({ t: s.t, p: [...this.pos] });
    if (this.posAt.length > 1000) this.posAt.shift();
    // X1: the swing turns from backwards to forwards after a real backswing
    this.swingHigh = Math.max(this.swingHigh, ang);
    this.backRate = Math.min(this.backRate, sw);
    if (prev.sw < 0 && sw >= 0 && this.backRate < -1 && this.swingHigh - ang > MIN_BACKSWING) {
      this.zupt(s.t);
      this.x1 = { t: s.t, p: [...this.pos] };
      this.x1s.push(this.x1);
      this.swingHigh = ang;
      this.backRate = 0;
    }
  }

  /** The angle (degrees, + = right) of the line X1→p against X1→X0, seen from above. */
  static angleAt(x1: Point, p: Point): number | null {
    const rx = -x1[0];
    const ry = -x1[1];
    const dx = p[0] - x1[0];
    const dy = p[1] - x1[1];
    if (Math.hypot(rx, ry) < 0.05 || Math.hypot(dx, dy) < MIN_TRACE) return null;
    let a = (Math.atan2(dy, dx) - Math.atan2(ry, rx)) * DEG;
    while (a > 180) a -= 360;
    while (a < -180) a += 360;
    // y points left: a positive angle turns left – a throw to the right is positive here
    return -a;
  }

  /** How far p lies beside the line X1→X0 (m, + = right). */
  static sideOf(x1: Point, p: Point): number {
    const rx = -x1[0];
    const ry = -x1[1];
    const l = Math.hypot(rx, ry) || 1;
    return -((rx * (p[1] - x1[1]) - ry * (p[0] - x1[0])) / l);
  }

  /** Where the swing is right now (for the live hint on the phone). */
  get stage(): SwingStage {
    const h = this.hist[this.hist.length - 1];
    const min = Math.min(...this.hist.map((x) => x.ang));
    if (h.ang - min > 0.35 && h.sw > 1) return 'forward';
    if (min < -0.35) return 'back';
    return 'ready';
  }

  /**
   * Where the phone's top points in the swing plane, in degrees: 0 = down, positive = in front,
   * negative = behind (for the arm of the character on the TV – the phone sits at an angle in
   * the hand, so this is only roughly the arm).
   */
  get armAngle(): number {
    return Math.atan2(this.fwd[1], -this.up[1]) * DEG;
  }

  /** The current swing rate (rad/s, forward positive). */
  get rate(): number {
    return this.hist[this.hist.length - 1].sw;
  }

  /**
   * The direction right now, while swinging (for the aiming line on the TV): the tilt of the swing
   * plane over the last 250 ms – backswing and forward swing alike – and the sideways drift of
   * the hand since the top of the backswing. Same units as SwingThrow.angle / .offset.
   */
  liveAim(): { angle: number; offset: number } | null {
    // the direction exists from the top of the backswing on (X1): X1→X0 is the reference
    if (!this.x1) return null;
    const a = SwingTracker.angleAt(this.x1.p, this.pos);
    return {
      angle: round(clamp(a ?? 0, -45, 45), 10),
      offset: round(clamp(SwingTracker.sideOf(this.x1.p, this.pos), -0.4, 0.4), 1000),
    };
  }

  /** The old direction: tilt of the swing plane over the last 250 ms (gyroscope only). */
  planeAim(): { angle: number; offset: number } {
    const H = this.hist;
    const now = this.last;
    const win = H.filter((h) => h.t > now - 250 && Math.abs(h.sw) > 0.5);
    const ssw = win.reduce((a, h) => a + h.sw * h.sw, 0);
    const ssk = win.reduce((a, h) => a + h.sk * h.sw, 0);
    const angle = win.length ? Math.atan2(-ssk, Math.max(0.25 * win.length, ssw)) * DEG : 0;
    let top = 0;
    for (let i = 0; i < H.length; i++) if (H[i].ang < H[top].ang) top = i;
    let offset = 0;
    for (let i = top + 1; i < H.length; i++)
      offset += -H[i].sk * ARM_LENGTH * ((H[i].t - H[i - 1].t) / 1000);
    return {
      angle: round(clamp(angle, -20, 20), 10),
      offset: round(clamp(offset, -0.4, 0.4), 1000),
    };
  }

  release(t = this.last) {
    this.releasedAt ??= t;
  }

  /** Recorded long enough after the release. */
  get complete(): boolean {
    return this.releasedAt !== null && this.last - this.releasedAt >= FOLLOW_MS;
  }

  /** The throw (call after the follow-through; earlier it guesses with what it has). */
  result(): SwingThrow {
    const H = this.hist;
    const rel = this.releasedAt ?? this.last;
    let ri = H.findIndex((h) => h.t >= rel);
    if (ri < 0) ri = H.length - 1;
    // top of the backswing: the last X1 before the release (practice swings before it don't count),
    // without one the lowest swing angle
    const x1 = [...this.x1s].reverse().find((x) => x.t <= rel) ?? null;
    let top = 0;
    if (x1)
      top = Math.max(
        0,
        H.findIndex((h) => h.t >= x1.t),
      );
    else for (let i = 0; i <= ri; i++) if (H[i].ang < H[top].ang) top = i;
    // bottom of the swing: the fastest forward swing after the top (incl. the follow-through, ≤ 400 ms after the release)
    let peak = top;
    for (let i = top; i < H.length && H[i].t <= rel + 400; i++) if (H[i].sw > H[peak].sw) peak = i;
    const forward = H[peak].sw > 1.5;
    const backswing = forward ? (H[peak].ang - H[top].ang) * DEG : 0;
    const timing = forward ? (H[ri].ang - H[peak].ang) * DEG : -90;

    // the release moment, averaged over ~50 ms against sensor noise
    const win = H.filter((h) => h.t > rel - 50 && h.t <= rel);
    const avg = (k: 'sw' | 'sk') =>
      win.length ? win.reduce((a, h) => a + h[k], 0) / win.length : H[ri][k];
    const sw = Math.max(0, avg('sw'));
    // v = ω × arm with the arm hanging down: forward speed = swing rate × L, sideways = −(rate about forward) × L
    let speed = sw * ARM_LENGTH;
    // the direction of the swing plane: from the downswing before the release (a flick of the wrist
    // in the last moment is spin, not direction)
    const down = H.filter((h) => h.t > rel - 250 && h.t <= rel - 50 && h.sw > 0.5);
    // weighted by the swing rate: the fast part right before the release counts most
    const dsw = down.reduce((a, h) => a + h.sw * h.sw, 0);
    const dsk = down.reduce((a, h) => a + h.sk * h.sw, 0);
    let angle = down.length ? Math.atan2(-dsk, Math.max(0.25 * down.length, dsw)) * DEG : 0;
    // sideways drift of the hand during the forward swing
    let offset = 0;
    for (let i = top + 1; i <= ri; i++)
      offset += -H[i].sk * ARM_LENGTH * ((H[i].t - H[i - 1].t) / 1000);

    const potential = 0.5 + 0.5 * Math.min(1, backswing / FULL_BACKSWING);
    speed = Math.min(speed, MAX_SPEED * potential) * timingFactor(timing);
    const cls = timingClass(timing);
    // the direction from the positions: X1→X2 against X1→X0 (X2 = the hand at the release)
    let method: SwingThrow['method'] = 'plane';
    const planeAngle = angle;
    const x2 = this.posAt.length ? this.posAtTime(rel) : null;
    const posAngle = x1 && x2 ? SwingTracker.angleAt(x1.p, x2) : null;
    if (x1 && x2 && posAngle !== null) {
      method = 'position';
      angle = posAngle;
      offset = SwingTracker.sideOf(x1.p, x2);
    } else if (cls === 'early' || cls === 'late' || cls === 'wayEarly' || cls === 'wayLate') {
      // a bad release throws the ball off its line: early it drops and rolls off with the swing, late it slips
      angle += Math.sign(timing) * Math.min(6, (Math.abs(timing) - GOOD_DEG) / 8);
    }
    // twist right at the release (from 150 ms before to 100 ms after it)
    const tw = H.filter((h) => h.t >= rel - 150 && h.t <= rel + 100);
    const spin = tw.length ? tw.reduce((a, h) => a + h.tw, 0) / tw.length : 0;
    return {
      speed: round(Math.max(0.5, speed), 100),
      angle: round(clamp(angle, -20, 20), 10),
      offset: round(clamp(offset, -0.4, 0.4), 1000),
      spin: round(clamp(spin, -30, 30), 100),
      timing: round(clamp(timing, -180, 180), 10),
      backswing: Math.round(backswing),
      loft: cls === 'late' || cls === 'wayLate',
      method,
      planeAngle: round(clamp(planeAngle, -45, 45), 10),
    };
  }

  posAtTime(t: number): Point {
    let best = this.posAt[0];
    for (const q of this.posAt) if (q.t <= t) best = q;
    return best.p;
  }
}

// ------------------------------------------------------------------ rest detection

/** Filter time constant and thresholds of the rest detection. */
export const STEADY = {
  /** low-pass time constant (s) */
  tau: 0.1,
  /** at rest below: |ω| (rad/s) and ||a| − g| (m/s²), filtered */
  inGyro: 0.4,
  inAcc: 0.6,
  /** … for this long (ms) */
  hold: 250,
  /** moving again above (hysteresis) */
  outGyro: 0.9,
  outAcc: 1.6,
};

/**
 * Tells whether the phone is at rest: |ω| and the deviation of |a| from gravity, both low-pass
 * filtered, against thresholds (with a hold time to get in and hysteresis to get out). Browsers
 * don't report "at rest" themselves – DeviceMotionEvent only has the raw values.
 */
export class SteadyDetector {
  gyro = 0;
  acc = 0;
  steady = false;
  since: number | null = null;
  last: number | null = null;
  g = G;

  push(s: ImuSample): boolean {
    const w = Math.hypot(s.gx, s.gy, s.gz);
    const a = Math.abs(Math.hypot(s.ax, s.ay, s.az) - this.g);
    if (this.last === null) {
      this.gyro = w;
      this.acc = a;
    } else {
      const k = 1 - Math.exp(-Math.max(0, s.t - this.last) / 1000 / STEADY.tau);
      this.gyro += (w - this.gyro) * k;
      this.acc += (a - this.acc) * k;
    }
    this.last = s.t;
    if (this.steady) {
      if (this.gyro > STEADY.outGyro || this.acc > STEADY.outAcc) {
        this.steady = false;
        this.since = null;
      }
    } else if (this.gyro < STEADY.inGyro && this.acc < STEADY.inAcc) {
      this.since ??= s.t;
      if (s.t - this.since >= STEADY.hold) this.steady = true;
    } else this.since = null;
    return this.steady;
  }
}

// ------------------------------------------------------------------ one throw

export type SessionState = 'settling' | 'steady' | 'swing' | 'released' | 'cancelled';
export type SessionEvent = 'steady' | 'swing' | 'x1' | 'practice';

/**
 * One throw on the phone, from the touch to the result:
 *
 *   settling ─(at rest)→ steady ─(moving)→ swing ─(finger up)→ released → result
 *                          ↑                  │
 *                          └──(at rest again)─┘   finger up while settling/steady: cancelled
 *
 * X0 is where the phone first came to rest; it stays for the whole throw. Every backswing gives a
 * new X1 (practice swings), X2 is the hand at the release. All samples are kept (training data).
 */
export class ThrowSession {
  state: SessionState = 'settling';
  detector = new SteadyDetector();
  tracker: SwingTracker | null = null;
  /** everything from shortly before the touch on (for training records) */
  samples: ImuSample[];
  pressAt: number;
  events: { t: number; e: SessionEvent | 'press' | 'release' | 'cancel' }[] = [];
  recent: ImuSample[] = [];
  /** swings (backswing + forward) since X0 */
  swings = 0;

  constructor(before: ImuSample[], t: number) {
    this.samples = before.slice(-30);
    this.pressAt = t;
    this.events.push({ t, e: 'press' });
    for (const s of before.slice(-10)) {
      this.detector.push(s);
      this.recent.push(s);
    }
    // the steady state needs its hold time from the touch on
    this.detector.since = null;
    this.detector.steady = false;
  }

  /** Feeds a sample; returns what happened. */
  push(s: ImuSample): SessionEvent[] {
    const out: SessionEvent[] = [];
    this.samples.push(s);
    this.recent.push(s);
    if (this.recent.length > 12) this.recent.shift();
    const steady = this.detector.push(s);
    if (this.state === 'settling') {
      if (steady) {
        this.tracker = new SwingTracker(this.recent);
        this.tracker.resting = true;
        this.state = 'steady';
        out.push('steady');
      }
    } else if (this.state === 'steady' || this.state === 'swing' || this.state === 'released') {
      const tr = this.tracker!;
      const x1Before = tr.x1s.length;
      tr.push(s);
      if (this.state === 'steady' && !steady) {
        tr.unrest(s.t);
        this.state = 'swing';
        out.push('swing');
      } else if (this.state === 'swing' && steady) {
        // came to rest without letting go: a practice swing (or none) – start over from here
        if (tr.x1) out.push('practice');
        tr.rest(s.t);
        this.swings = 0;
        this.state = 'steady';
        out.push('steady');
      } else if (tr.x1s.length > x1Before && this.state === 'swing') {
        this.swings++;
        // a second backswing without letting go: the first one was practice
        if (this.swings > 1) out.push('practice');
        out.push('x1');
      }
    }
    for (const e of out) this.events.push({ t: s.t, e });
    return out;
  }

  /** The finger lifts: a throw while swinging, otherwise nothing happens (cancelled). */
  release(t: number): 'throw' | 'cancel' {
    if (this.state !== 'swing' || !this.tracker) {
      this.state = 'cancelled';
      this.events.push({ t, e: 'cancel' });
      return 'cancel';
    }
    this.state = 'released';
    this.tracker.release(t);
    this.events.push({ t, e: 'release' });
    return 'throw';
  }

  get complete(): boolean {
    return this.state === 'released' && !!this.tracker?.complete;
  }

  /** The live aiming line (null until the top of the backswing). */
  liveAim() {
    return this.state === 'swing' ? (this.tracker?.liveAim() ?? null) : null;
  }

  result(): SwingThrow | null {
    return this.state === 'released' && this.tracker ? this.tracker.result() : null;
  }
}

// ------------------------------------------------------------------ axis order of rotationRate

/**
 * Browsers disagree which DeviceMotionEvent.rotationRate value belongs to which phone axis.
 * The spec: alpha = z, beta = x, gamma = y ('spec'). Chrome on Android reports alpha = x,
 * beta = y, gamma = z ('xyz' – found in the training data of 2026-12-01: with the spec order the
 * swing axis pointed upwards, which no arm swing does). The phone starts with a guess per browser
 * and checks every throw with `detectAxisOrder` (see client/js/common/motion.ts).
 */
export const AXIS_ORDERS = ['spec', 'xyz'] as const;
export type AxisOrder = (typeof AXIS_ORDERS)[number];

/** The guess before the first throw: Chromium browsers on Android use 'xyz', the others the spec. */
export function defaultAxisOrder(ua: string): AxisOrder {
  return /Android/i.test(ua) &&
    /Chrome|Chromium|SamsungBrowser|EdgA|OPR|YaBrowser/i.test(ua) &&
    !/Firefox/i.test(ua)
    ? 'xyz'
    : 'spec';
}

/** rotationRate (rad/s, as the browser reports alpha, beta, gamma) → rotation about the phone's x, y, z. */
export function rotationOf(
  order: AxisOrder,
  alpha: number,
  beta: number,
  gamma: number,
): [number, number, number] {
  return order === 'xyz' ? [alpha, beta, gamma] : [beta, gamma, alpha];
}

/** A sample as the browser delivered it (rotation in rad/s, not yet assigned to axes). */
export interface RawSample {
  t: number;
  alpha: number;
  beta: number;
  gamma: number;
  ax: number;
  ay: number;
  az: number;
}

export function sampleOf(r: RawSample, order: AxisOrder): ImuSample {
  const [gx, gy, gz] = rotationOf(order, r.alpha, r.beta, r.gamma);
  return { t: r.t, gx, gy, gz, ax: r.ax, ay: r.ay, az: r.az, raw: [r.alpha, r.beta, r.gamma] };
}

/**
 * How far the rotation axis of the fast part of a swing leans out of the horizontal: 0 = level
 * (an arm swing), 1 = vertical. With the wrong axis order the "swing" turns about a steep axis.
 * null: no swing in the samples.
 */
export function swingTilt(samples: ImuSample[]): number | null {
  if (samples.length < 20) return null;
  // the orientation starts where the phone is calmest
  let start = 0;
  let best = Infinity;
  for (let i = 0; i + 10 <= Math.min(samples.length, 120); i++) {
    const w = samples.slice(i, i + 10).reduce((a, s) => a + Math.hypot(s.gx, s.gy, s.gz), 0);
    if (w < best) {
      best = w;
      start = i;
    }
  }
  const tr = new SwingTracker(samples.slice(start, start + 10));
  let sum = 0;
  let n = 0;
  for (const s of samples.slice(start + 10)) {
    tr.push(s);
    const w = Math.hypot(s.gx, s.gy, s.gz);
    if (w < 3) continue;
    sum += Math.abs(dot([s.gx, s.gy, s.gz], tr.up)) / w;
    n++;
  }
  return n >= 5 ? sum / n : null;
}

/**
 * Which axis order fits the recorded throw: the one whose swing axis is level. null when there
 * was no real swing or both fit about the same (then nothing changes).
 */
export function detectAxisOrder(raw: RawSample[]): {
  order: AxisOrder | null;
  tilt: Record<AxisOrder, number | null>;
} {
  const tilt = Object.fromEntries(
    AXIS_ORDERS.map((o) => [o, swingTilt(raw.map((r) => sampleOf(r, o)))]),
  ) as Record<AxisOrder, number | null>;
  const [a, b] = [tilt.spec, tilt.xyz];
  if (a === null || b === null || Math.abs(a - b) < 0.15) return { order: null, tilt };
  return { order: a < b ? 'spec' : 'xyz', tilt };
}

/** Recomputes a throw from its raw samples with an axis order (touch at `pressAt`, let go at `releaseAt`). */
export function replayThrow(
  raw: RawSample[],
  order: AxisOrder,
  pressAt: number,
  releaseAt: number,
): { result: SwingThrow; session: ThrowSession } | null {
  const S = raw.map((r) => sampleOf(r, order));
  const before = S.filter((s) => s.t <= pressAt);
  const ses = new ThrowSession(before.length ? before : S.slice(0, 1), pressAt);
  let released = false;
  for (const s of S) {
    if (s.t <= pressAt) continue;
    if (!released && s.t >= releaseAt) {
      released = true;
      if (ses.release(s.t) === 'cancel') return null;
    }
    ses.push(s);
    if (ses.complete) break;
  }
  if (!released && ses.release(releaseAt) === 'cancel') return null;
  const result = ses.result();
  return result ? { result, session: ses } : null;
}
