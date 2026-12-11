/** Anything h() and append() accept as a child (false/null/undefined are skipped). */
export type Child = Node | string | number | boolean | null | undefined | Child[];

/** Event handlers by attribute name: onclick gets a MouseEvent, oninput an Event … */
type Handlers = {
  [K in keyof HTMLElementEventMap as `on${K}`]?: ((e: HTMLElementEventMap[K]) => void) | null;
};

/** Attributes: handlers, style (incl. --custom properties), class, html, properties and plain attributes. */
export type Attrs = Handlers & {
  style?: Record<string, string | number | null | undefined>;
  class?: string;
  html?: string;
  [key: string]: unknown;
};

/** The element type of a selector: 'canvas.x' → HTMLCanvasElement, '.panel' → HTMLDivElement. */
type TagOf<S extends string> = S extends `${infer T}.${string}`
  ? T
  : S extends `${infer T}#${string}`
    ? T
    : S;
export type ElementOf<S extends string> =
  TagOf<S> extends ''
    ? HTMLDivElement
    : TagOf<S> extends keyof HTMLElementTagNameMap
      ? HTMLElementTagNameMap[TagOf<S>]
      : HTMLElement;

/**
 * Minimal hyperscript helper: h('div.panel#id', { onclick, style, ... }, children...)
 * The attributes may be left out: h('div.row', child, child).
 */
export function h<S extends string>(
  sel: S,
  attrs?: Attrs | Child,
  ...children: Child[]
): ElementOf<S> {
  let a: Attrs = {};
  if (attrs == null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    if (attrs != null) children.unshift(attrs as Child);
  } else a = attrs;
  const m = sel.match(/^([a-z0-9-]*)/i)!;
  const el = document.createElement(m[1] || 'div') as ElementOf<S>;
  for (const part of sel.slice(m[1].length).match(/[.#][^.#]+/g) || []) {
    // "div.a b" is accepted as well (class lists passed in as strings with spaces)
    if (part[0] === '.') el.classList.add(...part.slice(1).split(/\s+/).filter(Boolean));
    else el.id = part.slice(1);
  }
  for (const [k, v] of Object.entries(a)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function')
      el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sv == null) continue;
        if (sk.startsWith('--')) el.style.setProperty(sk, String(sv));
        else (el.style as unknown as Record<string, string>)[sk] = String(sv);
      }
    } else if (k === 'class') el.className += ` ${v}`;
    else if (k === 'html') el.innerHTML = String(v);
    // DOM properties (value, checked, disabled …) are set directly, everything else as attribute
    else if (k in el && k !== 'list' && typeof v !== 'string')
      (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}

export function append<E extends Element>(el: E, children: Child[]): E {
  for (const c of (children as unknown[]).flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export function clear<E extends Element>(el: E): E {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

export const $ = <E extends Element = HTMLElement>(sel: string, root: ParentNode = document) =>
  root.querySelector<E>(sel);

export function toast(
  text: string,
  {
    icon = null,
    cls = '',
    ms = 3500,
    root = document.body,
  }: { icon?: Child; cls?: string; ms?: number; root?: HTMLElement } = {},
): HTMLElement {
  let box = document.getElementById('toasts');
  if (!box) {
    box = h('div#toasts');
    root.append(box);
  }
  const el = h(`div.toast${cls ? `.${cls}` : ''}`, icon, h('span', text));
  box.append(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
  return el;
}

/**
 * A strip that scrolls sideways also follows the mouse wheel (PCs: a wheel only scrolls up and
 * down). `page`: one whole page per wheel step – for strips that snap page by page. Strips that
 * scroll up and down themselves (landscape layouts) are left alone.
 */
export function wheelScrollsX(el: HTMLElement, { page = false } = {}) {
  let lock = 0;
  el.addEventListener(
    'wheel',
    (e) => {
      // a sideways gesture (trackpad) or a strip that scrolls vertically: the browser does it
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY) || e.ctrlKey) return;
      if (el.scrollWidth <= el.clientWidth + 1) return;
      e.preventDefault();
      if (!page) return void (el.scrollLeft += e.deltaY);
      const now = Date.now();
      if (now < lock) return;
      lock = now + 300;
      el.scrollBy({ left: Math.sign(e.deltaY) * el.clientWidth, behavior: 'smooth' });
    },
    { passive: false },
  );
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
