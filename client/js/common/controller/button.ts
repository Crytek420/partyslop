/**
 * `<pp-button>` – a big action button for game pads (custom element around a native `<button>`).
 *
 * It fires `press` on pointer down (no click delay – a camera shutter must feel instant), and on
 * Enter/Space through the native button. `held` is true while a finger is on it. A cooldown shows
 * as a ring that fills up again (`cooldown(ms)`); presses during the cooldown fire `denied`.
 *
 * Content: the slotted children (an icon). Styling: `--pp-btn-bg`, `--pp-btn-ring`, `--pp-btn-size`.
 */

const CSS = `
:host { display: inline-block; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
button { position: relative; width: var(--pp-btn-size, 120px); height: var(--pp-btn-size, 120px); border-radius: 50%; border: 0; padding: 0; cursor: pointer;
  display: flex; align-items: center; justify-content: center; color: #fff; font: inherit; touch-action: none;
  background: var(--pp-btn-bg, radial-gradient(circle at 35% 30%, #ff7a86, #e0182f 55%, #8a0718));
  box-shadow: 0 0 0 5px rgba(0, 0, 0, .55), 0 6px 0 rgba(0, 0, 0, .45); transition: transform .06s, filter .2s; }
button:focus-visible { outline: 3px solid #ffe14d; outline-offset: 4px; }
:host([held]) button { transform: translateY(4px) scale(.96); box-shadow: 0 0 0 5px rgba(0, 0, 0, .55), 0 2px 0 rgba(0, 0, 0, .45); }
:host([cooling]) button { filter: grayscale(.85) brightness(.7); }
.ring { position: absolute; inset: -9px; border-radius: 50%; pointer-events: none;
  background: conic-gradient(var(--pp-btn-ring, #ffe14d) calc(var(--charge, 1) * 360deg), rgba(255, 255, 255, .12) 0);
  -webkit-mask: radial-gradient(circle, transparent 62%, #000 63%); mask: radial-gradient(circle, transparent 62%, #000 63%); }
:host(:not([cooling])) .ring { animation: ready 1.2s ease-in-out infinite; }
@keyframes ready { 50% { filter: drop-shadow(0 0 8px var(--pp-btn-ring, #ffe14d)); } }
.label { pointer-events: none; display: flex; align-items: center; justify-content: center; }
`;

export class PpButton extends HTMLElement {
  #btn: HTMLButtonElement;
  #ring: HTMLDivElement;
  #pointer: number | null = null;
  #coolUntil = 0;
  #coolMs = 1;
  #raf = 0;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open', delegatesFocus: true });
    const style = document.createElement('style');
    style.textContent = CSS;
    this.#btn = document.createElement('button');
    this.#btn.type = 'button';
    this.#btn.setAttribute('part', 'button');
    this.#ring = document.createElement('div');
    this.#ring.className = 'ring';
    const label = document.createElement('span');
    label.className = 'label';
    label.append(document.createElement('slot'));
    this.#btn.append(this.#ring, label);
    root.append(style, this.#btn);
  }

  get held(): boolean {
    return this.hasAttribute('held');
  }

  /** No cooldown running. */
  get ready(): boolean {
    return performance.now() >= this.#coolUntil;
  }

  connectedCallback() {
    this.#btn.setAttribute('aria-label', this.getAttribute('label') || '');
    this.#btn.addEventListener('pointerdown', this.#down);
    this.#btn.addEventListener('pointerup', this.#up);
    this.#btn.addEventListener('pointercancel', this.#up);
    this.#btn.addEventListener('lostpointercapture', this.#up);
    this.#btn.addEventListener('click', this.#click);
    this.#btn.addEventListener('contextmenu', this.#noMenu);
  }

  disconnectedCallback() {
    cancelAnimationFrame(this.#raf);
    this.#btn.removeEventListener('pointerdown', this.#down);
    this.#btn.removeEventListener('pointerup', this.#up);
    this.#btn.removeEventListener('pointercancel', this.#up);
    this.#btn.removeEventListener('lostpointercapture', this.#up);
    this.#btn.removeEventListener('click', this.#click);
    this.#btn.removeEventListener('contextmenu', this.#noMenu);
  }

  /** Presses the button from code (keyboard shortcut of the pad). */
  press() {
    if (this.hasAttribute('disabled')) return;
    if (!this.ready) {
      this.dispatchEvent(new CustomEvent('denied', { bubbles: true }));
      return;
    }
    this.dispatchEvent(new CustomEvent('press', { bubbles: true }));
  }

  /** Starts a cooldown of `ms` (from now): the ring fills up again, `ready` turns true at the end. */
  cooldown(ms: number) {
    this.#coolMs = Math.max(1, ms);
    this.#coolUntil = performance.now() + ms;
    this.toggleAttribute('cooling', ms > 0);
    cancelAnimationFrame(this.#raf);
    const loop = () => {
      const left = this.#coolUntil - performance.now();
      this.style.setProperty('--charge', String(Math.max(0, Math.min(1, 1 - left / this.#coolMs))));
      if (left > 0) this.#raf = requestAnimationFrame(loop);
      else {
        this.removeAttribute('cooling');
        this.dispatchEvent(new CustomEvent('ready', { bubbles: true }));
      }
    };
    loop();
  }

  #down = (e: PointerEvent) => {
    e.preventDefault();
    if (this.#pointer !== null) return;
    this.#pointer = e.pointerId;
    try {
      this.#btn.setPointerCapture(e.pointerId);
    } catch {
      // synthetic events
    }
    this.setAttribute('held', '');
    this.dispatchEvent(new CustomEvent('hold', { detail: true, bubbles: true }));
    this.press();
  };

  #up = (e: PointerEvent) => {
    if (e.pointerId !== this.#pointer) return;
    this.#pointer = null;
    this.removeAttribute('held');
    this.dispatchEvent(new CustomEvent('hold', { detail: false, bubbles: true }));
  };

  /** Enter/Space on the focused native button (pointer presses were handled on pointerdown). */
  #click = (e: MouseEvent) => {
    if (e.detail === 0) this.press();
  };

  #noMenu = (e: Event) => e.preventDefault();
}
