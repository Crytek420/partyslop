// Drawing helpers for the UI icons: a 16×16 grid in the palette of scripts/game-icons.ts.
// Leave the outer ring of pixels free: scripts/ui-icons.ts outlines every opaque pixel.
import { grid, toRows, ellipse, rect, put, at, hline, vline } from '../../shared/pixelkit.ts';

export type G = string[][];
export { ellipse, rect, put, at, hline, vline };

export const draw = (fn: (g: G) => void): string[] => {
  const g = grid(16, 16);
  fn(g);
  return toRows(g);
};

/** Pastes ASCII rows at (x, y); '.' leaves what is below. */
export const paste = (g: G, x: number, y: number, rows: string[]) =>
  rows.forEach((r, j) =>
    [...r].forEach((ch, i) => {
      if (ch !== '.') put(g, x + i, y + j, ch);
    }),
  );

/** A filled disk with its lower right in `shade`. */
export function disk(g: G, cx: number, cy: number, r: number, base: string, shade = base) {
  ellipse(g, cx, cy, r, r, base);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      if (at(g, x, y) === base && x + 0.5 - cx + (y + 0.5 - cy) > r * 0.8) put(g, x, y, shade);
    }
}

/** A round face; `features` draws eyes, mouth, extras on top. */
export const face = (features: (g: G) => void, base = 'y', shade = 'Y') =>
  draw((g) => {
    disk(g, 8, 8, 6.5, base, shade);
    features(g);
  });

/** Plain eyes of a face. */
export const eyes = (g: G, y = 6, ch = 'k') => {
  rect(g, 5, y, 1, 2, ch);
  rect(g, 10, y, 1, 2, ch);
};

/** Draws `fn` on its own layer over `g`, ringed with outline where it covers something (like the
 *  game icons' stamp), so a shape in front stays separated from the one behind. */
export function layer(g: G, fn: (top: G) => void) {
  const top = grid(16, 16);
  fn(top);
  const solid = (x: number, y: number) => at(top, x, y) !== '.';
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      if (
        !solid(x, y) &&
        at(g, x, y) !== '.' &&
        (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))
      )
        put(g, x, y, 'k');
    }
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) if (solid(x, y)) put(g, x, y, at(top, x, y));
}

/** A line `w` pixels thick between two pixels. `paint(x, y, t)` (t: 0 at the start … 1 at the end) picks the colour. */
export function seg(
  g: G,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  w: number,
  paint: string | ((x: number, y: number, t: number) => string),
) {
  const dx = x1 - x0,
    dy = y1 - y0,
    len2 = dx * dx + dy * dy || 1;
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len2));
      if (Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy)) <= w / 2)
        put(g, x, y, typeof paint === 'string' ? paint : paint(x, y, t));
    }
}

/** A ring between radius `r - thick` and `r`. */
export function ring(g: G, cx: number, cy: number, r: number, thick: number, ch: string) {
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d <= r && d > r - thick) put(g, x, y, ch);
    }
}
