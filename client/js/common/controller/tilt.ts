/**
 * `<pp-tilt>` – the tilt of the phone as an input (custom element with shadow DOM).
 *
 * With motion sensors, the pitch comes from gravity (DeviceMotionEvent
 * `accelerationIncludingGravity`): how the phone is held when the element starts (or after
 * `calibrate()`) is 0°, leaning the top away points down, towards you points up (like the camera
 * on the back of the phone). Without sensors a native vertical `<input type="range">` takes over.
 * iOS asks for the sensors first: a button appears (the permission needs a tap).
 *
 * Shows a gauge with the current pitch and optional marks (`setMarks`, e.g. where a target is).
 * Fires `tilt` ({ detail: { pitch } }) on every change and `tiltmode` when the source changes.
 *
 * Attributes: `max` (degrees, default 45), `ask-label`, `calibrate-label`, `manual-label`.
 */
import { leanOf, tiltPitch, TILT_MAX } from '/shared/controller.js';
import { motionState, probeMotion, requestMotion } from '/js/common/motion.js';

export type TiltMode = 'wait' | 'sensor' | 'manual' | 'ask';

export interface TiltMark {
  /** degrees */
  value: number;
  color: string;
}

const CSS = `
:host { display: flex; flex-direction: column; align-items: center; gap: 6px; user-select: none; -webkit-user-select: none; touch-action: none; min-height: 120px; }
.gauge { position: relative; flex: 1; width: 34px; min-height: 90px; border-radius: 17px; background: rgba(0, 0, 0, .45);
  box-shadow: inset 0 0 0 2px var(--pp-tilt-ring, rgba(255, 255, 255, .3)); overflow: hidden; }
.tick { position: absolute; left: 8px; right: 8px; height: 2px; margin-top: -1px; background: rgba(255, 255, 255, .25); }
.tick.zero { left: 3px; right: 3px; background: rgba(255, 255, 255, .6); }
.mark { position: absolute; left: 2px; right: 2px; height: 6px; margin-top: -3px; border-radius: 3px; opacity: .9; transition: top .15s; }
.marker { position: absolute; left: -2px; right: -2px; height: 10px; margin-top: -5px; border-radius: 5px; background: var(--pp-tilt-marker, #3ef2ff);
  box-shadow: 0 0 10px var(--pp-tilt-marker, #3ef2ff); }
.val { font: 12px/1 ui-monospace, monospace; color: rgba(255, 255, 255, .8); min-width: 4ch; text-align: center; }
input { display: none; margin: 0; width: 34px; flex: 1; writing-mode: vertical-lr; direction: rtl; accent-color: var(--pp-tilt-marker, #3ef2ff); }
:host([mode="manual"]) input { display: block; }
:host([mode="manual"]) .gauge { display: none; }
button { font: 11px/1.2 system-ui, sans-serif; color: #fff; background: rgba(255, 255, 255, .14); border: 0; border-radius: 6px; padding: 5px 7px; cursor: pointer; }
.ask { display: none; background: #ffe14d; color: #111; font-weight: 700; }
:host([mode="ask"]) .ask { display: block; }
:host(:not([mode="sensor"])) .cal { display: none; }
`;

export class PpTilt extends HTMLElement {
  #gauge: HTMLDivElement;
  #marker: HTMLDivElement;
  #val: HTMLSpanElement;
  #range: HTMLInputElement;
  #ask: HTMLButtonElement;
  #cal: HTMLButtonElement;
  #marks: HTMLDivElement[] = [];
  #mode: TiltMode = 'wait';
  #pitch = 0;
  #lean: number | null = null;
  #neutral: number | null = null;
  /** keyboard nudges on top of the sensor */
  #offset = 0;
  #listening = false;
  #fallback: ReturnType<typeof setTimeout> | null = null;
  #lastTap = 0;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    this.#gauge = document.createElement('div');
    this.#gauge.className = 'gauge';
    this.#gauge.setAttribute('part', 'gauge');
    this.#marker = document.createElement('div');
    this.#marker.className = 'marker';
    this.#val = document.createElement('span');
    this.#val.className = 'val';
    this.#range = document.createElement('input');
    this.#range.type = 'range';
    this.#range.step = '1';
    this.#range.value = '0';
    // Firefox before vertical writing-mode support
    this.#range.setAttribute('orient', 'vertical');
    this.#ask = document.createElement('button');
    this.#ask.type = 'button';
    this.#ask.className = 'ask';
    this.#cal = document.createElement('button');
    this.#cal.type = 'button';
    this.#cal.className = 'cal';
    root.append(style, this.#val, this.#gauge, this.#range, this.#ask, this.#cal);
  }

  get max(): number {
    const m = Number(this.getAttribute('max'));
    return Number.isFinite(m) && m > 0 ? Math.min(m, TILT_MAX) : TILT_MAX;
  }

  /** The current pitch in degrees (+ = up). */
  get pitch(): number {
    return this.#pitch;
  }

  get mode(): TiltMode {
    return this.#mode;
  }

  connectedCallback() {
    const max = this.max;
    this.#range.min = String(-max);
    this.#range.max = String(max);
    this.#range.setAttribute('aria-label', this.getAttribute('manual-label') || 'Neigung');
    this.#ask.textContent = this.getAttribute('ask-label') || 'Sensoren freigeben';
    this.#cal.textContent = this.getAttribute('calibrate-label') || '⟲ 0°';
    // ticks every 15°
    for (let d = -max; d <= max; d += 15) {
      const tk = document.createElement('div');
      tk.className = `tick${d === 0 ? ' zero' : ''}`;
      tk.style.top = `${this.#y(d)}%`;
      this.#gauge.append(tk);
    }
    this.#gauge.append(this.#marker);
    this.#range.addEventListener('input', this.#onRange);
    this.#range.addEventListener('dblclick', this.#center);
    this.#ask.addEventListener('click', this.#onAsk);
    this.#cal.addEventListener('click', () => this.calibrate());
    this.#gauge.addEventListener('pointerdown', this.#onGaugeTap);
    this.#draw();
    this.#start();
  }

  disconnectedCallback() {
    this.#stopSensor();
    if (this.#fallback) clearTimeout(this.#fallback);
  }

  /** The way the phone is held now becomes 0°. */
  calibrate() {
    if (this.#lean !== null) this.#neutral = this.#lean;
    this.#offset = 0;
    this.#update();
  }

  /** Moves the pitch by `d` degrees (keyboard). */
  nudge(d: number) {
    if (this.#mode === 'manual' || this.#mode === 'wait') {
      if (this.#mode === 'wait') this.#setMode('manual');
      this.#range.value = String(
        Math.max(-this.max, Math.min(this.max, Number(this.#range.value) + d)),
      );
      this.#onRange();
    } else {
      this.#offset = Math.max(-this.max, Math.min(this.max, this.#offset + d));
      this.#update();
    }
  }

  /** Marks on the gauge (e.g. where targets are, in degrees). */
  setMarks(marks: TiltMark[]) {
    while (this.#marks.length > marks.length) this.#marks.pop()!.remove();
    while (this.#marks.length < marks.length) {
      const m = document.createElement('div');
      m.className = 'mark';
      this.#gauge.insertBefore(m, this.#marker);
      this.#marks.push(m);
    }
    marks.forEach((mk, i) => {
      const el = this.#marks[i];
      el.style.top = `${this.#y(Math.max(-this.max, Math.min(this.max, mk.value)))}%`;
      el.style.background = mk.color;
    });
  }

  // ------------------------------------------------------------------ source

  async #start() {
    // listen right away – many phones deliver without asking; the probe decides the rest
    this.#listenSensor();
    const s = await probeMotion();
    if (!this.isConnected || this.#mode === 'sensor') return;
    if (s === 'ask') this.#setMode('ask');
    else {
      // phones without a gyroscope may still have the accelerometer: give it a moment
      this.#fallback = setTimeout(
        () => {
          if (this.#mode !== 'sensor') this.#setMode('manual');
        },
        s === 'ok' ? 1500 : 600,
      );
    }
  }

  #listenSensor() {
    if (this.#listening || !('DeviceMotionEvent' in window)) return;
    this.#listening = true;
    window.addEventListener('devicemotion', this.#onMotion);
  }

  #stopSensor() {
    if (!this.#listening) return;
    this.#listening = false;
    window.removeEventListener('devicemotion', this.#onMotion);
  }

  // manual mode keeps listening: a sensor that starts late (permission, slow probe) takes over
  #onMotion = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) return;
    const g = Math.hypot(a.x, a.y, a.z);
    // a desktop may send zeros; gravity must show
    if (g < 3 || g > 30) return;
    const angle =
      screen.orientation?.angle ??
      Number((window as unknown as { orientation?: number }).orientation) ??
      0;
    const lean = leanOf(a.x, a.y, a.z, angle || 0);
    // low-pass: hands shake, steps bump
    if (this.#lean === null) this.#lean = lean;
    else {
      let d = lean - this.#lean;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      this.#lean += d * 0.25;
    }
    if (this.#neutral === null) this.#neutral = this.#lean;
    if (this.#mode !== 'sensor') this.#setMode('sensor');
    this.#update();
  };

  #onAsk = async () => {
    const s = await requestMotion();
    if (s === 'ok') this.#listenSensor();
    else if (motionState() !== 'ask') this.#setMode('manual');
  };

  #onRange = () => {
    this.#setPitch(Number(this.#range.value) || 0);
  };

  #center = () => {
    this.#range.value = '0';
    this.#onRange();
  };

  /** double tap on the gauge: calibrate */
  #onGaugeTap = () => {
    const now = performance.now();
    if (now - this.#lastTap < 350) this.calibrate();
    this.#lastTap = now;
  };

  #setMode(m: TiltMode) {
    if (m === this.#mode) return;
    this.#mode = m;
    this.setAttribute('mode', m);
    this.dispatchEvent(new CustomEvent('tiltmode', { detail: { mode: m }, bubbles: true }));
  }

  #update() {
    if (this.#mode !== 'sensor' || this.#lean === null || this.#neutral === null) return;
    const p = Math.max(
      -this.max,
      Math.min(this.max, tiltPitch(this.#lean, this.#neutral, this.max) + this.#offset),
    );
    this.#setPitch(p);
  }

  #setPitch(p: number) {
    const r = Math.round(p * 2) / 2;
    if (r === this.#pitch) return;
    this.#pitch = r;
    this.#draw();
    this.dispatchEvent(new CustomEvent('tilt', { detail: { pitch: r }, bubbles: true }));
  }

  /** top position (%) of a pitch on the gauge (up = top) */
  #y(d: number) {
    return 50 - (d / this.max) * 46;
  }

  #draw() {
    this.#marker.style.top = `${this.#y(this.#pitch)}%`;
    this.#val.textContent = `${this.#pitch > 0 ? '+' : ''}${Math.round(this.#pitch)}°`;
  }
}
