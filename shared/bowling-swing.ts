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
}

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
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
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
  return [v[0] * c + kv[0] * s + k[0] * kd, v[1] * c + kv[1] * s + k[1] * kd, v[2] * c + kv[2] * s + k[2] * kd];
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
    const s0 = recent[recent.length - 1];
    this.last = s0.t;
    this.hist.push({ t: s0.t, sw: 0, sk: 0, tw: 0, ang: 0 });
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
    this.hist.push({ t: s.t, sw, sk, tw: s.gy, ang: prev.ang + sw * dt });
    if (this.hist.length > 1000) this.hist.shift();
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
  liveAim(): { angle: number; offset: number } {
    const H = this.hist;
    const now = this.last;
    const win = H.filter((h) => h.t > now - 250 && Math.abs(h.sw) > 0.5);
    const ssw = win.reduce((a, h) => a + h.sw * h.sw, 0);
    const ssk = win.reduce((a, h) => a + h.sk * h.sw, 0);
    const angle = win.length ? Math.atan2(-ssk, Math.max(0.25 * win.length, ssw)) * DEG : 0;
    let top = 0;
    for (let i = 0; i < H.length; i++) if (H[i].ang < H[top].ang) top = i;
    let offset = 0;
    for (let i = top + 1; i < H.length; i++) offset += -H[i].sk * ARM_LENGTH * ((H[i].t - H[i - 1].t) / 1000);
    return { angle: round(clamp(angle, -20, 20), 10), offset: round(clamp(offset, -0.4, 0.4), 1000) };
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
    // top of the backswing: the lowest swing angle before the release
    let top = 0;
    for (let i = 0; i <= ri; i++) if (H[i].ang < H[top].ang) top = i;
    // bottom of the swing: the fastest forward swing after the top (incl. the follow-through, ≤ 400 ms after the release)
    let peak = top;
    for (let i = top; i < H.length && H[i].t <= rel + 400; i++) if (H[i].sw > H[peak].sw) peak = i;
    const forward = H[peak].sw > 1.5;
    const backswing = forward ? (H[peak].ang - H[top].ang) * DEG : 0;
    const timing = forward ? (H[ri].ang - H[peak].ang) * DEG : -90;

    // the release moment, averaged over ~50 ms against sensor noise
    const win = H.filter((h) => h.t > rel - 50 && h.t <= rel);
    const avg = (k: 'sw' | 'sk') => (win.length ? win.reduce((a, h) => a + h[k], 0) / win.length : H[ri][k]);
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
    for (let i = top + 1; i <= ri; i++) offset += -H[i].sk * ARM_LENGTH * ((H[i].t - H[i - 1].t) / 1000);

    const potential = 0.5 + 0.5 * Math.min(1, backswing / FULL_BACKSWING);
    speed = Math.min(speed, MAX_SPEED * potential) * timingFactor(timing);
    const cls = timingClass(timing);
    // a bad release throws the ball off its line: early it drops and rolls off with the swing, late it slips
    if (cls === 'early' || cls === 'late' || cls === 'wayEarly' || cls === 'wayLate') {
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
    };
  }
}
