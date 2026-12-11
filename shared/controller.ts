/**
 * The generic phone controller: what a game pad on the phone sends to the server, and the maths
 * both sides share. The browser parts (joystick, buttons, tilt) live in client/js/common/controller/.
 *
 * A pad message is a plain game message (`{ a: 'pad', … }`), so it goes through the normal
 * `onPlayer` path of a game module; `cleanPad` checks it there.
 */

/** The state of a controller as the phone sends it. */
export interface PadState {
  /** left stick, −1 … 1 (x: + = right, y: + = down, as on the screen) */
  x: number;
  y: number;
  /** tilt of the phone in degrees (+ = camera points up), relative to how it was held at the start */
  p: number;
  /** pressed buttons (bit mask, see the game) */
  b: number;
}

export type PadMsg = { a: 'pad' } & PadState;

export const NEUTRAL_PAD: PadState = { x: 0, y: 0, p: 0, b: 0 };

/** The tilt range a game can rely on (degrees up and down). */
export const TILT_MAX = 45;

const num = (v: unknown, lo: number, hi: number, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};

/** Checks a pad message from a phone (every field clamped; a stick longer than 1 is shortened). */
export function cleanPad(raw: unknown): PadState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  let x = num(r.x, -1, 1);
  let y = num(r.y, -1, 1);
  const len = Math.hypot(x, y);
  if (len > 1) {
    x /= len;
    y /= len;
  }
  return { x, y, p: num(r.p, -TILT_MAX, TILT_MAX), b: Math.floor(num(r.b, 0, 0xffff)) };
}

/** Rounds a pad state for the wire (two decimals for the stick, half degrees for the tilt). */
export function packPad(s: PadState): PadState {
  return {
    x: Math.round(s.x * 100) / 100,
    y: Math.round(s.y * 100) / 100,
    p: Math.round(s.p * 2) / 2,
    b: s.b | 0,
  };
}

/** Did the state change enough to be worth sending? */
export function padChanged(a: PadState, b: PadState): boolean {
  return (
    a.b !== b.b ||
    Math.abs(a.x - b.x) > 0.04 ||
    Math.abs(a.y - b.y) > 0.04 ||
    Math.abs(a.p - b.p) > 0.75
  );
}

/** Angle difference a − b, wrapped to −180 … 180 degrees. */
export function wrapDeg(d: number): number {
  return ((((d + 180) % 360) + 360) % 360) - 180;
}

/**
 * How far the phone leans back, from the gravity it measures (DeviceMotionEvent
 * `accelerationIncludingGravity`, m/s²): 0° = upright with the screen towards the player, 90° =
 * lying flat with the screen up. `screenAngle` is `screen.orientation.angle` (0, 90, 180, 270): the
 * axis that points up on the screen differs between portrait and landscape.
 *
 * Some browsers (older iOS) report gravity with the opposite sign. That turns the result by 180°,
 * which is why games use the difference to a neutral position (`tiltPitch`), never the raw value.
 */
export function leanOf(ax: number, ay: number, az: number, screenAngle: number): number {
  const a = (screenAngle * Math.PI) / 180;
  const up = ay * Math.cos(a) + ax * Math.sin(a);
  return (Math.atan2(az, up) * 180) / Math.PI;
}

/**
 * The camera pitch from the lean of the phone and its neutral lean (+ = up): leaning the top of
 * the phone away from you points the camera on its back down, like a real camera.
 */
export function tiltPitch(lean: number, neutral: number, max = TILT_MAX): number {
  return Math.max(-max, Math.min(max, -wrapDeg(lean - neutral)));
}
