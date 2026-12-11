/**
 * TV buddy: the app's logo, a yellow pixel-art TV with a face on its screen.
 *
 * One source for every size: the 16×16 favicon (and the PNG app icons rendered from it by
 * scripts/app-icons.ts) and the animated 32×32 TV on the host's start screen. Pure data, no DOM, so
 * Node and the browser both use it.
 */

/** One character per colour, the UI palette of public/css/pixel.css. */
export const TV_PALETTE: Record<string, string> = {
  k: '#0d0820', // outline
  w: '#f4f0ff',
  p: '#ff4f9a',
  y: '#ffd23f',
  Y: '#ffe78c',
  z: '#c99512', // body: base, light edge, shadow
  c: '#3ee0d0',
  D: '#a5f5ec', // screen, screen flash
};

/** n×n pixels, row by row; '' is transparent. */
export interface PixelGrid {
  n: number;
  px: string[];
}

const grid = (n: number): PixelGrid => ({ n, px: Array<string>(n * n).fill('') });
const put = (g: PixelGrid, x: number, y: number, c: string) => {
  if (c && x >= 0 && y >= 0 && x < g.n && y < g.n) g.px[y * g.n + x] = c;
};
const rect = (g: PixelGrid, x: number, y: number, w: number, h: number, c: string) => {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(g, x + i, y + j, c);
};
/** Pastes ASCII rows at (x, y); '.' leaves what is below. */
const paste = (g: PixelGrid, x: number, y: number, rows: string[]) =>
  rows.forEach((r, j) =>
    [...r].forEach((ch, i) => {
      if (ch !== '.') put(g, x + i, y + j, ch);
    }),
  );

const HEART = ['pp.pp', 'ppppp', 'ppppp', '.ppp.', '..p..'];

/** The favicon: 16×16, transparent around the TV. */
export function tvFavicon(): PixelGrid {
  const g = grid(16);
  // antennas
  put(g, 4, 0, 'Y');
  put(g, 11, 0, 'Y');
  put(g, 5, 1, 'k');
  put(g, 10, 1, 'k');
  put(g, 6, 2, 'k');
  put(g, 9, 2, 'k');
  // body with rounded corners, light top edge, shadow bottom edge
  rect(g, 1, 3, 14, 1, 'k');
  rect(g, 0, 4, 1, 10, 'k');
  rect(g, 15, 4, 1, 10, 'k');
  rect(g, 1, 14, 14, 1, 'k');
  rect(g, 1, 4, 14, 10, 'y');
  rect(g, 1, 4, 14, 1, 'Y');
  rect(g, 1, 13, 14, 1, 'z');
  // screen, knobs, speaker, feet
  rect(g, 2, 5, 10, 8, 'k');
  rect(g, 3, 6, 8, 6, 'c');
  put(g, 13, 6, 'k');
  put(g, 13, 8, 'k');
  rect(g, 12, 10, 3, 1, 'z');
  rect(g, 2, 15, 2, 1, 'k');
  rect(g, 12, 15, 2, 1, 'k');
  // face
  rect(g, 5, 7, 1, 2, 'k');
  rect(g, 8, 7, 1, 2, 'k');
  put(g, 4, 9, 'k');
  put(g, 9, 9, 'k');
  rect(g, 5, 10, 4, 1, 'k');
  return g;
}

/** Frames in one loop of the animation; it is drawn at TV_FPS. */
export const TV_FRAMES = 96;
export const TV_FPS = 8;

/**
 * Frame t of the animated 32×32 TV: it looks around, blinks and bobs with twitching antennas,
 * then gets excited for a moment (heart eyes, open mouth, flashing screen).
 */
export function tvFrame(t: number): PixelGrid {
  const g = grid(32);
  const ph = ((t % TV_FRAMES) + TV_FRAMES) % TV_FRAMES;
  const excited = ph >= 64 && ph < 88;
  const oy = excited ? (ph % 4 < 2 ? -1 : 0) : ph % 16 < 8 ? 0 : -1;
  const ant = excited ? ph % 2 : ph % 16 < 2 ? 1 : 0;
  const screen = excited && ph % 4 < 2 ? 'D' : 'c';
  const Y = (y: number) => y + oy;

  // antennas and their hub
  for (const [x, y] of [
    [14, 6],
    [13, 5],
    [12, 4],
    [11, 3],
    [17, 6],
    [18, 5],
    [19, 4],
    [20, 3],
  ])
    put(g, x, Y(y), 'k');
  rect(g, ant ? 10 : 9, Y(ant ? 2 : 1), 2, 2, 'Y');
  rect(g, ant ? 22 : 21, Y(ant ? 1 : 2), 2, 2, 'Y');
  rect(g, 13, Y(7), 6, 1, 'k');
  // body
  rect(g, 2, Y(8), 28, 1, 'k');
  rect(g, 1, Y(9), 1, 19, 'k');
  rect(g, 30, Y(9), 1, 19, 'k');
  rect(g, 2, Y(28), 28, 1, 'k');
  rect(g, 2, Y(9), 28, 19, 'y');
  rect(g, 2, Y(9), 28, 1, 'Y');
  rect(g, 2, Y(9), 1, 18, 'Y');
  rect(g, 2, Y(27), 28, 1, 'z');
  rect(g, 29, Y(10), 1, 17, 'z');
  // screen, knobs, speaker; the feet stay on the floor while the body bobs
  rect(g, 4, Y(10), 19, 17, 'k');
  rect(g, 5, Y(11), 17, 15, screen);
  rect(g, 24, Y(12), 3, 3, 'k');
  put(g, 25, Y(13), 'Y');
  rect(g, 24, Y(16), 3, 3, 'k');
  put(g, 25, Y(17), 'Y');
  for (const y of [21, 23, 25]) rect(g, 24, Y(y), 4, 1, 'z');
  rect(g, 4, Y(29), 3, 31 - Y(29), 'k');
  rect(g, 25, Y(29), 3, 31 - Y(29), 'k');

  // face (screen top-left is 5, Y(11))
  const y0 = Y(11);
  if (excited) {
    paste(g, 7, y0 + 2, HEART);
    paste(g, 15, y0 + 2, HEART);
    rect(g, 11, y0 + 9, 6, 1, 'k');
    paste(g, 11, y0 + 10, ['kppppk', 'kkkkkk']);
    return g;
  }
  const dx = ph < 20 ? 0 : ph < 32 ? -2 : ph < 44 ? 2 : 0;
  const blink = ph === 10 || ph === 11 || ph === 50 || ph === 51;
  for (const x of [9, 16]) {
    if (blink) rect(g, x + dx, y0 + 5, 2, 1, 'k');
    else rect(g, x + dx, y0 + 3, 2, 3, 'k');
  }
  rect(g, 7, y0 + 8, 2, 1, 'p');
  rect(g, 19, y0 + 8, 2, 1, 'p');
  put(g, 10, y0 + 9, 'k');
  put(g, 17, y0 + 9, 'k');
  rect(g, 11, y0 + 10, 6, 1, 'k');
  return g;
}

/** The grid as SVG rects (runs of one colour merged per row), for a viewBox of 0 0 n n. */
export function tvRects(g: PixelGrid, dx = 0, dy = 0): string {
  let out = '';
  for (let y = 0; y < g.n; y++) {
    for (let x = 0; x < g.n; ) {
      const c = g.px[y * g.n + x];
      let e = x + 1;
      while (e < g.n && g.px[y * g.n + e] === c) e++;
      if (c)
        out += `<rect x="${x + dx}" y="${y + dy}" width="${e - x}" height="1" fill="${TV_PALETTE[c]}"/>`;
      x = e;
    }
  }
  return out;
}

/** A standalone SVG file. With `bg` and `pad` (pixels of margin), the TV sits on a solid square. */
export function tvSvg(
  g: PixelGrid,
  opts: { size?: number; bg?: string; pad?: number } = {},
): string {
  const pad = opts.pad ?? 0;
  const n = g.n + 2 * pad;
  const size = opts.size ? ` width="${opts.size}" height="${opts.size}"` : '';
  const bg = opts.bg ? `<rect width="${n}" height="${n}" fill="${opts.bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}"${size} shape-rendering="crispEdges">${bg}${tvRects(g, pad, pad)}</svg>\n`;
}
