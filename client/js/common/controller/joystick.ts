/**
 * `<pp-joystick>` – a virtual thumb stick (custom element with shadow DOM, Pointer Events).
 *
 * The whole element is the touch zone: the stick appears where the thumb lands (`mode="floating"`,
 * the default) or stays in the middle (`mode="fixed"`). Its value is x/y in −1 … 1 (y + = down),
 * with a small dead zone; every change fires a `stick` event ({ detail: { x, y } }).
 *
 * Attributes: `mode` (floating | fixed), `radius` (px, default 56), `label` (for screen readers).
 * Styling from outside: `--pp-stick-ring`, `--pp-stick-knob`, `--pp-stick-glow`.
 */

const CSS = `
:host { display: block; position: relative; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; overflow: hidden; }
.base { position: absolute; border-radius: 50%; transform: translate(-50%, -50%); pointer-events: none;
  border: 3px solid var(--pp-stick-ring, rgba(255, 255, 255, .35)); background: radial-gradient(circle, rgba(255, 255, 255, .08), rgba(255, 255, 255, .02));
  transition: opacity .15s; opacity: .45; }
:host([active]) .base { opacity: 1; }
.knob { position: absolute; left: 50%; top: 50%; width: 46%; height: 46%; border-radius: 50%; transform: translate(-50%, -50%);
  background: var(--pp-stick-knob, radial-gradient(circle at 35% 30%, #fff, #b9b3d6 60%, #6a5f99)); box-shadow: 0 0 14px var(--pp-stick-glow, rgba(62, 242, 255, .6)); }
.hint { position: absolute; left: 0; right: 0; bottom: 6px; text-align: center; font: 11px/1.2 system-ui, sans-serif; color: rgba(255, 255, 255, .45); pointer-events: none; }
:host([active]) .hint { opacity: 0; }
`;

export interface StickValue {
  x: number;
  y: number;
}

const DEAD = 0.12;

export class PpJoystick extends HTMLElement {
  #base: HTMLDivElement;
  #knob: HTMLDivElement;
  #hint: HTMLDivElement;
  #pointer: number | null = null;
  #origin = { x: 0, y: 0 };
  #value: StickValue = { x: 0, y: 0 };

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    this.#base = document.createElement('div');
    this.#base.className = 'base';
    this.#base.setAttribute('part', 'base');
    this.#knob = document.createElement('div');
    this.#knob.className = 'knob';
    this.#knob.setAttribute('part', 'knob');
    this.#base.append(this.#knob);
    this.#hint = document.createElement('div');
    this.#hint.className = 'hint';
    this.#hint.append(document.createElement('slot'));
    root.append(style, this.#base, this.#hint);
  }

  get radius(): number {
    const r = Number(this.getAttribute('radius'));
    return Number.isFinite(r) && r > 10 ? r : 56;
  }

  get floating(): boolean {
    return this.getAttribute('mode') !== 'fixed';
  }

  /** The current value (x/y in −1 … 1, y + = down). */
  get value(): StickValue {
    return { ...this.#value };
  }

  connectedCallback() {
    this.setAttribute('role', 'slider');
    this.setAttribute('aria-label', this.getAttribute('label') || 'Joystick');
    const d = `${this.radius * 2}px`;
    this.#base.style.width = d;
    this.#base.style.height = d;
    this.addEventListener('pointerdown', this.#down);
    this.addEventListener('pointermove', this.#move);
    this.addEventListener('pointerup', this.#up);
    this.addEventListener('pointercancel', this.#up);
    this.addEventListener('lostpointercapture', this.#up);
    // the base sits in the middle until the thumb lands (after layout)
    requestAnimationFrame(() => this.#rest());
  }

  disconnectedCallback() {
    this.removeEventListener('pointerdown', this.#down);
    this.removeEventListener('pointermove', this.#move);
    this.removeEventListener('pointerup', this.#up);
    this.removeEventListener('pointercancel', this.#up);
    this.removeEventListener('lostpointercapture', this.#up);
  }

  /** Sets the value from elsewhere (keyboard): moves the knob, fires `stick`. */
  setValue(x: number, y: number) {
    if (this.#pointer !== null) return;
    this.toggleAttribute('active', x !== 0 || y !== 0);
    this.#knobAt(x, y);
    this.#set(x, y);
  }

  #rest() {
    const r = this.getBoundingClientRect();
    this.#origin = { x: r.width / 2, y: r.height / 2 };
    this.#place();
    this.#knobAt(0, 0);
  }

  #place() {
    this.#base.style.left = `${this.#origin.x}px`;
    this.#base.style.top = `${this.#origin.y}px`;
  }

  #knobAt(x: number, y: number) {
    this.#knob.style.transform = `translate(calc(-50% + ${x * this.radius}px), calc(-50% + ${y * this.radius}px))`;
  }

  #set(x: number, y: number) {
    if (x === this.#value.x && y === this.#value.y) return;
    this.#value = { x, y };
    this.setAttribute('aria-valuetext', `${Math.round(x * 100)} ${Math.round(y * 100)}`);
    this.dispatchEvent(new CustomEvent<StickValue>('stick', { detail: { x, y }, bubbles: true }));
  }

  #down = (e: PointerEvent) => {
    if (this.#pointer !== null) return;
    e.preventDefault();
    this.#pointer = e.pointerId;
    try {
      this.setPointerCapture(e.pointerId);
    } catch {
      // synthetic events (tests) have no capture – the element still gets the moves inside it
    }
    const r = this.getBoundingClientRect();
    if (this.floating) {
      // keep the whole ring inside the zone
      const R = this.radius;
      this.#origin = {
        x: Math.max(R, Math.min(r.width - R, e.clientX - r.left)),
        y: Math.max(R, Math.min(r.height - R, e.clientY - r.top)),
      };
      this.#place();
    }
    this.setAttribute('active', '');
    this.#move(e);
  };

  #move = (e: PointerEvent) => {
    if (e.pointerId !== this.#pointer) return;
    e.preventDefault();
    const r = this.getBoundingClientRect();
    let dx = (e.clientX - r.left - this.#origin.x) / this.radius;
    let dy = (e.clientY - r.top - this.#origin.y) / this.radius;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    this.#knobAt(dx, dy);
    // dead zone: small wobbles of the thumb are 0, the rest is rescaled to 0 … 1
    const l = Math.min(1, len);
    if (l < DEAD) return this.#set(0, 0);
    const k = (l - DEAD) / (1 - DEAD) / (l || 1);
    this.#set(Math.round(dx * k * 100) / 100, Math.round(dy * k * 100) / 100);
  };

  #up = (e: PointerEvent) => {
    if (e.pointerId !== this.#pointer) return;
    this.#pointer = null;
    this.removeAttribute('active');
    if (this.floating) this.#rest();
    else this.#knobAt(0, 0);
    this.#set(0, 0);
  };
}
