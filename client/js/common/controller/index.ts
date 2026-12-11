/**
 * The generic phone controller: building blocks for games that turn the phone into a game pad.
 *
 *   <pp-joystick>  virtual thumb stick (joystick.ts)
 *   <pp-button>    action button with cooldown ring (button.ts)
 *   <pp-tilt>      tilt of the phone (motion sensors, native range slider as fallback) (tilt.ts)
 *
 * They are native custom elements (shadow DOM, Pointer Events) and work on their own; `Controller`
 * collects them into one `PadState` (shared/controller.ts) and sends it to the server: at most
 * every `rate` ms when something changed, at once when a button changes, and as a heartbeat.
 * Desktop browsers can play with the keyboard (WASD/arrows, Space, Q/E or PageUp/PageDown).
 *
 * `padSession()` asks for the things a game pad wants from the browser: full screen, landscape
 * (Screen Orientation API) and a screen that stays on (Wake Lock API) – all optional, all native.
 */
import { NEUTRAL_PAD, packPad, padChanged, type PadState } from '/shared/controller.js';
import { PpJoystick } from './joystick.js';
import { PpButton } from './button.js';
import { PpTilt } from './tilt.js';

export { PpJoystick, PpButton, PpTilt };
export type { StickValue } from './joystick.js';
export type { TiltMark, TiltMode } from './tilt.js';

/** Registers the custom elements (once). */
export function defineControllerElements() {
  const def = (name: string, cls: CustomElementConstructor) => {
    if (!customElements.get(name)) customElements.define(name, cls);
  };
  def('pp-joystick', PpJoystick);
  def('pp-button', PpButton);
  def('pp-tilt', PpTilt);
}
defineControllerElements();

/** Creates an element of the framework with attributes and children. */
export function joystick(
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): PpJoystick {
  return make('pp-joystick', attrs, children) as PpJoystick;
}
export function padButton(
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): PpButton {
  return make('pp-button', attrs, children) as PpButton;
}
export function tilt(attrs: Record<string, string> = {}): PpTilt {
  return make('pp-tilt', attrs, []) as PpTilt;
}

function make(
  tag: string,
  attrs: Record<string, string>,
  children: (Node | string)[],
): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

export interface ControllerOptions {
  /** sends the state (already rounded) */
  send(state: PadState): void;
  stick?: PpJoystick | null;
  tilt?: PpTilt | null;
  /** buttons and their bit in `PadState.b` (held = bit set) */
  buttons?: { el: PpButton; bit: number; key?: string }[];
  /** minimum ms between two messages (default 50 → 20 per second) */
  rate?: number;
  /** a message at least this often, even without changes (default 1000) */
  heartbeat?: number;
  /** WASD/arrows, Q/E, PageUp/PageDown, Space (default true) */
  keyboard?: boolean;
}

/** Collects the inputs into one PadState and sends it, throttled. */
export class Controller {
  state: PadState = { ...NEUTRAL_PAD };
  #o: ControllerOptions;
  #sent: PadState = { ...NEUTRAL_PAD };
  #sentAt = 0;
  #timer: ReturnType<typeof setInterval> | null = null;
  #keys = new Set<string>();
  #off: (() => void)[] = [];

  constructor(o: ControllerOptions) {
    this.#o = o;
  }

  start() {
    if (this.#timer) return;
    const { stick, tilt, buttons = [], rate = 50, keyboard = true } = this.#o;
    const on = (el: EventTarget, type: string, fn: (e: Event) => void) => {
      el.addEventListener(type, fn);
      this.#off.push(() => el.removeEventListener(type, fn));
    };
    if (stick)
      on(stick, 'stick', (e) => {
        const { x, y } = (e as CustomEvent<{ x: number; y: number }>).detail;
        this.state.x = x;
        this.state.y = y;
      });
    if (tilt) {
      this.state.p = tilt.pitch;
      on(tilt, 'tilt', (e) => {
        this.state.p = (e as CustomEvent<{ pitch: number }>).detail.pitch;
      });
    }
    for (const { el, bit } of buttons)
      on(el, 'hold', (e) => {
        const held = (e as CustomEvent<boolean>).detail;
        this.state.b = held ? this.state.b | (1 << bit) : this.state.b & ~(1 << bit);
        this.flush();
      });
    if (keyboard) {
      on(window, 'keydown', (e) => this.#key(e as KeyboardEvent, true));
      on(window, 'keyup', (e) => this.#key(e as KeyboardEvent, false));
      on(window, 'blur', () => {
        this.#keys.clear();
        this.#keyStick();
      });
    }
    this.#timer = setInterval(() => this.#tick(), rate);
    this.flush();
  }

  stop() {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    for (const f of this.#off.splice(0)) f();
  }

  /** Sends the current state now. */
  flush() {
    const s = packPad(this.state);
    this.#sent = s;
    this.#sentAt = performance.now();
    this.#o.send(s);
  }

  #tick() {
    const s = packPad(this.state);
    if (padChanged(s, this.#sent) || performance.now() - this.#sentAt > (this.#o.heartbeat ?? 1000))
      this.flush();
  }

  #key(e: KeyboardEvent, down: boolean) {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const stickKeys = ['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    if (stickKeys.includes(k)) {
      e.preventDefault();
      if (down) this.#keys.add(k);
      else this.#keys.delete(k);
      this.#keyStick();
      return;
    }
    if (!down) {
      for (const b of this.#o.buttons || [])
        if ((b.key ?? ' ') === k) b.el.dispatchEvent(new CustomEvent('hold', { detail: false }));
      return;
    }
    if (e.repeat && !['q', 'e', 'PageUp', 'PageDown'].includes(k)) return;
    if (k === 'q' || k === 'PageDown') this.#o.tilt?.nudge(-3);
    else if (k === 'e' || k === 'PageUp') this.#o.tilt?.nudge(3);
    else if (k === 'c') this.#o.tilt?.calibrate();
    for (const b of this.#o.buttons || []) {
      if ((b.key ?? ' ') !== k) continue;
      e.preventDefault();
      b.el.dispatchEvent(new CustomEvent('hold', { detail: true }));
      b.el.press();
    }
  }

  #keyStick() {
    const k = this.#keys;
    let x =
      (k.has('d') || k.has('ArrowRight') ? 1 : 0) - (k.has('a') || k.has('ArrowLeft') ? 1 : 0);
    let y = (k.has('s') || k.has('ArrowDown') ? 1 : 0) - (k.has('w') || k.has('ArrowUp') ? 1 : 0);
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    if (this.#o.stick) this.#o.stick.setValue(x, y);
    else {
      this.state.x = x;
      this.state.y = y;
    }
  }
}

type OrientationLock = { lock?: (o: string) => Promise<void>; unlock?: () => void };
type WakeLock = { release(): Promise<void> };
type WakeLockApi = { request(type: 'screen'): Promise<WakeLock> };

/**
 * What a game pad asks from the browser while it is used: the screen stays on, and on the first
 * touch (browsers only allow it from a gesture) full screen + landscape when `landscape` is set.
 * Everything is optional – browsers that say no simply keep the page as it is.
 * Returns the function that gives it all back.
 */
export function padSession(
  el: HTMLElement,
  { landscape = true }: { landscape?: boolean } = {},
): () => void {
  let lock: WakeLock | null = null;
  let done = false;
  const wake = () => {
    const api = (navigator as unknown as { wakeLock?: WakeLockApi }).wakeLock;
    if (!api || document.visibilityState !== 'visible' || done) return;
    api
      .request('screen')
      .then((l) => {
        if (done) l.release().catch(() => {});
        else lock = l;
      })
      .catch(() => {});
  };
  wake();
  // the wake lock ends when the page is hidden – take it again when it comes back
  const vis = () => wake();
  document.addEventListener('visibilitychange', vis);

  let asked = false;
  const first = () => {
    if (asked || !landscape) return;
    asked = true;
    const de = document.documentElement;
    const orient = screen.orientation as unknown as OrientationLock | undefined;
    // only phones: a desktop must not jump into full screen
    if (
      !matchMedia('(pointer: coarse)').matches ||
      !de.requestFullscreen ||
      document.fullscreenElement
    )
      return;
    de.requestFullscreen({ navigationUI: 'hide' })
      .then(() => orient?.lock?.('landscape'))
      .catch(() => {});
  };
  el.addEventListener('pointerdown', first, { capture: true });
  return () => {
    done = true;
    document.removeEventListener('visibilitychange', vis);
    el.removeEventListener('pointerdown', first, { capture: true });
    lock?.release().catch(() => {});
    if (landscape && asked) {
      (screen.orientation as unknown as OrientationLock | undefined)?.unlock?.();
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
  };
}
