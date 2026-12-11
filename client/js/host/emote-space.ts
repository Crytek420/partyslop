// Where emotes may pop up on a TV screen (shared/emote-layout.ts does the placing) – used by the
// TV and, with &emotes=1, by the preview and the demo viewer to show it.
import { EMOTE_SCREEN, placeEmote, type Rect } from '/shared/emote-layout.js';
import type { EmoteSize } from '/shared/protocol.js';

/** emote height on the TV per size (vh): S, and 2× / 4× – just as many more pixels as they have */
export const EMOTE_VH: Record<EmoteSize, number> = { S: 7, M: 14, L: 28 };

const px = (r: Rect, W: number, H: number): Rect => ({
  x: r.x * W,
  y: r.y * H,
  w: r.w * W,
  h: r.h * H,
});

/** Draws its own background or border (not just a layout box). */
function paints(el: Element): boolean {
  const s = getComputedStyle(el);
  if (s.visibility === 'hidden' || s.opacity === '0') return false;
  if (s.backgroundImage !== 'none') return true;
  if (!/^rgba\(.*,\s*0\)$|^transparent$/.test(s.backgroundColor)) return true;
  return parseFloat(s.borderTopWidth) > 0 && !/,\s*0\)$/.test(s.borderTopColor);
}

/** Kept free on every screen, though it has no text of its own everywhere. */
const ALWAYS_KEEP = '.rules';

const CONTENT_TAGS = new Set(['IMG', 'CANVAS', 'SVG', 'VIDEO', 'IFRAME', 'INPUT', 'BUTTON']);

/**
 * Everything on screen that shows something – texts, pictures, canvases, buttons – as rects: emotes
 * pop up only into the empty space around them (backgrounds, margins, the empty felt of a table).
 */
export function contentRects(root: Element = document.body): Rect[] {
  const out: Rect[] = [];
  const add = (r: DOMRect) => {
    if (r.width > 0 && r.height > 0) out.push({ x: r.left, y: r.top, w: r.width, h: r.height });
  };
  const range = document.createRange();
  const W = window.innerWidth;
  const H = window.innerHeight;
  const walk = (el: Element) => {
    if (el.id === 'emote-layer' || el.classList.contains('emote-debug')) return;
    if (CONTENT_TAGS.has(el.tagName.toUpperCase())) {
      const style = getComputedStyle(el);
      if (style.visibility !== 'hidden' && style.opacity !== '0') add(el.getBoundingClientRect());
      return;
    }
    // small boxes that paint something (rows, cards, chips, tiles, bars) count as one piece of
    // content; big ones (panels, the felt of a table, a stage) leave their empty space to emotes
    const r = el.getBoundingClientRect();
    if (r.width && r.height && r.height < H * 0.3 && r.width < W * 0.9 && paints(el)) {
      add(r);
      return;
    }
    for (const n of el.childNodes) {
      if (n.nodeType === Node.ELEMENT_NODE) walk(n as Element);
      else if (n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) {
        range.selectNodeContents(n);
        if (getComputedStyle(el).visibility !== 'hidden') add(range.getBoundingClientRect());
      }
    }
  };
  walk(root);
  // the rules of every game's intro (their numbers are list markers – no text of their own)
  for (const el of root.querySelectorAll(ALWAYS_KEEP)) add(el.getBoundingClientRect());
  return out;
}

/**
 * The free space for emotes: the whole screen between the top and bottom bar, minus what must stay
 * visible – everything showing content (contentRects) and what the screen adds (emoteKeepOut).
 */
export function emoteSpace(screen: { emoteKeepOut?(): Element[] } | null | undefined): {
  areas: Rect[];
  avoid: Rect[];
} {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const pad = H * 0.01;
  // what shows content, plus what the screen names on top (big drawn things: boards, figures)
  const rects = contentRects();
  for (const el of screen?.emoteKeepOut?.() ?? []) {
    const r = el.getBoundingClientRect();
    rects.push({ x: r.left, y: r.top, w: r.width, h: r.height });
  }
  const avoid = rects
    .filter((r) => r.w > 0 && r.h > 0)
    .map((r) => ({ x: r.x - pad, y: r.y - pad, w: r.w + 2 * pad, h: r.h + 2 * pad }));
  return { areas: [px(EMOTE_SCREEN, W, H)], avoid };
}

/** A spot for an emote of this size – smaller (down to S) in tight gaps; null: no room. */
export function emoteSpot(
  screen: { emoteKeepOut?(): Element[] } | null | undefined,
  size: EmoteSize,
  taken: Rect[],
): Rect | null {
  const { areas, avoid } = emoteSpace(screen);
  const vh = window.innerHeight / 100;
  return placeEmote(areas, EMOTE_VH[size] * vh, { taken, avoid, minSide: EMOTE_VH.S * vh });
}

/** Debug view (&emotes=1): what is kept free (red) and where a burst of emotes would land. */
export function showEmoteSpace(screen: { emoteKeepOut?(): Element[] } | null | undefined) {
  document.querySelectorAll('.emote-debug').forEach((e) => e.remove());
  const box = (r: Rect, css: string, text = '') => {
    const el = document.createElement('div');
    el.className = 'emote-debug';
    el.textContent = text;
    el.style.cssText =
      `position:fixed;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;z-index:999;` +
      `pointer-events:none;font:bold 14px monospace;color:#fff;${css}`;
    document.body.append(el);
  };
  const { areas, avoid } = emoteSpace(screen);
  for (const a of areas) box(a, 'outline:3px dashed #40d0ff');
  for (const v of avoid) box(v, 'outline:1px solid #ff3050;background:rgba(255,48,80,.18)');
  const taken: Rect[] = [];
  for (const size of ['L', 'M', 'M', 'S', 'S', 'S', 'S', 'S', 'S', 'S'] as EmoteSize[]) {
    const r = emoteSpot(screen, size, taken);
    if (!r) continue;
    taken.push(r);
    box(r, 'background:rgba(255,210,63,.55);outline:2px solid #ffd23f', size);
  }
}
