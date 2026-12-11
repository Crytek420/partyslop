import { h, clear } from './dom.js';

/** "<rank><suit>", e.g. "14H" (Ass), "0J" (Joker) */
export type Card = string;

/**
 * Pixel playing cards (see server/cards.ts for the card ids "<rank><suit>").
 * cardEl('14H') → DOM card; handEl() → a fanned, tappable hand; cardDrag() → drag & drop on top.
 */
const RANK_LABEL: Record<number, string> = { 11: 'B', 12: 'D', 13: 'K', 14: 'A', 0: '★' };
const SUIT_PIX: Record<string, string[]> = {
  S: ['...#...', '..###..', '.#####.', '#######', '#######', '...#...', '..###..'],
  H: ['.##.##.', '#######', '#######', '#######', '.#####.', '..###..', '...#...'],
  D: ['...#...', '..###..', '.#####.', '#######', '.#####.', '..###..', '...#...'],
  C: ['..###..', '..###..', '##.#.##', '#######', '##.#.##', '...#...', '..###..'],
  J: ['#..#..#', '.#.#.#.', '..###..', '#######', '..###..', '.#.#.#.', '#..#..#'],
};
export const SUIT_NAME: Record<string, string> = { S: 'Pik', H: 'Herz', D: 'Karo', C: 'Kreuz' };
const RED = '#e8323c';
const BLACK = '#1a1033';

export const rankOf = (c: Card) => parseInt(c, 10);
export const suitOf = (c: Card) => c.slice(-1);
export const isRed = (c: Card) => suitOf(c) === 'H' || suitOf(c) === 'D';
export const rankLabel = (c: Card) => RANK_LABEL[rankOf(c)] ?? String(rankOf(c));

const suitCache = new Map<string, string>();
/** Data URL of a 7×7 pixel suit symbol. */
export function suitUrl(suit: string, color = suit === 'H' || suit === 'D' ? RED : BLACK): string {
  const key = `${suit}${color}`;
  if (suitCache.has(key)) return suitCache.get(key)!;
  const c = document.createElement('canvas');
  c.width = 7;
  c.height = 7;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = color;
  (SUIT_PIX[suit] || SUIT_PIX.J).forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '#') ctx.fillRect(x, y, 1, 1);
    }),
  );
  const url = c.toDataURL();
  suitCache.set(key, url);
  return url;
}

export const suitImg = (suit: string, size = 16, cls = '') =>
  h(`img.px.suit${cls ? `.${cls}` : ''}`, {
    src: suitUrl(suit),
    width: size,
    height: size,
    alt: SUIT_NAME[suit] || suit,
    draggable: 'false',
  });

/**
 * One card. Options: faceDown, cls (extra classes, e.g. 'selected'), w (CSS width), onclick.
 * The size is controlled with the CSS variable --cw (card width).
 */
export interface CardOptions {
  faceDown?: boolean;
  cls?: string;
  /** CSS width */
  w?: string | null;
  onclick?: (() => void) | null;
  title?: string;
}

export function cardEl(
  card: Card | null,
  { faceDown = false, cls = '', w = null, onclick = null, title = '' }: CardOptions = {},
): HTMLDivElement {
  const style: Record<string, string> = w ? { '--cw': w } : {};
  if (faceDown || !card) return h(`div.pcard.back${cls ? `.${cls}` : ''}`, { style, onclick });
  const s = suitOf(card);
  const label = rankLabel(card);
  return h(
    `div.pcard${isRed(card) ? '.red' : ''}${cls ? `.${cls}` : ''}`,
    { style, onclick, title, 'data-card': card },
    h('div.pc-corner', h('span', label), suitImg(s, 10)),
    h('img.px.pc-suit', { src: suitUrl(s), alt: '', draggable: 'false' }),
    h('div.pc-corner.bottom', h('span', label), suitImg(s, 10)),
  );
}

/**
 * A hand of cards, overlapping like a fan.
 * opts: selected (Set), dim (Set of cards that cannot be played), onTap(card), w (card width)
 */
export interface HandOptions {
  selected?: Set<Card>;
  /** cards that cannot be played */
  dim?: Set<Card>;
  onTap?: ((card: Card) => void) | null;
  w?: string | null;
  cls?: string;
}

export function handEl(
  cards: Card[],
  { selected = new Set(), dim = new Set(), onTap = null, w = null, cls = '' }: HandOptions = {},
): HTMLDivElement {
  const el = h(`div.phand${cls ? `.${cls}` : ''}`, {
    style: { '--n': String(cards.length), ...(w ? { '--cw': w } : {}) },
  });
  for (const c of cards) {
    // cards that are being dragged (or were just dropped and wait for the server) stay hidden
    const k = [
      selected.has(c) ? 'selected' : '',
      dim.has(c) ? 'dim' : '',
      lifted.has(c) ? 'lifted' : '',
    ]
      .filter(Boolean)
      .join('.');
    el.append(cardEl(c, { cls: k, onclick: onTap ? () => onTap(c) : null }));
  }
  return el;
}

/** A face-down pile with a count. */
export function pileEl(
  count: number,
  { label = null, w = null }: { label?: string | null; w?: string | null } = {},
): HTMLDivElement {
  const el = h('div.ppile', { style: w ? { '--cw': w } : {} });
  for (let i = 0; i < Math.min(4, Math.ceil(count / 6)); i++)
    el.append(cardEl(null, { faceDown: true, cls: 'stacked' }));
  if (!count) el.append(h('div.pcard.empty'));
  el.append(h('div.ppile-n', label ?? String(count)));
  return el;
}

export function redrawHand(container: HTMLElement, cards: Card[], opts?: HandOptions) {
  clear(container).append(handEl(cards, opts));
}

/* ================================================================ drag & drop */

/**
 * Whether a drop zone takes the dragged cards: false = no, true = yes,
 * 'warn' = allowed but marked red (e.g. an illegal move when cheating is on).
 */
export type DropVerdict = boolean | 'warn';

export interface Drop {
  /** the zone's data-drop value */
  zone: string;
  cards: Card[];
  el: HTMLElement;
  verdict: DropVerdict;
}

export interface DragOptions {
  /** Which cards can be picked up (CSS selector, matched inside root). Default: cards of a hand. */
  from?: string;
  canDrag?: (card: Card) => boolean;
  /** The cards that move together when `card` is picked up, e.g. all selected ones (default: just it). */
  group?: (card: Card) => Card[];
  /** Asked for the elements with a data-drop attribute inside root. */
  accepts: (zone: string, cards: Card[]) => DropVerdict;
  onDrop: (drop: Drop) => void;
  /** haptic feedback, e.g. api.vibrate */
  vibrate?: (pattern: number | number[]) => void;
}

export interface CardDrag {
  readonly dragging: boolean;
  /** Re-marks zones and hidden cards – call after redrawing (a drag may be running). */
  refresh(): void;
  cancel(): void;
  destroy(): void;
}

/** Cards hidden in the hand while dragged, or after a drop until the server's update removes them. */
const lifted = new Set<Card>();
const DRAG_PX = 8;
const HOLD_MS = 260;
/** touch: the dragged card floats above the finger so it stays visible */
const LIFT_PX = 34;
const SETTLE_MS = 160;
/** a dropped card stays hidden this long at most (the server may refuse the move) */
const PENDING_MS = 1500;
const ZONE_CLS = ['drop-ok', 'drop-warn', 'drop-hover'];

interface Dragging {
  cards: Card[];
  ghost: HTMLElement;
  /** grab point relative to the card's top left */
  gx: number;
  gy: number;
  w: number;
  hgt: number;
  x: number;
  y: number;
  tilt: number;
  zone: HTMLElement | null;
  verdict: DropVerdict;
}

interface Press {
  id: number;
  card: Card;
  el: HTMLElement;
  touch: boolean;
  x0: number;
  y0: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  drag: Dragging | null;
}

/**
 * Drag & drop for cards – touch and mouse (pointer events), e.g. from the hand onto the table.
 * Drop zones are elements inside root with a data-drop="<zone>" attribute. Nested zones are tried
 * innermost first, so a card falls through to the outer zone when the inner one refuses it.
 *
 * Touch: a drag starts with an upward swipe or by holding the card for a moment; a sideways swipe
 * still scrolls the hand. Taps (handEl's onTap) keep working, so tap-to-select stays as fallback.
 * While dragging, root has the class .pdragging and zones get .drop-ok / .drop-warn, plus
 * .drop-hover for the one under the card. Since the hand and zones are usually rebuilt on every
 * update, the controller is created once per screen on a stable root; call refresh() after redraws.
 */
export function cardDrag(root: HTMLElement, opts: DragOptions): CardDrag {
  const {
    from = '.phand .pcard[data-card]',
    canDrag = () => true,
    group = (c: Card) => [c],
    accepts,
    onDrop,
    vibrate = () => {},
  } = opts;
  let press: Press | null = null;
  let noClickUntil = 0;
  let pendingTimer: ReturnType<typeof setTimeout> | undefined;

  const topLeft = (d: Dragging) => [d.x - d.gx, d.y - d.gy] as const;
  const place = (d: Dragging) => {
    const [x, y] = topLeft(d);
    d.ghost.style.transform = `translate(${x}px, ${y}px) rotate(${d.tilt.toFixed(1)}deg) scale(1.08)`;
  };

  /** The innermost zone under the card's center that takes the cards. */
  function zoneAt(d: Dragging): [HTMLElement | null, DropVerdict] {
    const [x, y] = topLeft(d);
    let el =
      document.elementFromPoint(x + d.w / 2, y + d.hgt / 2)?.closest<HTMLElement>('[data-drop]') ??
      null;
    for (
      ;
      el && root.contains(el);
      el = el.parentElement?.closest<HTMLElement>('[data-drop]') ?? null
    ) {
      const v = accepts(el.dataset.drop!, d.cards);
      if (v) return [el, v];
    }
    return [null, false];
  }

  function mark() {
    const d = press?.drag;
    for (const z of root.querySelectorAll<HTMLElement>('[data-drop]')) {
      if (!d) {
        z.classList.remove(...ZONE_CLS);
        continue;
      }
      const v = accepts(z.dataset.drop!, d.cards);
      z.classList.toggle('drop-ok', v === true);
      z.classList.toggle('drop-warn', v === 'warn');
      z.classList.toggle(
        'drop-hover',
        z === d.zone || (!!d.zone && z.dataset.drop === d.zone.dataset.drop),
      );
    }
    for (const c of root.querySelectorAll<HTMLElement>(from))
      c.classList.toggle('lifted', lifted.has(c.dataset.card!));
  }

  function start() {
    const p = press!;
    clearTimeout(p.timer);
    const cards = [p.card, ...group(p.card).filter((c) => c !== p.card)];
    const r = p.el.getBoundingClientRect();
    const w = `${p.el.offsetWidth}px`;
    const ghost = h(
      'div.pdrag',
      { style: { '--cw': w } },
      cards.map((c, i) => cardEl(c, { cls: i ? 'pdrag-more' : '', w })),
    );
    p.drag = {
      cards,
      ghost,
      gx: p.x0 - r.left,
      gy: p.y0 - r.top + (p.touch ? LIFT_PX : 0),
      w: r.width,
      hgt: r.height,
      x: p.x0,
      y: p.y0,
      tilt: 0,
      zone: null,
      verdict: false,
    };
    clearTimeout(pendingTimer);
    lifted.clear();
    for (const c of cards) lifted.add(c);
    document.body.append(ghost);
    place(p.drag);
    root.classList.add('pdragging');
    vibrate(8);
    mark();
  }

  function move(x: number, y: number) {
    const d = press!.drag!;
    d.tilt = Math.max(-10, Math.min(10, d.tilt * 0.7 + (x - d.x) * 0.6));
    d.x = x;
    d.y = y;
    place(d);
    const [zone, verdict] = zoneAt(d);
    if (zone !== d.zone || verdict !== d.verdict) {
      d.zone = zone;
      d.verdict = verdict;
      if (zone) vibrate(verdict === 'warn' ? [6, 30, 6] : 6);
      mark();
    }
  }

  /** Lets the ghost fly to a spot (scaled to its width) and disappear. */
  function settle(ghost: HTMLElement, to: DOMRect | null, fade: boolean) {
    ghost.classList.add('settle');
    if (to) {
      const s =
        to.width / ((ghost.firstElementChild as HTMLElement | null)?.offsetWidth || to.width);
      ghost.style.transform = `translate(${to.left}px, ${to.top}px) scale(${s.toFixed(3)})`;
    }
    if (fade || !to) ghost.style.opacity = '0';
    setTimeout(() => ghost.remove(), SETTLE_MS + 30);
  }

  function finish(commit: boolean) {
    const p = press;
    if (!p) return;
    press = null;
    clearTimeout(p.timer);
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', onCancel);
    removeEventListener('keydown', onKey);
    const d = p.drag;
    if (!d) return;
    noClickUntil = Date.now() + 350;
    root.classList.remove('pdragging');
    const [zone, verdict] = commit ? zoneAt(d) : [null, false];
    if (zone) {
      // land on the zone's first card (e.g. the attack card that gets beaten), else its center
      const card = zone.matches('.pcard') ? zone : zone.querySelector('.pcard');
      const zr = (card ?? zone).getBoundingClientRect();
      settle(
        d.ghost,
        card
          ? new DOMRect(zr.left + zr.width * 0.15, zr.top + zr.height * 0.15, zr.width, zr.height)
          : new DOMRect(
              zr.left + (zr.width - d.w) / 2,
              zr.top + (zr.height - d.hgt) / 2,
              d.w,
              d.hgt,
            ),
        true,
      );
      vibrate(15);
      pendingTimer = setTimeout(() => {
        lifted.clear();
        mark();
      }, PENDING_MS);
    } else {
      for (const c of d.cards) lifted.delete(c);
      const back = [...root.querySelectorAll<HTMLElement>(from)].find(
        (c) => c.dataset.card === p.card,
      );
      settle(d.ghost, back?.getBoundingClientRect() ?? null, false);
    }
    mark();
    if (zone) onDrop({ zone: zone.dataset.drop!, cards: d.cards, el: zone, verdict });
  }

  function onDown(e: PointerEvent) {
    if (press || !e.isPrimary || e.button !== 0) return;
    const el = (e.target as Element).closest<HTMLElement>(from);
    if (!el || !root.contains(el) || !canDrag(el.dataset.card!)) return;
    const touch = e.pointerType !== 'mouse';
    if (!touch) e.preventDefault(); // no text selection
    press = {
      id: e.pointerId,
      card: el.dataset.card!,
      el,
      touch,
      x0: e.clientX,
      y0: e.clientY,
      timer: undefined,
      drag: null,
    };
    // holding the card picks it up, too (then it can be dragged in any direction)
    if (touch)
      press.timer = setTimeout(() => {
        if (press && !press.drag) start();
      }, HOLD_MS);
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onCancel);
    addEventListener('keydown', onKey);
  }

  function onMove(e: PointerEvent) {
    if (!press || e.pointerId !== press.id) return;
    if (!press.drag) {
      const dx = e.clientX - press.x0;
      const dy = e.clientY - press.y0;
      if (Math.hypot(dx, dy) < DRAG_PX) return;
      // a sideways swipe scrolls the hand
      if (press.touch && Math.abs(dx) > Math.abs(dy)) return finish(false);
      start();
    }
    move(e.clientX, e.clientY);
  }
  const onUp = (e: PointerEvent) => {
    if (press?.id === e.pointerId) finish(true);
  };
  const onCancel = (e: PointerEvent) => {
    if (press?.id === e.pointerId) finish(false);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') finish(false);
  };
  // registered up front and non-passive, so it can stop the page from scrolling during a drag
  const onTouchMove = (e: TouchEvent) => {
    if (press?.drag && e.cancelable) e.preventDefault();
  };
  // the click that follows a drag must not tap anything
  const onClick = (e: MouseEvent) => {
    if (Date.now() < noClickUntil) {
      e.stopPropagation();
      e.preventDefault();
    }
  };
  // long press on Android opens a context menu
  const onMenu = (e: Event) => {
    if ((e.target as Element).closest?.(from)) e.preventDefault();
  };

  root.addEventListener('pointerdown', onDown);
  root.addEventListener('touchmove', onTouchMove, { passive: false });
  root.addEventListener('contextmenu', onMenu);
  addEventListener('click', onClick, true);

  return {
    get dragging() {
      return !!press?.drag;
    },
    refresh: mark,
    cancel: () => finish(false),
    destroy() {
      finish(false);
      clearTimeout(pendingTimer);
      lifted.clear();
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('touchmove', onTouchMove);
      root.removeEventListener('contextmenu', onMenu);
      removeEventListener('click', onClick, true);
    },
  };
}
