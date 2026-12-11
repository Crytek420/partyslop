/**
 * Pixel-art drawing toolkit for the built-in shop items (shared/items.ts, shared/items-fun.ts).
 * Items are painted on character grids ('.' = transparent); every character is one art pixel.
 */
import type { PixelArt } from './items.ts';

/** Pixel rows mirrored left ↔ right (a front view seen from behind). */
export const mirrorRows = (rows: string[]): string[] => rows.map((r) => [...r].reverse().join(''));

export type Grid = string[][];
export type Pt = [number, number];
export const grid = (w: number, h: number, ch = '.'): Grid =>
  Array.from({ length: h }, () => Array<string>(w).fill(ch));
export const toRows = (g: Grid) => g.map((r) => r.join(''));
export const at = (g: Grid, x: number, y: number) => g[y]?.[x] ?? '.';
export const put = (g: Grid, x: number, y: number, ch: string) => {
  x = Math.round(x);
  y = Math.round(y);
  if (g[y] && x >= 0 && x < g[y].length) g[y][x] = ch;
};
export const rect = (g: Grid, x: number, y: number, w: number, h: number, ch: string) => {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) put(g, xx, yy, ch);
};
export const hline = (g: Grid, x0: number, x1: number, y: number, ch: string) => {
  for (let x = x0; x <= x1; x++) put(g, x, y, ch);
};
export const vline = (g: Grid, x: number, y0: number, y1: number, ch: string) => {
  for (let y = y0; y <= y1; y++) put(g, x, y, ch);
};
/** Fills an ellipse (pixel centres inside). `only`: paint only over these characters. */
export const ellipse = (
  g: Grid,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  ch: string,
  only?: string,
) => {
  for (let y = Math.floor(cy - ry - 1); y <= cy + ry + 1; y++) {
    for (let x = Math.floor(cx - rx - 1); x <= cx + rx + 1; x++) {
      if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 > 1) continue;
      if (only && !only.includes(at(g, x, y))) continue;
      put(g, x, y, ch);
    }
  }
};
export const disk = (g: Grid, cx: number, cy: number, r: number, ch: string, only?: string) =>
  ellipse(g, cx, cy, r, r, ch, only);
/** A line, `thick` pixels wide. */
export const line = (
  g: Grid,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  ch: string,
  thick = 1,
) => {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const y = y0 + ((y1 - y0) * i) / n;
    if (thick <= 1) put(g, Math.floor(x), Math.floor(y), ch);
    else
      rect(g, Math.floor(x - thick / 2 + 0.5), Math.floor(y - thick / 2 + 0.5), thick, thick, ch);
  }
};
/** Fills a polygon (even-odd, pixel centres). */
export const poly = (g: Grid, pts: Pt[], ch: string, only?: string) => {
  const ys = pts.map((p) => p[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    const cy = y + 0.5;
    const xs: number[] = [];
    pts.forEach(([ax, ay], i) => {
      const [bx, by] = pts[(i + 1) % pts.length];
      if ((ay <= cy && by > cy) || (by <= cy && ay > cy))
        xs.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
    });
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      for (let x = Math.ceil(xs[i] - 0.5); x + 0.5 <= xs[i + 1]; x++)
        if (!only || only.includes(at(g, x, y))) put(g, x, y, ch);
    }
  }
};
/** Changes every pixel f returns a character for. */
export const map = (
  g: Grid,
  f: (ch: string, x: number, y: number) => string | null | undefined | false,
) => {
  const src = g.map((r) => [...r]);
  src.forEach((row, y) =>
    row.forEach((ch, x) => {
      const to = f(ch, x, y);
      if (to) g[y][x] = to;
    }),
  );
};
/** Deterministic noise 0…1 for textures. */
export const noise = (x: number, y: number, seed = 0) => {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 982451653)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
/** Point on a quadratic Bézier curve. */
export const bez = (a: Pt, b: Pt, c: Pt, t: number): Pt => [
  (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * b[0] + t * t * c[0],
  (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * b[1] + t * t * c[1],
];
/** A tapering horn / strand along a Bézier curve: disks from radius r0 to r1. */
export const tube = (
  g: Grid,
  a: Pt,
  b: Pt,
  c: Pt,
  r0: number,
  r1: number,
  ch: string,
  steps = 40,
) => {
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const [x, y] = bez(a, b, c, t);
    disk(g, x, y, r0 + (r1 - r0) * t, ch);
  }
};
/** Copies the left half onto the right half (mirrored). */
export const symmetric = (g: Grid) => {
  const w = g[0].length;
  for (const row of g) for (let x = 0; x < w / 2; x++) row[w - 1 - x] = row[x];
};
/** Pixels of `ch` whose neighbour (dx, dy) is not one of `fam` become `to`. */
export const rim = (g: Grid, ch: string, fam: string, dx: number, dy: number, to: string) =>
  map(g, (c, x, y) => c === ch && !fam.includes(at(g, x + dx, y + dy)) && to);
export const P = (
  rows: string[],
  colors: Record<string, string>,
  more: Partial<PixelArt> = {},
): PixelArt => ({ rows, colors, ...more });

export interface Head {
  x: number;
  y: number;
}
/**
 * Hair item art: the painter runs twice – front (`back` false, the face stays free) and back (the
 * hair covers the back of the head; mirrored afterwards, so both are painted as seen from the
 * front). `h` is the head's top-left corner in the grid.
 */
export const hair = (
  w: number,
  above: number,
  rows: number,
  paint: (g: Grid, back: boolean, h: Head) => void,
) => {
  const h: Head = { x: (w - 40) / 2, y: above };
  const front = grid(w, above + rows);
  paint(front, false, h);
  const back = grid(w, above + rows);
  paint(back, true, h);
  return { rows: toRows(front), back: mirrorRows(toRows(back)), sink: rows };
};
/** Clears the face from head row `top` down, `inset` pixels in from the sides, rounded on top. */
export const faceWindow = (g: Grid, h: Head, top: number, inset: number, bottom = 99) => {
  for (let y = h.y + top; y < Math.min(g.length, h.y + bottom); y++) {
    const r = y - h.y - top;
    const extra = r === 0 ? 4 : r === 1 ? 2 : r === 2 ? 1 : 0;
    hline(g, h.x + inset + extra, h.x + 39 - inset - extra, y, '.');
  }
};
/** Wavy dark strand lines in the hair (every `period` columns). */
export const strands = (g: Grid, base: string, dark: string, period: number, wave = 5, from = 0) =>
  map(
    g,
    (c, x, y) =>
      c === base &&
      y >= from &&
      (((x + Math.round(Math.sin(y / wave) * 1.6)) % period) + period) % period === 0 &&
      dark,
  );
/** A light shine arc: between two ellipses round (cx, cy), upper half only. */
export const shine = (
  g: Grid,
  base: string,
  light: string,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  thick = 2,
  x0 = -99,
  x1 = 999,
) =>
  map(g, (c, x, y) => {
    if (c !== base || y > cy || x < x0 || x > x1) return null;
    const d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2;
    const d2 = ((x + 0.5 - cx) / (rx - thick)) ** 2 + ((y + 0.5 - cy) / (ry - thick)) ** 2;
    return d <= 1 && d2 > 1 && light;
  });
