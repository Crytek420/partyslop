/**
 * The pixel art of Krabbenvolley, drawn in code: the crabs (in their player's colour), the ball,
 * the gulls, the clouds, the boat and the whole beach behind the court. Everything is a small
 * pixel grid with the same dark 1px outline as the avatars, painted 1:1 into a canvas; the TV
 * scales the 480×270 court up without smoothing.
 */
import { BALL_R, GROUND, H, NET_TOP, NET_X, W } from '/shared/games/volley.js';

export const OUTLINE = '#140c1c';

// ------------------------------------------------------------------ colours

const parse = (c: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})/i.exec(c || '');
  const n = m ? parseInt(m[1], 16) : 0xff4f9a;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const css = ([r, g, b]: [number, number, number]) =>
  `#${[r, g, b]
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
/** darker (f < 1) */
export const shade = (c: string, f: number) =>
  css(parse(c).map((v) => v * f) as [number, number, number]);
/** towards white (f = share of white) */
export const tint = (c: string, f: number) =>
  css(parse(c).map((v) => v + (255 - v) * f) as [number, number, number]);
export const hexNum = (c: string) => {
  const [r, g, b] = parse(c);
  return (r << 16) | (g << 8) | b;
};

// ------------------------------------------------------------------ a pixel grid

export class Grid {
  w: number;
  h: number;
  px: (string | null)[];
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.px = Array(w * h).fill(null);
  }
  set(x: number, y: number, c: string | null) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c;
  }
  get(x: number, y: number): string | null {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
    return this.px[y * this.w + x];
  }
  rect(x: number, y: number, w: number, h: number, c: string | null) {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, c);
  }
  /** an ellipse; `paint(dx, dy)` (−1 … 1 inside) picks the colour of each pixel */
  ellipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    paint: string | ((dx: number, dy: number, x: number, y: number) => string | null),
  ) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy > 1) continue;
        const c = typeof paint === 'string' ? paint : paint(dx, dy, x, y);
        if (c) this.set(x, y, c);
      }
  }
  line(x0: number, y0: number, x1: number, y1: number, c: string) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let k = 0; k <= n; k++)
      this.set(x0 + ((x1 - x0) * k) / n + 0.5, y0 + ((y1 - y0) * k) / n + 0.5, c);
  }
  /** rows of characters, '.' = keep */
  paste(x: number, y: number, rows: string[], colors: Record<string, string>) {
    rows.forEach((r, j) =>
      [...r].forEach((ch, i) => {
        if (ch !== '.' && colors[ch]) this.set(x + i, y + j, colors[ch]);
      }),
    );
  }
  /** a 1px outline around everything painted (4 neighbours) */
  outline(c = OUTLINE) {
    const add: number[] = [];
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        if (this.get(x, y)) continue;
        if (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1))
          add.push(y * this.w + x);
      }
    for (const i of add) this.px[i] = c;
    return this;
  }
  mirror(): Grid {
    const g = new Grid(this.w, this.h);
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++)
        g.px[y * this.w + (this.w - 1 - x)] = this.px[y * this.w + x];
    return g;
  }
  canvas(into?: HTMLCanvasElement, ox = 0, oy = 0): HTMLCanvasElement {
    const cv =
      into ?? Object.assign(document.createElement('canvas'), { width: this.w, height: this.h });
    const ctx = cv.getContext('2d')!;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const c = this.px[y * this.w + x];
        if (!c) continue;
        ctx.fillStyle = c;
        ctx.fillRect(ox + x, oy + y, 1, 1);
      }
    return cv;
  }
}

/** a small fixed random (the same beach on every TV) */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ the crab

/** the crab canvas: its feet are at (CRAB_FX, CRAB_FY) */
export const CRAB_W = 54;
export const CRAB_H = 44;
export const CRAB_FX = 27;
export const CRAB_FY = 41;
/** the eyes (centre of the eyeball) relative to the feet */
export const EYES: [number, number][] = [
  [-5, -24],
  [5, -24],
];

export type CrabFrame = 'walk0' | 'walk1' | 'jump' | 'cheer';
export const CRAB_FRAMES: CrabFrame[] = ['walk0', 'walk1', 'jump', 'cheer'];

/** One frame of a crab in a colour (seen from the front, as crabs walk sideways). */
export function crabCanvas(color: string, frame: CrabFrame): HTMLCanvasElement {
  const g = new Grid(CRAB_W, CRAB_H);
  const fx = CRAB_FX,
    fy = CRAB_FY;
  const base = color;
  const dark = shade(color, 0.62);
  const deep = shade(color, 0.45);
  const light = tint(color, 0.45);
  const belly = tint(color, 0.7);
  const air = frame === 'jump' || frame === 'cheer';

  // legs: three on each side, tucked in the air, stepping on the sand
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const x0 = fx + s * (9 + k * 3);
      const lift = air ? -2 : (frame === 'walk1') === (k % 2 === 0) ? -1 : 0;
      g.line(x0, fy - 4, x0 + s * 2, fy - 2 + lift, dark);
      g.line(x0 + s * 2, fy - 2 + lift, x0 + s * 3, fy + lift, dark);
    }
  }
  // claws: arms out to the sides, the pincers up (high in the air, wide when cheering)
  for (const s of [-1, 1]) {
    const up = frame === 'cheer' ? 22 : frame === 'jump' ? 17 : 10;
    const out = frame === 'cheer' ? 21 : 19;
    const px = fx + s * out;
    const py = fy - up;
    g.line(fx + s * 14, fy - 9, fx + s * (out - 2), py + 3, dark);
    g.line(fx + s * 14, fy - 8, fx + s * (out - 2), py + 4, dark);
    g.ellipse(px, py, 4.2, 4.6, (dx, dy) =>
      dy < -0.3 && dx * s < 0.1 ? light : dx * s > 0.4 ? dark : base,
    );
    // the notch between the two halves of the pincer
    g.set(px - s * 0.5, py - 4, null);
    g.set(px - s * 0.5, py - 3, null);
    g.set(px - s * 0.5, py - 2, null);
    g.set(px + s * 0.5, py - 4, null);
  }
  // the shell: wide and round on top, flat underneath
  const cy = fy - 6;
  g.ellipse(fx, cy, 17, 11.5, (dx, dy) => {
    if (dy > 0) return dy > 0.5 ? deep : dark;
    if (dy < -0.55 && dx < -0.05) return light;
    return base;
  });
  g.ellipse(fx, cy + 1, 17, 4.5, (_dx, dy) => (dy > 0.2 ? deep : dark));
  // a pale belly band and a few spots
  for (let x = fx - 11; x <= fx + 11; x++) g.set(x, cy + 1, belly);
  for (const [sx, sy] of [
    [-9, -6],
    [8, -7],
    [-4, -9],
    [12, -3],
    [-13, -2],
  ])
    g.set(fx + sx, cy + sy, dark);
  // eye stalks and eyes (the pupils are drawn on the TV, they follow the ball)
  for (const [ex, ey] of EYES) {
    g.line(fx + ex, fy - 17, fx + ex, fy + ey + 2, dark);
    g.ellipse(fx + ex, fy + ey, 3.2, 3.4, '#f4f0ff');
  }
  // a smile and red cheeks
  const smile = frame === 'cheer' || frame === 'jump';
  g.set(fx - 3, cy - 2, OUTLINE);
  g.set(fx + 2, cy - 2, OUTLINE);
  for (let x = fx - 2; x <= fx + 1; x++) g.set(x, cy - (smile ? 0 : 1), OUTLINE);
  if (smile) g.rect(fx - 1, cy - 1, 2, 1, '#ff4057');
  g.set(fx - 7, cy - 2, tint('#ff4f9a', 0.3));
  g.set(fx + 6, cy - 2, tint('#ff4f9a', 0.3));
  g.outline();
  return g.canvas();
}

// ------------------------------------------------------------------ the ball

export const BALL_SIZE = BALL_R * 2 + 2;

/** A beach volleyball: white with a yellow and a blue panel. */
export function ballCanvas(): HTMLCanvasElement {
  const n = BALL_SIZE;
  const g = new Grid(n, n);
  const c = n / 2;
  g.ellipse(c, c, BALL_R - 0.4, BALL_R - 0.4, (dx, dy) => {
    const shadeSide = dx + dy > 0.75;
    // three panels: curved bands
    const band = Math.sin((dx * 1.4 + dy * dy * 0.9) * 2.6);
    let col = '#f4f0ff';
    if (band > 0.45) col = '#ffd23f';
    else if (band < -0.45) col = '#4a8cff';
    if (shadeSide) col = col === '#f4f0ff' ? '#c9bfe8' : col === '#ffd23f' ? '#d9a21b' : '#2a5bc0';
    if (dx < -0.35 && dy < -0.35) col = '#ffffff';
    return col;
  });
  g.outline();
  return g.canvas();
}

// ------------------------------------------------------------------ gulls, clouds, boat

export function gullCanvas(frame: 0 | 1 | 2): HTMLCanvasElement {
  const g = new Grid(17, 10);
  const colors = { w: '#f4f0ff', m: '#c9bfe8', d: '#8a7cc0', o: '#ff9a3c', k: OUTLINE };
  const rows =
    frame === 0
      ? [
          '.................',
          '.dd.........dd...',
          '..md.......dm....',
          '...mw.....wm.....',
          '....mwwwwwmkoo...',
          '.....wwwwww......',
        ]
      : frame === 1
        ? [
            '.................',
            '.................',
            '.................',
            '.dmmwwwwwwmmdkoo.',
            '.....wwwwww......',
            '.................',
          ]
        : [
            '.................',
            '.................',
            '.................',
            '....wwwwwwwkoo...',
            '...mwwwwwwm......',
            '..md......dm.....',
            '.dd........dd....',
          ];
  g.paste(0, 1, rows, colors);
  g.outline();
  return g.canvas();
}

export function cloudCanvas(seed: number): HTMLCanvasElement {
  const r = rng(seed);
  const w = 46 + Math.floor(r() * 24);
  const g = new Grid(w, 18);
  const puffs = 4 + Math.floor(r() * 3);
  for (let k = 0; k < puffs; k++) {
    const cx = 7 + (k / (puffs - 1)) * (w - 14);
    const rr = 4 + r() * 5 + (k > 0 && k < puffs - 1 ? 2 : 0);
    g.ellipse(cx, 13 - rr * 0.6, rr, rr * 0.8, (_dx, dy) => (dy > 0.35 ? '#d4e6ff' : '#ffffff'));
  }
  g.rect(5, 12, w - 10, 4, '#d4e6ff');
  return g.canvas();
}

export function boatCanvas(): HTMLCanvasElement {
  const g = new Grid(14, 13);
  g.paste(
    0,
    0,
    [
      '......k.......',
      '......kw......',
      '......kww.....',
      '......kwww....',
      '......kwwww...',
      '......kwwwww..',
      '.....rkwwwwww.',
      '....rrk.......',
      '...rrrk.......',
      '......k.......',
      'nnnnnnnnnnnnn.',
      '.NNNNNNNNNNN..',
      '..NNNNNNNNN...',
    ],
    { k: '#6b3f22', w: '#f4f0ff', r: '#ff4057', n: '#a0663a', N: '#6b3f22' },
  );
  return g.canvas();
}

// ------------------------------------------------------------------ the beach

/** the horizon (sea starts) and the shore (sand starts) */
export const HORIZON = 120;
export const SHORE = 198;

const SKY = ['#3f7ff0', '#4a8cff', '#5f9cff', '#78adff', '#93c2ff', '#b0d6ff', '#cfe8ff'];
const SEA = ['#9fd8ff', '#2a6fd0', '#2f7fdc', '#3290e2', '#33a2e0', '#38b8dc', '#4ccfd8'];
export const SAND = {
  light: '#fbe3ac',
  base: '#f1cb88',
  shade: '#ddb06c',
  dark: '#bf904f',
  wet: '#c89c5f',
  wetDark: '#a98048',
};

/** A dithered vertical gradient through the colours between y0 and y1. */
function bands(ctx: CanvasRenderingContext2D, y0: number, y1: number, cols: string[]) {
  const n = cols.length;
  for (let y = y0; y < y1; y++) {
    const f = ((y - y0) / (y1 - y0)) * (n - 1);
    const i = Math.floor(f);
    const frac = f - i;
    for (let x = 0; x < W; x++) {
      // ordered 2×2 dithering between two neighbouring bands
      const th = [0.2, 0.7, 0.95, 0.45][(x & 1) + ((y & 1) << 1)];
      ctx.fillStyle = cols[Math.min(n - 1, frac > th ? i + 1 : i)];
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

/**
 * Everything that stands still: the sky with the sun, an island, the sea (its moving waves are
 * drawn on top), the sand with shells and footprints, a palm tree, an umbrella and a sand castle.
 */
export function beachCanvas(): HTMLCanvasElement {
  const cv = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = cv.getContext('2d')!;
  const r = rng(7);
  bands(ctx, 0, HORIZON, SKY);
  // the sun with a soft dithered glow
  const sun = new Grid(44, 44);
  sun.ellipse(22, 22, 21, 21, (dx, dy, x, y) => {
    const d = Math.hypot(dx, dy);
    if (d < 0.62) return d < 0.4 ? '#fff6c4' : '#ffe680';
    return (x + y) % 2 === 0 && d < 0.82 ? '#fff0a8' : null;
  });
  sun.canvas(cv, 382, 10);
  // the island far away, with two palms
  const isl = new Grid(70, 16);
  isl.ellipse(35, 16, 34, 9, (_dx, dy) => (dy < -0.5 ? '#3d9a8c' : '#2f7f78'));
  for (const [x, h] of [
    [26, 10],
    [40, 12],
  ]) {
    isl.line(x, 10, x + 1, 10 - h + 3, '#2a5a4a');
    for (const s of [-1, 1]) isl.line(x + 1, 10 - h + 3, x + 1 + s * 4, 10 - h + 5, '#2f7f50');
  }
  isl.canvas(cv, 300, HORIZON - 14);
  bands(ctx, HORIZON, SHORE, SEA);
  // the sand: base, a darker wet strip at the water, grains
  ctx.fillStyle = SAND.base;
  ctx.fillRect(0, SHORE, W, H - SHORE);
  ctx.fillStyle = SAND.wet;
  ctx.fillRect(0, SHORE, W, 6);
  ctx.fillStyle = SAND.wetDark;
  ctx.fillRect(0, SHORE, W, 2);
  for (let k = 0; k < 900; k++) {
    const x = Math.floor(r() * W);
    const y = SHORE + 7 + Math.floor(r() * (H - SHORE - 7));
    ctx.fillStyle = r() < 0.5 ? SAND.shade : r() < 0.6 ? SAND.light : SAND.dark;
    ctx.fillRect(x, y, 1, 1);
  }
  // a lighter band where the crabs walk, a darker one in front
  ctx.fillStyle = 'rgba(255, 240, 200, 0.18)';
  ctx.fillRect(0, GROUND - 6, W, 8);
  ctx.fillStyle = 'rgba(120, 80, 30, 0.12)';
  ctx.fillRect(0, GROUND + 14, W, H - GROUND - 14);
  // footprints
  for (let k = 0; k < 14; k++) {
    const x = 20 + Math.floor(r() * (W - 40));
    const y = GROUND + 8 + Math.floor(r() * 26);
    ctx.fillStyle = SAND.shade;
    ctx.fillRect(x, y, 2, 1);
    ctx.fillRect(x + 4, y + 2, 2, 1);
  }
  palm().canvas(cv, 2, 64);
  umbrella().canvas(cv, 408, 166);
  sandcastle().canvas(cv, 52, 198);
  // shells and a starfish in the front sand
  const shell = new Grid(7, 5);
  shell.paste(0, 0, ['..ppp..', '.pPpPp.', 'pPpPpPp', '.ppppp.'], { p: '#ffc7a0', P: '#e8966e' });
  shell.outline();
  shell.canvas(cv, 138, 250);
  shell.canvas(cv, 352, 258);
  const star = new Grid(9, 9);
  star.paste(
    0,
    0,
    ['....o....', '....o....', '...ooo...', 'ooooOoooo', '..ooOoo..', '..oo.oo..', '.oo...oo.'],
    { o: '#ff9a3c', O: '#c96a1c' },
  );
  star.outline();
  star.canvas(cv, 300, 244);
  return cv;
}

function palm(): Grid {
  const g = new Grid(64, 150);
  // the trunk: a curve of rings
  for (let k = 0; k <= 110; k++) {
    const t = k / 110;
    const x = 12 + Math.sin(t * 1.4) * 18;
    const y = 146 - k;
    const ring = k % 6 < 2;
    g.rect(x - 2, y, 5, 1, ring ? '#6b3f22' : t < 0.5 ? '#a0663a' : '#b97a44');
  }
  const top: [number, number] = [12 + Math.sin(1.4) * 18 + 0.5, 146 - 110];
  // fronds
  for (const [ang, len] of [
    [-2.7, 30],
    [-2.2, 26],
    [-1.5, 18],
    [-0.9, 26],
    [-0.35, 30],
    [0.25, 22],
    [2.8, 22],
  ] as [number, number][]) {
    for (let k = 0; k < len; k++) {
      const t = k / len;
      const x = top[0] + Math.cos(ang) * k;
      const y = top[1] + Math.sin(ang) * k + t * t * 12;
      g.rect(x, y, 2, 2, t < 0.6 ? '#3f9e2c' : '#6fdc4a');
      if (k % 3 === 0 && t > 0.15) g.set(x, y + 3, '#3f9e2c');
    }
  }
  g.ellipse(top[0], top[1] + 3, 4, 3, (dx) => (dx < 0 ? '#6b3f22' : '#8a5530'));
  g.outline();
  return g;
}

function umbrella(): Grid {
  const g = new Grid(64, 46);
  g.line(30, 8, 34, 44, '#6b3f22');
  g.line(31, 8, 35, 44, '#a0663a');
  g.ellipse(31, 12, 28, 10, (dx, dy) => {
    if (dy > 0.1) return null;
    const stripe = Math.floor((dx + 1) * 3.5) % 2 === 0;
    return stripe ? '#ff4057' : '#f4f0ff';
  });
  g.rect(18, 40, 30, 4, '#3ee0d0');
  g.rect(18, 40, 30, 1, '#bdeef0');
  g.outline();
  return g;
}

function sandcastle(): Grid {
  const g = new Grid(40, 30);
  const c = { s: SAND.light, S: SAND.shade, d: SAND.dark, r: '#ff4057', k: '#6b3f22' };
  g.paste(
    0,
    0,
    [
      '..............kr........................',
      '..............krr.......................',
      '..............k.........................',
      '............s.s.s.......................',
      '............sssss.......................',
      '............sSdSs.......................',
      '......s.s...sssSs...s.s.................',
      '......sssss.sssSs.sssss.................',
      '......ssdss.sSsSs.ssdss.................',
      '......sssSsssssSssssSss.................',
      '....sssssSssssdSsssSsssss...............',
      '...ssssssSssssssssssSssssss.............',
      '..SSSSSSSSSSSSSSSSSSSSSSSSSS............',
    ],
    c,
  );
  g.outline(SAND.dark);
  return g;
}

/** The net post with its mesh and tape; `wob` shifts the mesh (it was just hit). */
export function netCanvas(wob = 0): HTMLCanvasElement {
  const top = NET_TOP - 10;
  const g = new Grid(16, GROUND - top + 6);
  const x0 = 8;
  const y = (v: number) => v - top;
  // the mesh: a checker pattern next to the post, tape on top
  for (let yy = y(NET_TOP); yy < y(GROUND - 34); yy++)
    for (let xx = x0 - 4; xx <= x0 + 3; xx++) {
      const sx = xx + (wob && yy % 4 < 2 ? wob : 0);
      if ((sx + yy) % 3 === 0) g.set(sx, yy, '#e6e0ff');
    }
  g.rect(x0 - 5, y(NET_TOP) - 1, 10, 3, '#f4f0ff');
  g.rect(x0 - 5, y(GROUND - 34), 10, 1, '#c9bfe8');
  // the post
  g.rect(x0 - 1, y(NET_TOP) - 8, 3, y(GROUND) - y(NET_TOP) + 9, '#f4f0ff');
  g.rect(x0 + 1, y(NET_TOP) - 8, 1, y(GROUND) - y(NET_TOP) + 9, '#c9bfe8');
  // a red-white antenna
  for (let k = 0; k < 8; k++) g.set(x0, y(NET_TOP) - 9 - k, k % 4 < 2 ? '#ff4057' : '#f4f0ff');
  // the foot in the sand
  g.rect(x0 - 3, y(GROUND) - 1, 7, 3, SAND.dark);
  g.outline();
  return g.canvas();
}
export const NET_CANVAS_X = NET_X - 8;
export const NET_CANVAS_Y = NET_TOP - 10;
