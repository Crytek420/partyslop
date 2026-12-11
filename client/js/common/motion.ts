/**
 * Motion sensors of the phone (gyroscope + accelerometer via DeviceMotionEvent), for games with
 * `needs: ['motion']` (Bowling). The phone probes them once after connecting and tells the server
 * (`{ t: 'caps', motion }`), so the TV lobby can show who can't play with motion.
 *
 * - iOS asks for permission (DeviceMotionEvent.requestPermission, only from a tap) → 'ask'
 * - browsers only deliver the sensors on secure pages (HTTPS) → 'insecure'
 * - desktops and phones without a gyroscope → 'none'
 */
import {
  motionOk,
  sampleOf,
  defaultAxisOrder,
  AXIS_ORDERS,
  type AxisOrder,
  type ImuSample,
  type MotionProbe,
} from '/shared/bowling-swing.js';
import type { MotionState } from '/shared/protocol.js';

type PermissionApi = { requestPermission?: () => Promise<'granted' | 'denied'> };

const D2R = Math.PI / 180;
let state: MotionState = 'unknown';
let probing: Promise<MotionState> | null = null;
const listeners = new Set<(s: MotionState) => void>();

export const motionState = () => state;

function setState(s: MotionState) {
  if (s === state) return;
  state = s;
  for (const fn of listeners) fn(s);
}

/** Called whenever the state changes (e.g. after the player allowed the sensors). */
export function onMotionChange(fn: (s: MotionState) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ------------------------------------------------------------------ axis order
// Browsers disagree which rotationRate value is which phone axis (see AxisOrder in
// shared/bowling-swing.ts). Start with a guess per browser; every throw checks it
// (detectAxisOrder) and a better fit is remembered on this device.

const ORDER_KEY = 'pp_axis_order';

let order: AxisOrder = (() => {
  try {
    const v = localStorage.getItem(ORDER_KEY);
    if (v && (AXIS_ORDERS as readonly string[]).includes(v)) return v as AxisOrder;
  } catch {
    // no storage (private mode): the guess
  }
  return defaultAxisOrder(navigator.userAgent);
})();

export const axisOrder = () => order;

/** A throw showed that the other order fits this phone: use it from now on. */
export function setAxisOrder(o: AxisOrder) {
  order = o;
  try {
    localStorage.setItem(ORDER_KEY, o);
  } catch {
    // remembered for this page only
  }
}

/** DeviceMotionEvent → sample (rotation rate deg/s → rad/s, assigned to the phone axes by the current order). */
export function toSample(e: DeviceMotionEvent): ImuSample | null {
  const r = e.rotationRate;
  const a = e.accelerationIncludingGravity;
  if (
    !r ||
    !a ||
    r.alpha == null ||
    r.beta == null ||
    r.gamma == null ||
    a.x == null ||
    a.y == null ||
    a.z == null
  )
    return null;
  return sampleOf(
    {
      t: e.timeStamp || performance.now(),
      alpha: r.alpha * D2R,
      beta: r.beta * D2R,
      gamma: r.gamma * D2R,
      ax: a.x,
      ay: a.y,
      az: a.z,
    },
    order,
  );
}

/** Listens to the sensors; returns the function that stops it. */
export function motionStream(fn: (s: ImuSample) => void): () => void {
  const h = (e: DeviceMotionEvent) => {
    const s = toSample(e);
    if (s) fn(s);
  };
  window.addEventListener('devicemotion', h);
  return () => window.removeEventListener('devicemotion', h);
}

const needsPermission = () =>
  typeof (window.DeviceMotionEvent as unknown as PermissionApi | undefined)?.requestPermission ===
  'function';

/** Listens for `ms` and checks what arrived. */
function listen(ms: number): Promise<MotionProbe> {
  return new Promise((resolve) => {
    const samples: ImuSample[] = [];
    let gyroAxes = [false, false, false];
    let accelSum = 0;
    const stop = motionStream((s) => {
      samples.push(s);
      gyroAxes = gyroAxes.map((v, i) => v || Number.isFinite([s.gx, s.gy, s.gz][i]));
      accelSum += Math.hypot(s.ax, s.ay, s.az);
    });
    setTimeout(() => {
      stop();
      const gaps = samples
        .slice(1)
        .map((s, i) => s.t - samples[i].t)
        .sort((a, b) => a - b);
      const interval = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
      // gravity must show up (a laptop without sensors may send all zeros; a phone in the hand moves a bit)
      const g = samples.length ? accelSum / samples.length : 0;
      const moving = samples.some((s) => s.gx !== 0 || s.gy !== 0 || s.gz !== 0);
      resolve({
        samples: samples.length,
        interval,
        gyro: gyroAxes.every(Boolean) && moving,
        accel: g > 3 && g < 25,
      });
    }, ms);
  });
}

async function check(ms: number): Promise<MotionState> {
  if (!('DeviceMotionEvent' in window)) return 'none';
  const p = await listen(ms);
  if (motionOk(p)) return 'ok';
  if (p.samples === 0) {
    if (!window.isSecureContext) return 'insecure';
    if (needsPermission()) return 'ask';
  }
  return 'none';
}

/** Probes the sensors once (later calls return the same result). */
export function probeMotion(ms = 1500): Promise<MotionState> {
  probing ??= check(ms).then((s) => {
    setState(s);
    return s;
  });
  return probing;
}

/** iOS: asks for the sensors – must be called from a tap. */
export async function requestMotion(): Promise<MotionState> {
  const api = window.DeviceMotionEvent as unknown as PermissionApi | undefined;
  if (api?.requestPermission) {
    try {
      if ((await api.requestPermission()) !== 'granted') {
        setState('denied');
        return state;
      }
    } catch {
      setState('denied');
      return state;
    }
  }
  probing = null;
  return probeMotion(1000);
}
