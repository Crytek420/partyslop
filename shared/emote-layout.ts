// Where an emote pops up on the TV: somewhere random where it hides nothing the screen needs to
// show, and away from the emotes already there – they only overlap once there is no free room.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where emotes may go: the whole screen between the top and the bottom bar (fractions), minus
 *  what must stay visible. */
export const EMOTE_SCREEN: Rect = { x: 0.01, y: 0.1, w: 0.98, h: 0.8 };

/** Random spots tried per size; the best one wins. */
const TRIES = 80;

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

export interface PlaceOpts {
  /** emotes shown right now – keep away from them */
  taken?: Rect[];
  /** what must stay visible – never covered */
  avoid?: Rect[];
  /** no room at full size: try half the size, but not below this edge length */
  minSide?: number;
  rand?: () => number;
}

/**
 * A square of edge `side` inside one of `areas` (shrunk to fit a small area), never over `avoid`,
 * placed where it overlaps `taken` the least; among equally good spots: full size first, then the
 * one furthest from the others (emotes spread out). No room even at half size: null.
 */
export function placeEmote(areas: Rect[], side: number, opts: PlaceOpts = {}): Rect | null {
  const minSide = Math.min(side, opts.minSide ?? side);
  for (let s = side; s >= minSide; s /= 2) {
    const spot = bestSpot(areas, s, opts);
    if (spot) return spot;
    if (s === minSide) break;
    if (s / 2 < minSide) s = minSide * 2;
  }
  return null;
}

/** A coordinate for an emote of edge s in [start, start + len]: random, or at an edge (half the time). */
function coord(start: number, len: number, s: number, edges: number[], rand: () => number) {
  const max = start + len - s;
  if (edges.length && rand() < 0.5) {
    const e = edges[Math.floor(rand() * edges.length)];
    // right of / below the edge, or left of / above it
    const v = rand() < 0.5 ? e : e - s;
    if (v >= start && v <= max) return v;
  }
  return start + rand() * (max - start);
}

function bestSpot(areas: Rect[], side: number, opts: PlaceOpts): Rect | null {
  const { taken = [], avoid = [], rand = Math.random } = opts;
  const usable = areas.filter((a) => a.w >= 1 && a.h >= 1);
  if (!usable.length || side <= 0) return null;
  // bigger areas get more of the tries
  const weights = usable.map((a) => a.w * a.h);
  const total = weights.reduce((s, w) => s + w, 0);
  // half the spots snap to an edge of something – narrow gaps (next to a board) are found too
  const xEdges = [...avoid, ...taken].flatMap((v) => [v.x, v.x + v.w]);
  const yEdges = [...avoid, ...taken].flatMap((v) => [v.y, v.y + v.h]);
  let best: { r: Rect; covered: number; shrunk: number; gap: number } | null = null;
  for (let i = 0; i < TRIES; i++) {
    let pick = rand() * total;
    let a = usable[usable.length - 1];
    for (let j = 0; j < usable.length; j++) {
      pick -= weights[j];
      if (pick < 0) {
        a = usable[j];
        break;
      }
    }
    const s = Math.min(side, a.w, a.h);
    const r = {
      x: coord(a.x, a.w, s, xEdges, rand),
      y: coord(a.y, a.h, s, yEdges, rand),
      w: s,
      h: s,
    };
    if (avoid.some((v) => overlap(r, v) > 0)) continue;
    // share of the emote covered by others (rounded: tiny touches don't count)
    const covered =
      Math.round((taken.reduce((sum, t) => sum + overlap(r, t), 0) / (s * s)) * 20) / 20;
    const shrunk = side - s;
    let gap = Infinity;
    for (const t of taken) {
      const dx = r.x + s / 2 - (t.x + t.w / 2);
      const dy = r.y + s / 2 - (t.y + t.h / 2);
      gap = Math.min(gap, Math.hypot(dx, dy));
    }
    if (
      !best ||
      covered < best.covered ||
      (covered === best.covered &&
        (shrunk < best.shrunk || (shrunk === best.shrunk && gap > best.gap)))
    )
      best = { r, covered, shrunk, gap };
  }
  return best?.r ?? null;
}
