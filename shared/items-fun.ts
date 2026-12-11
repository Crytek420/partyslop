/**
 * The big box of silly shop items: party-night classics, millennial / early gen-Z memes and other
 * nonsense for grown-ups. Same format and anchors as the items in shared/items.ts (read the
 * comment there first); this file only adds art.
 *
 * Animated items have `frameMs` and `art.frames` – they are (at least) "rare": they cost more and get a
 * shiny border in the shop.
 */
import {
  grid,
  toRows,
  at,
  put,
  rect,
  hline,
  vline,
  ellipse,
  disk,
  line,
  poly,
  map,
  noise,
  bez,
  tube,
  symmetric,
  P,
  hair,
  faceWindow,
  strands,
  shine,
  type Grid,
  type Pt,
} from './pixelkit.ts';
import type { Item, PixelArt } from './items.ts';

type Def = Omit<Item, 'price' | 'unlock'> & Partial<Pick<Item, 'price' | 'unlock'>>;

const TH = 28;
const SKIN = '#f2c79b';

/** An art with its frames: gen(f) for f = 0 … n-1. */
const anim = (
  n: number,
  gen: (f: number) => string[],
  colors: Record<string, string>,
  more: Partial<PixelArt> = {},
): PixelArt =>
  P(gen(0), colors, { ...more, frames: Array.from({ length: n - 1 }, (_, i) => gen(i + 1)) });
/** A frame list from a sequence of "keyframes" (e.g. [0, 1, 2, 1]). */
const seq = (keys: number[], gen: (k: number) => string[]) => {
  const out = keys.map(gen);
  return { rows: out[0], frames: out.slice(1) };
};
/** Boots seen from behind: the toe (left of `from`) is hidden behind the heel. */
const heel = (rows: string[], from: number) => rows.map((r) => '.'.repeat(from) + r.slice(from));

/** A tiny 3×5 pixel font for prints on shirts. */
const FONT: Record<string, string[]> = {
  J: ['..#', '..#', '..#', '#.#', '.#.'],
  G: ['.##', '#..', '#.#', '#.#', '.##'],
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  6: ['.##', '#..', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '##.'],
  1: ['.#.', '##.', '.#.', '.#.', '###'],
  2: ['##.', '..#', '.#.', '#..', '###'],
  0: ['.#.', '#.#', '#.#', '#.#', '.#.'],
  '#': ['#.#', '###', '#.#', '###', '#.#'],
};
/** Prints text (FONT letters, `s` art pixels per font pixel – `sy` high), centred on x = cx. */
const text = (g: Grid, str: string, cx: number, y: number, s: number, ch: string, sy = s) => {
  const w = str.length * 4 * s - s;
  let x = Math.round(cx - w / 2);
  for (const c of str) {
    FONT[c]?.forEach((row, ry) =>
      [...row].forEach((p, rx) => p === '#' && rect(g, x + rx * s, y + ry * sy, s, sy, ch)),
    );
    x += 4 * s;
  }
};
/** A little heart (5×4) with its top-left corner at x, y. */
const heart = (g: Grid, x: number, y: number, ch: string) =>
  ['.#.#.', '#####', '.###.', '..#..'].forEach((r, yy) =>
    [...r].forEach((p, xx) => p === '#' && put(g, x + xx, y + yy, ch)),
  );

// ===================================================================== hats

/** Beer helmet: two cans on the sides, the straws run down to the mouth. */
const beerHelmet = (back: boolean) => {
  const g = grid(54, 46);
  ellipse(g, 27, 23, 19, 17, 'h');
  rect(g, 0, 24, 54, 22, '.');
  rect(g, 7, 21, 40, 3, 'H');
  hline(g, 8, 46, 21, 'i');
  if (!back) {
    line(g, 16, 9, 13, 19, 'i');
    line(g, 17, 8, 15, 13, 'i');
  }
  for (const x0 of [0, 46]) {
    rect(g, x0, 8, 8, 13, 'r');
    hline(g, x0, x0 + 7, 8, 's');
    rect(g, x0, 12, 8, 4, 'w');
    hline(g, x0 + 1, x0 + 6, 13, 'r');
    vline(g, x0 + (x0 ? 1 : 6), 9, 20, 'R');
    hline(g, x0 ? 44 : 8, x0 ? 45 : 9, 15, 'k');
  }
  if (!back) {
    for (const s of [0, 1]) {
      const a: Pt = s ? [50, 21] : [3, 21];
      const b: Pt = s ? [52, 40] : [1, 40];
      const c: Pt = s ? [32, 44] : [22, 44];
      for (let i = 0; i <= 60; i++) {
        const [x, y] = bez(a, b, c, i / 60);
        put(g, x, y, Math.floor(i / 6) % 2 ? 't' : 'w');
      }
    }
  }
  return toRows(g);
};
const BEER_HELMET = {
  h: '#ffd23f',
  H: '#d8a020',
  i: '#fff3a8',
  r: '#d8232a',
  R: '#a01418',
  s: '#c3c3c3',
  w: '#ffffff',
  k: '#22202e',
  t: '#ff4057',
};

/** Tin-foil hat: crumpled, shiny, protects against 5G. */
const tinfoil = () => {
  const g = grid(34, 22);
  poly(
    g,
    [
      [3, 21],
      [5, 11],
      [9, 5],
      [13, 2],
      [17, 0],
      [21, 2],
      [26, 6],
      [29, 12],
      [31, 21],
    ],
    'a',
  );
  rect(g, 1, 17, 32, 5, 'a');
  map(g, (c, x, y) => {
    if (c !== 'a') return null;
    const n = noise(x >> 1, y >> 1, 11);
    if (n < 0.22) return 'l';
    if (n > 0.78) return 'd';
    return (x * 2 + y) % 9 === 0 && 'd';
  });
  hline(g, 1, 32, 17, 'l');
  for (let x = 2; x < 32; x += 3) put(g, x, 20, 'd');
  return toRows(g);
};

/** A flashing blue light (f: 0 left bright, 1 right bright, 2 both dim). */
const siren = (f: number) => {
  const g = grid(48, 20);
  ellipse(g, 24, 13, 8, 9, 'b');
  rect(g, 0, 14, 48, 6, '.');
  if (f < 2) map(g, (c, x) => c === 'b' && (f === 0 ? x < 24 : x >= 24) && 'B');
  put(g, 21, 7, 'w');
  put(g, 21, 8, 'w');
  put(g, 22, 6, 'w');
  rect(g, 14, 14, 20, 5, 'k');
  hline(g, 14, 33, 14, 'K');
  if (f < 2) {
    const s = f === 0 ? -1 : 1;
    for (const [dx, dy] of [
      [14, -8],
      [15, -1],
      [13, 5],
    ] as Pt[])
      line(g, 24 + s * 10, 10, 24 + s * (10 + dx), 10 + dy, 'r');
  }
  return toRows(g);
};

/** A birthday cake with three flickering candles. */
const cake = (f: number) => {
  const g = grid(34, 22);
  rect(g, 5, 13, 24, 8, 'p');
  hline(g, 5, 28, 20, 'P');
  rect(g, 4, 11, 26, 3, 'w');
  for (let x = 6; x < 29; x += 3) vline(g, x, 13, 13 + ((x * 7) % 3) + 1, 'w');
  for (const x of [9, 17, 25]) disk(g, x, 16.5, 1, 'r');
  rect(g, 2, 20, 30, 2, 's');
  [10, 16, 22].forEach((x, i) => {
    rect(g, x, 4, 2, 7, 'c');
    for (let y = 5; y < 11; y += 2) put(g, x + (y % 4 ? 0 : 1), y, 'y');
    const k = (f + i) % 3;
    const fx = x + 0.5 + [0.5, 0, 1][k];
    ellipse(g, fx, 2, [1.2, 1.1, 0.9][k], [2, 2.3, 1.7][k], 'o');
    put(g, Math.round(fx - 0.5), 3, 'y');
  });
  return toRows(g);
};

const trafficCone = (back: boolean) => {
  const g = grid(28, 24);
  poly(
    g,
    [
      [7, 21],
      [12, 1],
      [16, 1],
      [21, 21],
    ],
    'o',
  );
  map(g, (c, x, y) => c === 'o' && ((y >= 6 && y < 9) || (y >= 13 && y < 16)) && 'w');
  map(
    g,
    (c, x, y) => c !== '.' && x > (back ? 99 : 16) - (21 - y) * 0.1 && (c === 'o' ? 'O' : 'W'),
  );
  rect(g, 1, 20, 26, 4, 'o');
  hline(g, 1, 26, 23, 'O');
  return toRows(g);
};

/** Briefs pulled over the head – leg holes on top, hearts all over. */
const undies = (back: boolean) => {
  const g = grid(44, 20);
  ellipse(g, 22, 18, 20, 17, 'w');
  rect(g, 0, 18, 44, 2, '.');
  rect(g, 2, 13, 40, 5, 'b');
  for (let x = 4; x < 41; x += 4) put(g, x, 15, 'B');
  if (!back) {
    ellipse(g, 11, 6, 5, 2.6, 'k');
    ellipse(g, 33, 6, 5, 2.6, 'k');
    ellipse(g, 11, 6.6, 3.5, 1.4, 'K');
    ellipse(g, 33, 6.6, 3.5, 1.4, 'K');
  } else rect(g, 20, 9, 5, 3, 'l');
  for (const [x, y] of [
    [17, 3],
    [21, 8],
    [5, 9],
    [35, 9],
    [27, 2],
  ] as Pt[])
    heart(g, x, y, 'r');
  return toRows(g);
};

/** Snapback, worn backwards: from the front you see the strap opening; the panels in the player's color. */
const snapback = (back: boolean) => {
  const g = grid(46, 18);
  ellipse(g, 23, 16, 20, 15, 'k');
  rect(g, 0, 16, 46, 2, '.');
  map(g, (c, x) => c === 'k' && x > 17 && x < 29 && 'C');
  for (const x of [12, 34]) line(g, x + (x - 23) * 0.2, 2, x, 15, 'K');
  put(g, 23, 1, 'g');
  put(g, 22, 1, 'g');
  if (!back) {
    ellipse(g, 23, 16, 6, 4.5, '.');
    hline(g, 17, 29, 11, 'g');
    for (const x of [19, 23, 27]) put(g, x, 11, 's');
  } else {
    ellipse(g, 12, 16, 13, 2, 'g');
    hline(g, 0, 23, 16, 'G');
  }
  return toRows(g);
};

/** A disco ball helmet; the mirrors sparkle (f = 0…2). */
const discoBall = (f: number) => {
  const g = grid(32, 24);
  disk(g, 16, 13, 11.5, 'm');
  rect(g, 0, 22, 32, 2, '.');
  map(g, (c, x, y) => {
    if (c !== 'm') return null;
    if (x % 3 === 0 || y % 3 === 0) return 'n';
    const n = noise(Math.floor(x / 3), Math.floor(y / 3), f + 5);
    if (n > 0.82) return 'w';
    if (n < 0.1) return 'p';
    if (n < 0.2) return 'c';
    return y > 15 ? 'o' : null;
  });
  const stars: Pt[] = [
    [3, 3],
    [28, 6],
    [27, 1],
  ];
  const [sx, sy] = stars[f];
  for (const [dx, dy] of [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [2, 0],
    [-2, 0],
    [0, 2],
    [0, -2],
  ] as Pt[])
    put(g, sx + dx, sy + dy, 'W');
  return toRows(g);
};

const bucketHat = () => {
  const g = grid(46, 16);
  poly(
    g,
    [
      [11, 12],
      [13, 1],
      [33, 1],
      [35, 12],
    ],
    'g',
  );
  poly(
    g,
    [
      [2, 16],
      [9, 10],
      [37, 10],
      [44, 16],
    ],
    'g',
  );
  map(g, (c, x, y) => {
    if (c !== 'g') return null;
    const n = noise(x >> 2, y >> 1, 4);
    return n < 0.33 ? 'h' : n > 0.66 ? 'j' : null;
  });
  hline(g, 12, 34, 10, 'k');
  for (let x = 6; x < 41; x += 2) put(g, x, 14, 'k');
  return toRows(g);
};

const catEars = () => {
  const g = grid(44, 14);
  ellipse(g, 22, 15, 20, 11, 'k');
  ellipse(g, 22, 15, 18.4, 9.4, '.');
  rect(g, 0, 12, 44, 2, '.');
  poly(
    g,
    [
      [5, 11],
      [7, 0],
      [15, 6],
    ],
    'k',
  );
  poly(
    g,
    [
      [7.5, 8.5],
      [8, 3.5],
      [12, 6.5],
    ],
    'p',
  );
  symmetric(g);
  return toRows(g);
};

const lampshade = () => {
  const g = grid(40, 26);
  poly(
    g,
    [
      [10, 1],
      [30, 1],
      [36, 22],
      [4, 22],
    ],
    's',
  );
  for (let i = 0; i <= 8; i++) line(g, 11 + i * 2.4, 2, 5 + i * 3.8, 21, 'S');
  hline(g, 10, 29, 1, 'r');
  hline(g, 4, 35, 21, 'r');
  for (let x = 5; x < 36; x += 2) vline(g, x, 22, 23 + (x % 4 ? 1 : 2), 'r');
  return toRows(g);
};

// ===================================================================== hair

const emo = hair(48, 6, 30, (g, back, h) => {
  ellipse(g, 24, h.y + 12, 22, 15, 'a');
  if (back) {
    rect(g, h.x, h.y + 6, 40, 20, 'a');
    for (let x = h.x + 2; x < h.x + 40; x += 6)
      poly(
        g,
        [
          [x - 3, h.y + 25],
          [x + 1, g.length],
          [x + 3, h.y + 25],
        ],
        'a',
      );
  } else {
    faceWindow(g, h, 10, 4);
    for (const x of [h.x - 2, h.x + 39])
      poly(
        g,
        [
          [x - 2, h.y + 10],
          [x + 1, h.y + 29],
          [x + 3, h.y + 10],
        ],
        'a',
      );
    // the fringe covers one eye completely
    poly(
      g,
      [
        [h.x + 40, h.y + 3],
        [h.x + 8, h.y + 8],
        [h.x + 1, h.y + 28],
        [h.x + 12, h.y + 23],
        [h.x + 19, h.y + 16],
        [h.x + 31, h.y + 11],
        [h.x + 38, h.y + 11],
      ],
      'a',
    );
    line(g, h.x + 34, h.y + 5, h.x + 6, h.y + 21, 'p', 2);
    line(g, h.x + 30, h.y + 7, h.x + 10, h.y + 19, 'd');
  }
  strands(g, 'a', 'd', 5, 4);
  shine(g, 'a', 'l', 24, h.y + 12, 21, 14, 2);
});

const manBun = hair(46, 12, 46, (g, back, h) => {
  ellipse(g, 23, h.y + 9, 20, 11, 'a');
  disk(g, 23, 7, 6, 'a');
  for (let t = 0; t < 10; t += 0.12)
    put(g, 23 + Math.cos(t) * t * 0.5, 7 + Math.sin(t) * t * 0.45, 'd');
  rect(g, 19, 12, 9, 2, 'r');
  // the undercut: stubble on the sides
  for (let y = h.y + 8; y < h.y + 22; y++)
    for (const x0 of back ? [h.x] : [h.x, h.x + 35]) {
      for (let x = x0; x < x0 + (back ? 40 : 5); x++)
        if (at(g, x, y) === '.' && (x + y) % 2 === 0) put(g, x, y, 's');
    }
  if (back) {
    rect(g, h.x + 4, h.y + 4, 32, 6, 'a');
    strands(g, 'a', 'd', 4, 99, h.y);
  } else {
    faceWindow(g, h, 8, 5);
    for (let i = 0; i < 5; i++) line(g, h.x + 6 + i * 6, h.y + 7, 23, 13, 'd');
    // the hipster beard: sideburns, full beard, the mouth stays free
    for (const x0 of [h.x, h.x + 36]) rect(g, x0, h.y + 12, 4, 14, 'b');
    const beard = grid(46, g.length);
    ellipse(beard, 23, h.y + 31, 19.5, 13, 'b');
    beard.forEach((row, y) =>
      row.forEach((ch, x) => {
        if (ch !== '.' && y >= h.y + 23) put(g, x, y, ch);
      }),
    );
    rect(g, h.x + 14, h.y + 25, 13, 8, '.');
    hline(g, h.x + 12, h.x + 28, h.y + 24, 'b');
    map(g, (c, x, y) => c === 'b' && noise(x, y, 3) < 0.2 && 'B');
    map(g, (c, x, y) => c === 'b' && y >= g.length - 2 && x % 3 === 0 && '.');
  }
  shine(g, 'a', 'l', 23, h.y + 9, 19, 10, 2, 0, 23);
});

const frosted = hair(48, 10, 16, (g, back, h) => {
  ellipse(g, 24, h.y + 7, 21, 10, 'a');
  for (let i = 0; i < 9; i++) {
    const x = h.x + 2 + i * 4.5;
    poly(
      g,
      [
        [x - 3, h.y + 5],
        [x + (i - 4) * 0.8, h.y - 9 + (i % 2) * 3],
        [x + 3, h.y + 5],
      ],
      'a',
    );
  }
  if (back) rect(g, h.x, h.y, 40, 15, 'a');
  else {
    faceWindow(g, h, 8, 3);
    for (const x of [h.x + 10, h.x + 18, h.x + 26])
      poly(
        g,
        [
          [x - 3, h.y + 4],
          [x, h.y + 10],
          [x + 3, h.y + 4],
        ],
        'a',
      );
  }
  strands(g, 'a', 'd', 4, 3);
  map(g, (c, x, y) => (c === 'a' || c === 'd') && y < h.y - 3 && 't');
  map(g, (c, x, y) => c === 'a' && y < h.y && at(g, x, y - 2) === 't' && 'l');
});

const combOver = hair(46, 2, 30, (g, back, h) => {
  // a little hair left above the ears …
  for (const s of [0, 1]) {
    const cx = s ? h.x + 39 : h.x;
    ellipse(g, cx + (s ? 1 : -1), h.y + 21, 2.6, 6, 'a');
  }
  if (back) for (let y = h.y + 16; y < h.y + 30; y++) hline(g, h.x, h.x + 39, y, 'a');
  // … grown long on one side and combed over the bald top
  for (let i = 0; i < 7; i++) {
    const a: Pt = [h.x + 1, h.y + 18 - i];
    const b: Pt = [h.x + 8 + i, h.y - 1 + i * 0.6];
    const c: Pt = [h.x + 33 - i * 1.5, h.y + 3 + i * 1.2];
    for (let k = 0; k <= 60; k++) {
      const [x, y] = bez(a, b, c, k / 60);
      put(g, x, y, i % 3 === 1 ? 'l' : 'a');
      put(g, x, y + 1, 'd');
    }
  }
});

const karen = hair(56, 14, 36, (g, back, h) => {
  // stacked up at the back, long at the front: "I want to speak to the manager"
  ellipse(g, 28, h.y + 6, 23, 14, 'a');
  for (let i = 0; i < 6; i++)
    poly(
      g,
      [
        [14 + i * 5, h.y - 2],
        [12 + i * 5.5, 1 + (i % 2) * 3],
        [19 + i * 5, h.y - 2],
      ],
      'a',
    );
  if (back) {
    rect(g, h.x, h.y + 2, 40, 18, 'a');
    for (let y = h.y + 20; y < h.y + 30; y++)
      hline(g, h.x + (y - h.y - 20), h.x + 39 - (y - h.y - 20), y, 'a');
  } else {
    faceWindow(g, h, 10, 6);
    poly(
      g,
      [
        [h.x - 4, h.y + 4],
        [h.x + 6, h.y + 6],
        [h.x + 9, h.y + 35],
        [h.x - 3, h.y + 33],
      ],
      'a',
    );
    poly(
      g,
      [
        [h.x + 44, h.y + 4],
        [h.x + 34, h.y + 6],
        [h.x + 31, h.y + 35],
        [h.x + 43, h.y + 33],
      ],
      'a',
    );
    poly(
      g,
      [
        [h.x + 4, h.y + 3],
        [h.x + 38, h.y + 2],
        [h.x + 36, h.y + 9],
        [h.x + 14, h.y + 10],
        [h.x + 4, h.y + 14],
      ],
      'a',
    );
  }
  map(g, (c, x, y) => c === 'a' && (x + Math.round(y / 5)) % 8 === 0 && 'h');
  strands(g, 'a', 'd', 7, 5);
  shine(g, 'a', 'l', 28, h.y + 6, 22, 13, 2);
});

const eboy = hair(48, 8, 26, (g, back, h) => {
  ellipse(g, 24, h.y + 10, 22, 14, 'a');
  if (back) rect(g, h.x, h.y + 6, 40, 20, 'a');
  else {
    faceWindow(g, h, 9, 3);
    // middle part, curtains to the temples
    poly(
      g,
      [
        [h.x + 19, h.y + 1],
        [h.x + 2, h.y + 8],
        [h.x + 1, h.y + 21],
        [h.x + 6, h.y + 17],
        [h.x + 10, h.y + 12],
        [h.x + 19, h.y + 7],
      ],
      'a',
    );
    poly(
      g,
      [
        [h.x + 21, h.y + 1],
        [h.x + 38, h.y + 8],
        [h.x + 39, h.y + 21],
        [h.x + 34, h.y + 17],
        [h.x + 30, h.y + 12],
        [h.x + 21, h.y + 7],
      ],
      'a',
    );
    vline(g, 24, 1, h.y + 6, 'd');
  }
  strands(g, 'a', 'd', 5, 3);
  shine(g, 'a', 'l', 24, h.y + 10, 21, 13, 2);
});

const lockdown = hair(58, 12, 38, (g, back, h) => {
  ellipse(g, 29, h.y + 14, 25, 20, 'a');
  for (let i = 0; i < 26; i++) {
    const t = (i / 26) * Math.PI * 2;
    const r = 22 + noise(i, 1, 8) * 5;
    disk(g, 29 + Math.cos(t) * r, h.y + 14 + Math.sin(t) * r * 0.8, 3 + noise(i, 2, 8) * 3, 'a');
  }
  if (!back) {
    faceWindow(g, h, 10, 5);
    for (const [x0, x1, len] of [
      [12, 9, 17],
      [18, 19, 14],
      [27, 30, 16],
    ] as [number, number, number][])
      line(g, h.x + x0, h.y + 4, h.x + x1, h.y + len, 'a', 2);
  }
  rect(g, 0, g.length - 2, 58, 2, '.');
  map(g, (c, x, y) => c === 'a' && y < h.y + 4 && noise(x >> 1, y, 21) < 0.06 && 'g');
  strands(g, 'a', 'd', 4, 2);
  shine(g, 'a', 'l', 29, h.y + 14, 24, 19, 2);
});

const pastel = hair(52, 4, 48, (g, back, h) => {
  ellipse(g, 26, 18, 23, 16, 'a');
  for (let y = h.y + 8; y < g.length; y++) {
    const wv = Math.round(Math.sin(y / 4) * 1.2);
    hline(g, h.x - 4 + wv, h.x + 6, y, 'a');
    hline(g, h.x + 33, h.x + 43 + wv, y, 'a');
    if (back) hline(g, h.x, h.x + 39, y, 'a');
  }
  if (!back) faceWindow(g, h, 9, 6);
  map(g, (c, x, y) => c === 'a' && y >= g.length - 3 && x % 4 === 0 && '.');
  strands(g, 'a', 'd', 4, 5, h.y + 4);
  shine(g, 'a', 'l', 26, 18, 22, 15, 2);
  // rainbow bands from top to bottom
  const bands = 'poygbv';
  map(g, (c, x, y) => {
    const b = bands[Math.floor(y / 9) % bands.length];
    return c === 'a' ? b : c === 'd' ? b.toUpperCase() : null;
  });
});

/** A polished bald head – f: the sparkle (0 none … 2 big). */
const bald = (f: number) =>
  hair(40, 8, 14, (g, back, h) => {
    ellipse(g, 13, h.y + 6, 6, 2.4, 'w');
    put(g, 21, h.y + 3, 'w');
    put(g, 22, h.y + 3, 'w');
    if (back) return;
    const s = [0, 1, 3, 1][f];
    if (!s) return;
    const [cx, cy] = [27, h.y + 1];
    for (let i = -s; i <= s; i++) {
      put(g, cx + i, cy, 'W');
      put(g, cx, cy + i, 'W');
    }
    if (s > 2) {
      put(g, cx - 1, cy - 1, 'y');
      put(g, cx + 1, cy + 1, 'y');
      put(g, cx + 1, cy - 1, 'y');
      put(g, cx - 1, cy + 1, 'y');
    }
  });

// ================================================================== glasses
// (the glasses slot also takes masks, beards and other things for the face)

/** "Deal with it": the glasses drop down from above (o = offset in rows). */
const dealWithIt = (o: number) => {
  const g = grid(36, 30);
  rect(g, 1, o, 34, 2, 'k');
  for (const x0 of [3, 20]) {
    rect(g, x0, o + 2, 13, 3, 'k');
    rect(g, x0 + 1, o + 5, 11, 1, 'k');
    rect(g, x0 + 2, o + 6, 9, 1, 'k');
    put(g, x0 + 2, o + 2, 'w');
    put(g, x0 + 3, o + 3, 'w');
    put(g, x0 + 5, o + 2, 'w');
    put(g, x0 + 6, o + 3, 'w');
  }
  return toRows(g);
};
const DWI_KEYS = [0, 6, 12, 18, 22, ...Array(19).fill(22)];

/** Laser eyes (f: beam flicker). The grid is 64 wide, the head starts at column 12. */
const laserEyes = (f: number) => {
  const g = grid(64, 14);
  const eyes: Pt[] = [
    [26.5, 7.5],
    [37.5, 7.5],
  ];
  const thick = [3, 2, 4][f];
  line(g, eyes[0][0], eyes[0][1], 0, 12, 'r', thick);
  line(g, eyes[1][0], eyes[1][1], 63, 12, 'r', thick);
  line(g, eyes[0][0], eyes[0][1], 0, 12, f === 1 ? 'R' : 'w');
  line(g, eyes[1][0], eyes[1][1], 63, 12, f === 1 ? 'R' : 'w');
  for (const [x, y] of eyes) {
    disk(g, x, y, f === 2 ? 4 : 3.2, 'r');
    disk(g, x, y, 1.6, 'w');
  }
  return toRows(g);
};

/** Googly eyes: the pupils roll around (f = 0…3). */
const googly = (f: number) => {
  const g = grid(36, 14);
  const off: Pt[][] = [
    [
      [0, 2.6],
      [1, 2.4],
    ],
    [
      [2.4, 0.5],
      [-2, 1.5],
    ],
    [
      [-2.2, 1],
      [2.4, -1],
    ],
    [
      [1, -2],
      [-1, 2.6],
    ],
  ];
  [
    [9, 7],
    [27, 7],
  ].forEach(([cx, cy], i) => {
    disk(g, cx, cy, 6.6, 'k');
    disk(g, cx, cy, 5.6, 'w');
    const [dx, dy] = off[f][i];
    disk(g, cx + dx, cy + dy, 2.7, 'k');
    put(g, cx - 3, cy - 3, 'W');
    put(g, cx - 2, cy - 4, 'W');
  });
  return toRows(g);
};

const pornstache = () => {
  const g = grid(32, 9);
  ellipse(g, 11, 4, 8, 2.8, 'm');
  tube(g, [5, 5], [1, 6], [1, 1], 1.7, 0.7, 'm');
  map(g, (c, x, y) => c === 'm' && y >= 5 && x > 4 && 'n');
  map(g, (c, x, y) => c === 'm' && at(g, x, y - 1) === '.' && 'l');
  for (let x = 7; x < 16; x += 2) put(g, x, 6, 'n');
  symmetric(g);
  put(g, 15, 2, '.');
  put(g, 16, 2, '.');
  return toRows(g);
};

const groucho = () => {
  const g = grid(36, 22);
  for (const x0 of [3, 20]) {
    rect(g, x0, 0, 13, 3, 'k');
    for (let x = x0; x < x0 + 13; x += 2) put(g, x, 3, 'k');
    rect(g, x0, 5, 13, 9, 'f');
    rect(g, x0 + 2, 7, 9, 5, '.');
  }
  rect(g, 16, 7, 4, 2, 'f');
  ellipse(g, 18, 14, 4, 5, 'n');
  map(g, (c, x, y) => c === 'n' && x > 19 && y > 13 && 'N');
  put(g, 16, 12, 'w');
  ellipse(g, 18, 19.5, 10, 2.6, 'k');
  for (let x = 9; x < 28; x += 2) put(g, x, 21, 'k');
  return toRows(g);
};

/** Definitely not a famous steam-powered robot. Covers the whole face. */
const robotMask = () => {
  const g = grid(40, 36);
  rect(g, 0, 0, 40, 36, 'm');
  for (const [x, y] of [
    [0, 0],
    [1, 0],
    [2, 0],
    [0, 1],
    [0, 2],
    [1, 1],
    [3, 0],
    [0, 3],
  ] as Pt[])
    for (const [fx, fy] of [
      [x, y],
      [39 - x, y],
      [x, 35 - y],
      [39 - x, 35 - y],
    ] as Pt[])
      put(g, fx, fy, '.');
  hline(g, 3, 36, 0, 'l');
  rect(g, 3, 4, 34, 3, 'M');
  vline(g, 2, 2, 33, 'l');
  vline(g, 37, 2, 33, 'M');
  for (const cx of [12, 28]) {
    disk(g, cx, 14, 6.4, 'k');
    disk(g, cx, 14, 5, 'e');
    disk(g, cx, 14, 3, 'i');
    put(g, cx - 2, 12, 'w');
    put(g, cx - 1, 11, 'w');
  }
  rect(g, 8, 23, 24, 10, 'l');
  rect(g, 9, 24, 22, 8, 'k');
  for (let x = 11; x < 30; x += 3) vline(g, x, 24, 31, 'M');
  for (const [x, y] of [
    [4, 9],
    [35, 9],
    [4, 31],
    [35, 31],
    [20, 8],
  ] as Pt[]) {
    put(g, x, y, 'r');
    put(g, x + 1, y, 'M');
  }
  return toRows(g);
};

const aviators = () => {
  const g = grid(36, 12);
  for (const s of [0, 1]) {
    const cx = s ? 26 : 10;
    ellipse(g, cx, 5, 8.6, 6, 'y');
    poly(
      g,
      [
        [cx - 8, 3],
        [cx + 8, 3],
        [cx + (s ? -6 : 6), 11.5],
      ],
      'y',
    );
    ellipse(g, cx, 5, 7.4, 4.8, 'g');
    poly(
      g,
      [
        [cx - 6.6, 4],
        [cx + 6.6, 4],
        [cx + (s ? -5 : 5), 10],
      ],
      'g',
    );
  }
  map(g, (c, x, y) => c === 'g' && y < 4 && 'G');
  hline(g, 17, 19, 1, 'y');
  hline(g, 17, 19, 3, 'y');
  put(g, 6, 3, 'w');
  put(g, 22, 3, 'w');
  put(g, 7, 4, 'w');
  put(g, 23, 4, 'w');
  return toRows(g);
};

const sleepMask = () => {
  const g = grid(38, 11);
  ellipse(g, 19, 5.5, 17, 5.5, 'p');
  rect(g, 0, 4, 38, 2, 'P');
  ellipse(g, 19, 5.5, 17, 5.5, 'p', 'P');
  for (const cx of [11, 27]) {
    for (let x = -4; x <= 4; x++) put(g, cx + x, 5 + Math.round((x * x) / 8), 'k');
    for (const x of [-3, 0, 3]) put(g, cx + x, 8 + (x ? 0 : 1), 'k');
  }
  return toRows(g);
};

// =================================================================== outfits

type Torso = (w: number) => string[];
const tank = (g: Grid, w: number, ch: string) => {
  for (let y = 0; y < TH; y++) {
    if (y < 6) {
      hline(g, 3, 5, y, ch);
      hline(g, w - 6, w - 4, y, ch);
    } else hline(g, 1, w - 2, y, ch);
  }
  for (let y = 6; y < 10; y++)
    for (let x = 6; x < w - 6; x++)
      if (y - 6 < 3 - Math.abs(x - w / 2) / (w / 6)) put(g, x, y, 's');
};

const uglyXmas =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 'r');
    const c = w / 2;
    rect(g, 0, 0, w, 2, 'g');
    for (let x = 0; x < w; x++) {
      const z = Math.abs((x % 6) - 3);
      put(g, x, 4 + z, 'g');
      put(g, x, 5 + z, 'w');
      put(g, x, 18 + z, 'g');
      put(g, x, 19 + z, 'w');
    }
    if (!back) {
      disk(g, c - 0.5, 14, 3.6, 'b');
      line(g, c - 3, 11, c - 6, 9, 'b');
      line(g, c - 5, 10, c - 6, 12, 'b');
      line(g, c + 2, 11, c + 5, 9, 'b');
      line(g, c + 4, 10, c + 5, 12, 'b');
      put(g, c - 2, 13, 'k');
      put(g, c + 1, 13, 'k');
      disk(g, c - 0.5, 15.5, 1.4, 'n');
      if (w >= 24)
        for (const x of [3, w - 4]) {
          put(g, x, 13, 'w');
          put(g, x - 1, 13, 'w');
          put(g, x + 1, 13, 'w');
          put(g, x, 12, 'w');
          put(g, x, 14, 'w');
        }
    } else
      for (let x = 2; x < w; x += 5) {
        put(g, x, 13, 'w');
        put(g, x + 2, 15, 'w');
      }
    rect(g, 0, 25, w, 3, 'g');
    for (let x = 1; x < w; x += 3) put(g, x, 26, 'w');
    return toRows(g);
  };

const hawaii =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 't');
    const c = w / 2;
    for (let y = 2; y < TH; y += 6) {
      for (let x = ((y / 6) % 2) * 3 + 1; x < w; x += 6) {
        put(g, x, y, 'y');
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as Pt[])
          put(g, x + dx, y + dy, 'p');
        put(g, x + 2, y + 2, 'l');
      }
    }
    if (!back) {
      poly(
        g,
        [
          [c - 5, 0],
          [c, 8],
          [c + 5, 0],
        ],
        's',
      );
      line(g, c - 6, 0, c - 1, 8, 'w');
      line(g, c + 5, 0, c, 8, 'w');
      vline(g, c - 1, 9, 27, 'T');
      for (let y = 11; y < 27; y += 5) put(g, c, y, 'w');
    } else rect(g, c - 6, 0, 12, 2, 'T');
    return toRows(g);
  };

const malle =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 's');
    tank(g, w, 'w');
    if (back) {
      for (let y = 6; y < 9; y++)
        for (let x = 6; x < w - 6; x++) if (at(g, x, y) === 's') put(g, x, y, 'w');
    } else {
      // the year of the legendary trip, big on the chest
      const c = w / 2;
      text(g, '2016', c, 11, w >= 32 ? 2 : 1, 'r', 2);
      hline(g, 2, w - 3, 23, 'R');
    }
    for (const x of [1, w - 2]) ellipse(g, x, 12, 2.2, 3, 'Y', 'w');
    return toRows(g);
  };

const jga =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 'p');
    const c = w / 2;
    const s = w >= 24 ? 2 : 1;
    rect(g, c - 4, 0, 8, 2, 'P');
    text(g, back ? '69' : 'JGA', c, back ? 6 : 7, s, 'w');
    if (!back) heart(g, Math.round(c - 2.5), 20, 'r');
    hline(g, 0, w - 1, TH - 1, 'P');
    return toRows(g);
  };

const feinripp =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 's');
    tank(g, w, 'w');
    map(g, (ch, x) => ch === 'w' && x % 2 === 0 && 'W');
    const c = w / 2;
    if (!back) {
      disk(g, c - 3, 15, 2.2, 'r');
      vline(g, c - 3, 17, 19, 'r');
      disk(g, c + 3.5, 20, 1.2, 'y');
    }
    // the belly peeks out
    for (let x = 2; x < w - 2; x++) vline(g, x, 25 + (Math.abs(x - c) > w / 3 ? 1 : 0), 27, 's');
    if (!back) put(g, c - 1, 26, 'n');
    return toRows(g);
  };

const chestHair =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 's');
    const c = w / 2;
    if (back) {
      map(g, (ch, x, y) => noise(x, y, 31) < 0.12 && 'h');
      return toRows(g);
    }
    line(g, 2, 9, c - 2, 10, 'n');
    line(g, w - 3, 9, c + 1, 10, 'n');
    if (w >= 24) {
      put(g, c - 6, 8, 'n');
      put(g, c + 5, 8, 'n');
    }
    map(g, (ch, x, y) => {
      const d = Math.abs(x + 0.5 - c) / (w / 2);
      const p = y < 14 ? 0.55 - d * 0.6 : Math.abs(x + 0.5 - c) < 2 ? 0.5 : 0;
      return noise(x, y, 17) < p && 'h';
    });
    for (let i = 0; i <= 40; i++) {
      const [x, y] = bez([2, 0], [c, 12], [w - 3, 0], i / 40);
      put(g, x, y, i % 3 ? 'y' : 'Y');
    }
    disk(g, c - 0.5, 7, 1.4, 'y');
    return toRows(g);
  };

const tieOnly =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 's');
    const c = w / 2;
    poly(
      g,
      [
        [c - 6, 0],
        [c - 2, 0],
        [c - 1, 2],
        [c - 4, 3],
      ],
      'w',
    );
    poly(
      g,
      [
        [c + 6, 0],
        [c + 2, 0],
        [c + 1, 2],
        [c + 4, 3],
      ],
      'w',
    );
    if (back) {
      rect(g, c - 6, 0, 12, 2, 'w');
      return toRows(g);
    }
    rect(g, c - 2, 1, 4, 3, 't');
    poly(
      g,
      [
        [c - 2, 4],
        [c + 2, 4],
        [c + 3, 18],
        [c, 21],
        [c - 3, 18],
      ],
      't',
    );
    map(g, (ch, x, y) => ch === 't' && y > 4 && (x + y) % 4 === 0 && 'T');
    put(g, c + 3, 22, 'n');
    return toRows(g);
  };

const tracksuit =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 'p');
    const c = w / 2;
    map(g, (ch, x, y) => y < 9 - x * 0.25 && 't');
    line(g, -2, 18, w + 2, 7, 'k', 3);
    map(g, (ch, x, y) => ch === 'p' && noise(x >> 1, y, 2) < 0.12 && 'l');
    rect(g, 0, 0, w, 2, 'P');
    if (!back) {
      vline(g, c, 0, 27, 's');
      rect(g, c - 1, 3, 2, 3, 's');
    }
    rect(g, 0, 25, w, 3, 'P');
    return toRows(g);
  };

const beerBelly =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 'g');
    const c = w / 2;
    rect(g, 0, 0, w, 2, 'G');
    for (let x = 0; x < w; x++) {
      const hem = 17 + Math.round((Math.abs(x + 0.5 - c) / c) * 3);
      for (let y = hem + 1; y < TH; y++) put(g, x, y, 's');
      put(g, x, hem, 'G');
    }
    if (back) return toRows(g);
    ellipse(g, c, 26, c - 1, 4, 'S', 's');
    put(g, c - 1, 23, 'n');
    rect(g, c - 3, 6, 6, 7, 'y');
    rect(g, c - 3, 5, 6, 2, 'w');
    vline(g, c + 3, 8, 11, 'k');
    put(g, c + 4, 8, 'k');
    put(g, c + 4, 11, 'k');
    return toRows(g);
  };

const bathrobe =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 'w');
    const c = w / 2;
    map(g, (ch, x, y) => noise(x, y, 9) < 0.25 && 'W');
    if (!back) {
      poly(
        g,
        [
          [c - 4, 0],
          [c, 14],
          [c + 4, 0],
        ],
        's',
      );
      map(g, (ch, x, y) => ch === 's' && noise(x, y, 4) < 0.25 && 'h');
      line(g, c - 6, 0, c - 1, 15, 'W', 2);
      line(g, c + 5, 0, c, 15, 'W', 2);
      for (const x of [2, w - 7]) {
        rect(g, x, 19, 5, 5, 'W');
        hline(g, x, x + 4, 19, 'w');
      }
    }
    rect(g, 0, 15, w, 2, 'b');
    if (!back) {
      rect(g, c + 2, 14, 3, 4, 'b');
      line(g, c + 3, 18, c + 2, 23, 'b');
      line(g, c + 4, 18, c + 6, 22, 'b');
    }
    return toRows(g);
  };

/** The lime-green sling swimsuit. Very nice. */
const mankini =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 's');
    const c = w / 2;
    map(
      g,
      (ch, x, y) =>
        y > 4 && y < 15 && Math.abs(x + 0.5 - c) < w / 4 && noise(x, y, 5) < 0.14 && 'h',
    );
    if (back) {
      for (const x of [3, w - 5]) rect(g, x, 0, 2, 23, 'g');
      poly(
        g,
        [
          [3, 22],
          [w - 3, 22],
          [c + 1, TH],
          [c - 1, TH],
        ],
        'g',
      );
      vline(g, c - 1, 24, 27, 'n');
      return toRows(g);
    }
    line(g, 3.5, 0, c - 1.5, 23, 'g', 2);
    line(g, w - 4.5, 0, c + 0.5, 23, 'g', 2);
    poly(
      g,
      [
        [c - 4, 22],
        [c + 4, 22],
        [c + 2.5, TH],
        [c - 2.5, TH],
      ],
      'g',
    );
    ellipse(g, c, 25, 2.2, 2, 'l', 'g');
    return toRows(g);
  };

/** Fully covered: a check mark right on each nipple, signal bars below. */
const nippleShirt =
  (back: boolean): Torso =>
  (w) => {
    // a plain tee with two round holes cut out – the nipples look through (South Park style)
    const g = grid(w, TH, 'w');
    const c = w / 2;
    rect(g, c - 4, 0, 8, 2, 'W');
    hline(g, 0, w - 1, TH - 1, 'W');
    if (back) return toRows(g);
    const d = w >= 32 ? 8 : w >= 24 ? 6 : 4;
    const r = w >= 32 ? 4.2 : w >= 24 ? 3.6 : 2.8;
    for (const cx of [c - d, c + d]) {
      // the cut edge (darker, a bit frayed), the bare chest, the nipple
      disk(g, cx, 9, r + 1, 'K');
      disk(g, cx, 9, r, 's');
      disk(g, cx, 9.3, r >= 3.5 ? 1.8 : 1.3, 'n');
      put(g, Math.floor(cx), 9, 'N');
      put(g, Math.floor(cx - r * 0.5), Math.floor(9 - r * 0.6), 'l');
      for (const a of [0.4, 2.1, 3.7, 5.2])
        put(
          g,
          Math.round(cx + Math.cos(a) * (r + 1.4)),
          Math.round(9 + Math.sin(a) * (r + 1.4)),
          'K',
        );
    }
    return toRows(g);
  };

/** A T-shirt with a tuxedo printed on it (prom, budget edition). */
const tuxedoTee =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 'k');
    const c = w / 2;
    if (back) {
      rect(g, 0, 0, w, 2, 'K');
      return toRows(g);
    }
    poly(
      g,
      [
        [c - 5, 0],
        [c + 5, 0],
        [c + 1, 20],
        [c - 1, 20],
      ],
      'w',
    );
    line(g, c - 5, 0, c - 1, 20, 'K');
    line(g, c + 4, 0, c, 20, 'K');
    poly(
      g,
      [
        [c - 4, 1],
        [c, 3],
        [c - 4, 5],
      ],
      'b',
    );
    poly(
      g,
      [
        [c + 3, 1],
        [c - 1, 3],
        [c + 3, 5],
      ],
      'b',
    );
    for (const y of [8, 12, 16]) put(g, c - 1, y, 'b');
    if (w >= 24) rect(g, 2, 7, 3, 2, 'w');
    // printed a little crooked: the shirt shows through at the hem
    hline(g, 0, w - 1, TH - 1, 'G');
    return toRows(g);
  };

const banana =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 'y');
    const c = w / 2;
    map(g, (ch, x) => x > w * 0.7 && 'Y');
    map(g, (ch, x) => x < 2 && 'l');
    for (const [x, y] of [
      [c - 4, 6],
      [c + 3, 13],
      [c - 2, 19],
      [c + 5, 23],
      [3, 11],
    ] as Pt[]) {
      put(g, x, y, 'b');
      put(g, x + 1, y, 'b');
    }
    if (!back)
      for (const x of [Math.round(w * 0.35), Math.round(w * 0.68)]) vline(g, x, 2, 27, 'Y');
    rect(g, c - 2, 0, 4, 2, 'b');
    return toRows(g);
  };

/** Hi-vis vest – and from behind the famous builder's crack. */
const builder =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 'o');
    const c = w / 2;
    if (!back) {
      poly(
        g,
        [
          [c - 4, 0],
          [c + 4, 0],
          [c, 7],
        ],
        'g',
      );
      vline(g, c - 1, 7, 23, 'O');
    }
    for (const y of [12, 19]) rect(g, 0, y, w, 2, 'r');
    if (!back) for (const x of [3, w - 5]) rect(g, x, 0, 2, 12, 'r');
    rect(g, 0, 23, w, 5, 'j');
    if (back) {
      rect(g, c - 5, 22, 10, 3, 's');
      vline(g, c - 1, 23, 25, 'n');
      hline(g, 0, w - 1, 25, 'J');
    }
    return toRows(g);
  };

/** Bachelorette party classic: rubber boobs with a leopard bikini. */
const rubberBoobs =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 's');
    const c = w / 2;
    for (const x of [2, w - 4]) vline(g, x, 0, 4, 'S');
    if (back) {
      hline(g, 0, w - 1, 9, 'p');
      rect(g, c - 1, 8, 2, 3, 'p');
      return toRows(g);
    }
    const d = w >= 24 ? 5.5 : 4;
    const r = w >= 24 ? 5.2 : 4;
    for (const cx of [c - d, c + d]) {
      disk(g, cx, 10, r, 'S');
      disk(g, cx - 0.5, 9.5, r - 0.8, 's');
      ellipse(g, cx, 9, r - 1, 2.6, 'p');
      map(g, (ch, x, y) => ch === 'p' && noise(x, y, 13) < 0.3 && 'k');
      put(g, cx - 2, 7, 'w');
    }
    line(g, 2, 0, c - d, 7, 'p');
    line(g, w - 3, 0, c + d, 7, 'p');
    put(g, c - 0.5, 18, 'n');
    return toRows(g);
  };

const dirndl =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 'r');
    const c = w / 2;
    rect(g, 0, 0, w, 6, 'w');
    if (!back) {
      ellipse(g, c, 0, w / 2 - 3, 4, 's', 'w');
      rect(g, 2, 6, w - 4, 12, 'g');
      for (let y = 7; y < 17; y += 3) {
        line(g, c - 2, y, c + 1, y + 2, 'y');
        line(g, c + 1, y, c - 2, y + 2, 'y');
      }
      rect(g, c - 5, 17, 10, 11, 'a');
      map(g, (ch, x, y) => ch === 'a' && (x + y) % 4 === 0 && 'A');
      rect(g, c + 3, 16, 3, 2, 'a');
    } else {
      rect(g, 2, 6, w - 4, 12, 'g');
      rect(g, c - 6, 15, 12, 2, 'a');
    }
    map(g, (ch, x, y) => ch === 'r' && y > 18 && x % 3 === 0 && 'R');
    return toRows(g);
  };

/** One muscle too many: the shirt burst open. */
const burstShirt =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH, 'p');
    const c = w / 2;
    map(g, (ch, x, y) => {
      const n = noise(x >> 2, y >> 2, back ? 19 : 23);
      return (n < 0.16 || (y > 24 && noise(x, 0, 3) < 0.5)) && 's';
    });
    if (!back) {
      line(g, 3, 7, c - 2, 10, 'n');
      line(g, w - 4, 7, c + 1, 10, 'n');
      vline(g, c - 1, 12, 22, 'n');
    }
    map(g, (ch, x, y) => ch === 'p' && (at(g, x, y + 1) === 's' || at(g, x - 1, y) === 's') && 'P');
    return toRows(g);
  };

// ===================================================================== pants
// art.torso(w) is the part over the torso (from torso row `y` on, it may reach below the torso).

/** The street-comedy classic: very well packed trousers. */
const bulge =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, 24);
    const c = w / 2;
    rect(g, 0, 0, w, 8, 'k');
    rect(g, 0, 1, w, 2, 'b');
    rect(g, c - 2, 1, 4, 2, 'y');
    if (back) {
      for (const x of [2, w - 8]) {
        rect(g, x, 4, 6, 4, 'K');
        rect(g, x + 1, 4, 4, 3, 'k');
      }
      return toRows(g);
    }
    vline(g, c - 1, 3, 8, 'K');
    // the bulge: from the crotch down along one leg, almost to the knee
    const shape = grid(w, 24);
    tube(shape, [c - 0.5, 6], [c + 1, 14], [c + 4.5, 21], 4.6, 3.4, 'k');
    shape.forEach((row, y) =>
      row.forEach((ch, x) => {
        if (ch !== '.') put(g, x, y, ch);
      }),
    );
    // light from the top left, a deep shadow on the right, folds round it
    map(
      g,
      (ch, x, y) =>
        ch === 'k' && y > 7 && (at(shape, x - 1, y) === '.' || at(shape, x - 2, y) === '.') && 'l',
    );
    map(
      g,
      (ch, x, y) =>
        ch === 'k' && y > 7 && (at(shape, x + 1, y) === '.' || at(shape, x + 2, y) === '.') && 'K',
    );
    map(g, (ch, x, y) => ch === 'k' && y > 7 && at(shape, x, y + 1) === '.' && 'K');
    for (const [x0, y0, x1, y1] of [
      [c - 4, 9, c - 1, 11],
      [c - 4, 13, c, 14],
      [c + 6, 12, c + 4, 15],
    ])
      line(g, x0, y0, x1, y1, 'K');
    return toRows(g);
  };

const waistband =
  (rows: number, ch: string, more?: (g: Grid, w: number) => void): Torso =>
  (w) => {
    const g = grid(w, rows);
    rect(g, 0, 0, w, Math.min(rows, 4), ch);
    more?.(g, w);
    return toRows(g);
  };

const lederhose =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, TH);
    const c = w / 2;
    rect(g, 0, 20, w, 8, 'l');
    for (const x of [Math.max(1, c - 7), Math.min(w - 3, c + 5)]) rect(g, x, 0, 2, 20, 'b');
    if (back) {
      line(g, Math.max(1, c - 7), 6, Math.min(w - 3, c + 5), 14, 'b', 2);
      line(g, Math.min(w - 3, c + 5), 6, Math.max(1, c - 7), 14, 'b', 2);
      return toRows(g);
    }
    rect(g, Math.max(1, c - 7), 8, Math.min(w - 2, 14), 4, 'b');
    put(g, c - 1, 9, 'w');
    put(g, c, 10, 'w');
    put(g, c - 2, 10, 'w');
    put(g, c - 1, 11, 'w');
    put(g, c - 1, 10, 'y');
    rect(g, c - 5, 20, 10, 8, 'b');
    for (const x of [c - 5, c + 4]) {
      put(g, x, 20, 'y');
      put(g, x, 27, 'y');
    }
    for (let x = c - 3; x < c + 3; x += 2) put(g, x, 23, 'g');
    return toRows(g);
  };

const longJohns =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, back ? 16 : 8);
    rect(g, 0, 0, w, 8, 'a');
    map(g, (ch, x) => ch === 'a' && x % 2 === 0 && 'b');
    hline(g, 0, w - 1, 0, 'b');
    const c = w / 2;
    if (back) {
      // the famous flap at the back
      rect(g, c - 6, 4, 12, 11, 'a');
      rect(g, c - 6, 4, 12, 1, 'k');
      for (const x of [c - 4, c, c + 3]) put(g, x, 5, 'y');
    } else for (const y of [2, 5]) put(g, c, y, 'k');
    return toRows(g);
  };

const sagging =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, 10);
    rect(g, 0, 0, w, 5, 'w');
    for (let x = 1; x < w - 3; x += 6) heart(g, x, back ? 0 : 1, 'r');
    rect(g, 0, 5, w, 5, 'j');
    hline(g, 0, w - 1, 5, 'J');
    for (let x = 2; x < w; x += 6) vline(g, x, 5, 7, 'J');
    if (!back) put(g, w / 2, 6, 'y');
    return toRows(g);
  };

const hotpants =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, 11);
    rect(g, 0, 0, w, 8, 'j');
    hline(g, 0, w - 1, 0, 'J');
    if (!back) {
      put(g, w / 2, 2, 'y');
      vline(g, w / 2, 3, 7, 'J');
    }
    for (let x = 0; x < w; x++)
      if (noise(x, 1, 7) < 0.4) vline(g, x, 8, 8 + Math.floor(noise(x, 2, 7) * 3), 'w');
    return toRows(g);
  };

const speedo =
  (back: boolean): Torso =>
  (w) => {
    const g = grid(w, 10);
    const c = w / 2;
    rect(g, 0, 0, w, 6, 'r');
    if (!back) {
      ellipse(g, c, 6, 3, 3, 'r');
      put(g, c - 3, 2, 'y');
      put(g, c + 2, 3, 'y');
      put(g, 2, 3, 'y');
      put(g, w - 3, 2, 'y');
    } else ellipse(g, c, 5, c - 1, 3, 'r');
    hline(g, 0, w - 1, 0, 'R');
    return toRows(g);
  };

/** A pattern tile (tiled over legs or arms). */
const tile = (
  w: number,
  h: number,
  f: (x: number, y: number) => string,
  colors: Record<string, string>,
): PixelArt => {
  const g = grid(w, h);
  map(g, (c, x, y) => f(x, y));
  return P(toRows(g), colors, { flat: true });
};
const GALAXY = tile(
  12,
  12,
  (x, y) => {
    const n = noise(x, y, 41);
    return n < 0.05 ? 'w' : n < 0.25 ? 'p' : n < 0.4 ? 'b' : 'k';
  },
  { w: '#ffffff', p: '#7a3ab8', b: '#2a4ab0', k: '#1a1030' },
);
const PLAID = tile(
  8,
  8,
  (x, y) => (x === 0 || y === 0 ? 'r' : x === 4 || y === 4 ? 'g' : (x + y) % 2 ? 'a' : 'b'),
  { r: '#d8202a', g: '#2a6a3a', a: '#e8d8a0', b: '#d8c890' },
);
const RIBS = tile(2, 1, (x) => (x ? 'a' : 'b'), { a: '#f0e4cc', b: '#d8c8a8' });

// ===================================================================== boots

const SOCKS_SANDALS = [
  '....WWWWWWW.',
  '....rrrrrrr.',
  '....wwwwwww.',
  '....wwwwwww.',
  '....wwwwwww.',
  '....wwwwwww.',
  '..wwwwwwwww.',
  '.kwwwkkkwwwk',
  'wwwwwwwwwwww',
  '.kkkkkwwwkkk',
  'bbbbbbbbbbbb',
  'BBBBBBBBBBBB',
];
const CLOGS = [
  '.....GGGGGGGG',
  '...ggggggggGG',
  '.gghgghgggggG',
  'gggggggpggggg',
  'gghgghggggggg',
  'ggggggggggggg',
  'GGGGGGGGGGGGG',
  '.GGGGGGGGGGG.',
];
const BUFFALO = [
  '....wwwwwwww',
  '....wkwkwkww',
  '...wwkwkwkww',
  '.wwwwwwwwwww',
  'wwwwwwwwwwww',
  'wwwwwwwwwwww',
  'kkkkkkkkkkkk',
  'kKkKkKkKkKkk',
  'kkkkkkkkkkkk',
  'kwwwwwwwwwwk',
  'kkkkkkkkkkkk',
  'kKkKkKkKkKkk',
  'kkkkkkkkkkkk',
  'KKKKKKKKKKKK',
];
const HEELS = [
  '....rrrrrrr.',
  '....rRRRRRr.',
  '....rrrrrrr.',
  '.....rrrrrr.',
  '...rrrrrrrr.',
  '.rrrrrrrrrr.',
  'rrrrrrrr..rr',
  'kkkkkkk...rr',
  '..........rr',
  '..........kk',
];
const SLIDES = [
  '.....sssssss',
  '.....sssssss',
  '.....sssssss',
  'SsSsbbbbbbbb',
  'ssssbwbwbbbb',
  'ssssbwbwbbbb',
  'ssssbbbbbbbb',
  'kkkkkkkkkkkk',
  'KKKKKKKKKKKK',
];
const lightSneaker = (f: number) => [
  '....wwwwwww.',
  '...wwpwpwww.',
  '..wwwwwwwwww',
  '.wwppppwwwww',
  'wwwwwwpppwww',
  'wwwwwwwwwwww',
  [...'LLLLLLLLLLLL'].map((_, x) => 'rgb'[(x + f) % 3]).join(''),
  'kkkkkkkkkkkk',
];
const bunny = (f: number) => {
  const g = grid(15, 15);
  ellipse(g, 8, 10.5, 7, 4, 'p');
  if (f === 0) {
    ellipse(g, 4, 3.5, 1.6, 4, 'p');
    ellipse(g, 8, 3.5, 1.6, 4, 'p');
    vline(g, 4, 1, 5, 'q');
    vline(g, 8, 1, 5, 'q');
  } else {
    ellipse(g, 2.5, 6, 3.6, 1.5, 'p');
    ellipse(g, 7, 4.5, 1.6, 3.6, 'p');
    hline(g, 1, 4, 6, 'q');
    vline(g, 7, 2, 6, 'q');
  }
  put(g, 3, 9, 'k');
  put(g, 6, 9, 'k');
  put(g, 1, 11, 'r');
  hline(g, 1, 14, 14, 'w');
  return toRows(g);
};

// ====================================================================== capes

/** A cape (like the hero cape) that waves: f moves the folds and the hem. */
const wavyCape = (w: number, h: number, f: number, n = 4) => {
  const g = grid(w, h);
  for (let y = 0; y < h; y++) {
    const width = Math.min(w - 4, 24 + Math.round((y / (h - 1)) * (w - 28)) + (y < 4 ? 0 : 4));
    const sway = Math.round(Math.sin(y / 7 + (f * Math.PI) / 2) * (y / h) * 3);
    const pad = Math.floor((w - width) / 2) + sway;
    for (let x = pad; x < pad + width; x++) {
      const t = ((x - pad + 0.5) / width) * 5 + f / n;
      const fr = t - Math.floor(t);
      put(g, x, y, y > 5 && fr < 0.16 ? 'f' : y > 5 && fr < 0.3 ? 'L' : 'm');
    }
    if (y >= h - 2)
      for (let x = pad; x < pad + width; x++)
        if ((((x - pad) / width) * 5 + f / n) % 1 < 0.2 + (y === h - 1 ? 0.15 : 0))
          put(g, x, y, '.');
  }
  return g;
};

const flutterCape = (f: number, back: boolean) => {
  const g = wavyCape(52, 46, f);
  if (back) {
    // a lightning bolt
    poly(
      g,
      [
        [28, 8],
        [20, 22],
        [26, 22],
        [22, 34],
        [33, 18],
        [27, 18],
        [31, 8],
      ],
      'k',
    );
  }
  rect(g, 14, 0, 24, 2, 'k');
  return toRows(g);
};

const batWings = (f: number) => {
  const g = grid(62, 32);
  const tipY = [0, 7, 13, 7][f];
  const drop = [0, 2, 4, 2][f];
  const sh: Pt = [27, 6];
  const tip: Pt = [2, tipY];
  const fingers: Pt[] = [
    [6, 18 + drop],
    [13, 15 + drop],
    [19, 21 + drop / 2],
    [25, 18],
  ];
  poly(
    g,
    [
      sh,
      tip,
      fingers[0],
      [10, 20 + drop],
      fingers[1],
      [16, 22 + drop],
      fingers[2],
      [22, 23],
      fingers[3],
      [28, 22],
    ],
    'm',
  );
  map(g, (c, x, y) => c === 'm' && noise(x >> 1, y >> 1, 3) < 0.25 && 'M');
  line(g, sh[0], sh[1], tip[0], tip[1], 'b', 2);
  for (const p of fingers) line(g, (sh[0] + tip[0]) / 2 + 4, (sh[1] + tip[1]) / 2, p[0], p[1], 'b');
  symmetric(g);
  return toRows(g);
};

const showerCurtain = () => {
  const g = grid(44, 46);
  rect(g, 2, 2, 40, 44, 'w');
  for (let x = 4; x < 42; x += 5) {
    vline(g, x, 3, 45, 'f');
    put(g, x + 1, 1, 'r');
    put(g, x + 1, 0, 'r');
    put(g, x, 1, 'r');
    put(g, x + 2, 1, 'r');
  }
  for (const [x, y] of [
    [8, 10],
    [26, 16],
    [14, 28],
    [32, 34],
    [6, 38],
    [30, 4],
  ] as Pt[]) {
    ellipse(g, x + 3, y + 3, 3.5, 2.2, 'y');
    disk(g, x + 5, y, 1.8, 'y');
    put(g, x + 7, y, 'o');
    put(g, x + 8, y, 'o');
    put(g, x + 5, y - 1, 'k');
  }
  for (let x = 2; x < 42; x += 2) put(g, x, 45, '.');
  return toRows(g);
};

const blanketCape = () => {
  const g = wavyCape(52, 46, 0);
  map(
    g,
    (c, x, y) =>
      c !== '.' && (((x >> 2) + (y >> 2)) % 2 ? ((x >> 2) % 2 && (y >> 2) % 2 ? 'k' : 'R') : 'r'),
  );
  for (let x = 4; x < 48; x += 2) if (at(g, x, 45) !== '.') put(g, x, 45, 'w');
  return toRows(g);
};

const towelCape = (back: boolean) => {
  const g = grid(40, 40);
  for (let y = 0; y < 40; y++) {
    const width = 26 + Math.round((y / 39) * 12);
    const pad = Math.floor((40 - width) / 2);
    hline(g, pad, pad + width - 1, y, y % 8 < 4 ? 'b' : 'w');
  }
  for (let x = 1; x < 40; x += 2) put(g, x, 39, '.');
  if (!back) return toRows(g);
  rect(g, 18, 0, 4, 6, 'p');
  vline(g, 19, 0, 5, 'P');
  return toRows(g);
};

// ======================================================================= arms

const WATCH = ['.yyyyyy.', 'yywwwwyy', 'ywwkwwwy', 'ywwkkkwy', 'yywwwwyy', '.yyyyyy.'];
/** The anchor tattoo on the inflatable muscle arms (the arms themselves: ArmSpec.muscle). */
const ANCHOR = [
  '...k...',
  '..kwk..',
  '...k...',
  '.kkkkk.',
  '...k...',
  'k..k..k',
  'kk.k.kk',
  '.kkkkk.',
  '..kkk..',
];
const BANDS = ['rrrrrrr', 'yyyyyyy', 'ggggggg', 'bbbbbbb', 'p.ppppp'];
const FLOATIES = (() => {
  const g = grid(12, 9);
  ellipse(g, 6, 4.5, 6, 4.5, 'o');
  ellipse(g, 6, 3, 4.5, 1.6, 'w', 'o');
  rect(g, 9, 5, 2, 2, 'O');
  return toRows(g);
})();
const BOXING = (() => {
  const g = grid(10, 10);
  ellipse(g, 5, 4, 4.9, 4.3, 'r');
  ellipse(g, 1.5, 5, 1.6, 2, 'r');
  rect(g, 1, 7, 8, 3, 'w');
  hline(g, 3, 6, 8, 'k');
  put(g, 3, 1, 'l');
  put(g, 4, 1, 'l');
  return toRows(g);
})();
const CUFF = ['yYyYyYyY', 'yyyyyyyy', 'yyyyyyyy'];
const TRIBAL = tile(
  8,
  10,
  (x, y) =>
    [
      'k......k',
      '.k....k.',
      '..kkkk..',
      '...kk...',
      '........',
      '...k....',
      '..k.k...',
      '.k...k..',
      'k.....kk',
      '........',
    ][y][x] === 'k'
      ? 'k'
      : '.',
  { k: '#1a1418' },
);
const HAIRY = tile(4, 4, (x, y) => (['h...', '..h.', '.h..', '...h'][y][x] === 'h' ? 'h' : '.'), {
  h: '#2a1a0e',
});

/** Gadgets (held in one hand) */
const BEER = [
  '..yy..',
  '..gg..',
  '..gg..',
  '..gg..',
  '..gl..',
  '.gglg.',
  'gglggg',
  'gglggg',
  'gglggg',
  'wwwwww',
  'wrrrrw',
  'wwwwww',
  'gglggg',
  'gglggg',
  'gglggg',
  'gglggg',
  'gglggg',
  '.gggg.',
];
const cat = (k: number) => {
  const g = grid(28, 17);
  ellipse(g, 15, 10.5, 9, 5, 'c');
  disk(g, 6, 8, 4.6, 'c');
  poly(
    g,
    [
      [2, 6],
      [2, 0.5],
      [6, 4],
    ],
    'c',
  );
  poly(
    g,
    [
      [6.5, 4],
      [10, 0.5],
      [10, 6],
    ],
    'c',
  );
  put(g, 3, 3, 'p');
  put(g, 8, 3, 'p');
  for (let x = 12; x < 23; x += 3) line(g, x, 6, x - 1, 10, 'o');
  const tails: [Pt, Pt][] = [
    [
      [27, 6],
      [25, 0],
    ],
    [
      [28, 9],
      [27, 3],
    ],
    [
      [28, 12],
      [26, 7],
    ],
  ];
  const [b, c] = tails[k % 3];
  tube(g, [22, 10], b, c, 1.6, 1.1, 'c');
  ellipse(g, 7, 15, 2, 1.5, 'w');
  ellipse(g, 11, 15, 2, 1.5, 'w');
  if (k === 3) {
    hline(g, 3, 4, 8, 'k');
    hline(g, 7, 8, 8, 'k');
  } else {
    rect(g, 3, 7, 2, 2, 'k');
    rect(g, 7, 7, 2, 2, 'k');
    put(g, 3, 7, 'l');
    put(g, 7, 7, 'l');
  }
  put(g, 6, 10, 'p');
  return toRows(g);
};
const coffee = (f: number) => {
  const g = grid(9, 19);
  poly(
    g,
    [
      [0, 8],
      [8, 8],
      [7, 18.5],
      [1, 18.5],
    ],
    'w',
  );
  rect(g, 0, 6, 9, 3, 'k');
  hline(g, 1, 7, 5, 'k');
  rect(g, 0, 11, 9, 4, 'b');
  map(g, (c, x, y) => c === 'b' && (x < 1 || x > 7) && '.');
  for (const [x0, ph] of [
    [2, 0],
    [6, 2],
  ] as Pt[])
    for (let i = 0; i < 5; i++)
      put(g, x0 + Math.round(Math.sin((i + f * 2 + ph) / 1.4) * 1.2), i, 'v');
  return toRows(g);
};
/** Bombenstimmung trophy: a round bomb with a burning, sparking fuse. */
const fuseBomb = (f: number) => {
  const g = grid(23, 30);
  disk(g, 10, 20, 8.6, 'k');
  ellipse(g, 7, 16.5, 3, 2.2, 'g', 'k');
  put(g, 6, 15, 'w');
  put(g, 7, 15, 'w');
  rect(g, 7, 9, 7, 3, 'm');
  hline(g, 7, 13, 9, 'M');
  // the fuse burns down a little every other frame
  const fuse: Pt[] = [
    [12, 8],
    [13, 7],
    [14, 6],
    [15, 5],
    [16, 4],
    [16, 3],
  ];
  const n = fuse.length - (f % 2);
  for (let i = 0; i < n; i++) put(g, fuse[i][0], fuse[i][1], 'f');
  const [ex, ey] = fuse[n - 1];
  // sparks around the end of the fuse
  const sparks: Pt[][] = [
    [
      [0, -1],
      [1, -2],
      [-1, -1],
      [2, 0],
      [-2, -2],
    ],
    [
      [1, -1],
      [-1, -2],
      [2, 1],
      [0, -3],
      [3, -1],
    ],
    [
      [-1, -1],
      [2, -2],
      [1, 1],
      [-2, 0],
      [0, -2],
    ],
  ];
  for (const [dx, dy] of sparks[f % 3]) put(g, ex + dx, ey + dy, f % 2 ? 'o' : 'y');
  put(g, ex, ey - 1, 'y');
  put(g, ex, ey, 'w');
  return toRows(g);
};
const phone = (f: number) => {
  const g = grid(9, 15);
  rect(g, 0, 0, 9, 15, 'k');
  rect(g, 1, 1, 7, 12, 'S');
  for (let y = 1; y < 13; y++) {
    const r = (y + f * 2) % 6;
    if (r === 0) hline(g, 2, 6, y, 'L');
    else if (r === 2) {
      rect(g, 2, y, 3, 2, 'p');
      hline(g, 5, 6, y, 'L');
    }
  }
  put(g, 4, 13, 'L');
  return toRows(g);
};
const spinner = (f: number) => {
  const g = grid(15, 15);
  for (let i = 0; i < 3; i++) {
    const t = (i * 2 * Math.PI) / 3 + (f * Math.PI * 2) / 9;
    const [x, y] = [7.5 + Math.cos(t) * 4.6, 7.5 + Math.sin(t) * 4.6];
    line(g, 7, 7, x - 0.5, y - 0.5, 'b', 3);
    disk(g, x, y, 2.9, 'b');
    disk(g, x, y, 1.3, 's');
  }
  disk(g, 7.5, 7.5, 1.8, 'y');
  return toRows(g);
};
const vape = (f: number) => {
  const g = grid(18, 22);
  rect(g, 12, 10, 4, 11, 'k');
  put(g, 13, 13, 'b');
  rect(g, 13, 8, 2, 2, 's');
  const puffs: [number, number, number, string][][] = [
    [[12, 6, 1.8, 'v']],
    [
      [10, 4, 2.8, 'v'],
      [13, 6, 1.4, 'v'],
    ],
    [
      [8, 3, 3.4, 'v'],
      [11, 5, 2.4, 'v'],
    ],
    [
      [5, 2, 3.2, 'V'],
      [9, 3, 3, 'V'],
      [13, 6, 1.2, 'v'],
    ],
  ];
  for (const [x, y, r, ch] of puffs[f]) disk(g, x, y, r, ch);
  return toRows(g);
};
const AVOCADO_TOAST = (() => {
  const g = grid(14, 12);
  rect(g, 0, 2, 14, 10, 'T');
  disk(g, 3, 3, 3, 'T');
  disk(g, 10, 3, 3, 'T');
  rect(g, 1, 3, 12, 8, 't');
  disk(g, 3.5, 4, 2, 't');
  disk(g, 10, 4, 2, 't');
  ellipse(g, 7, 7, 5, 3, 'g');
  for (const [x, y] of [
    [4, 6],
    [8, 8],
    [9, 5],
  ] as Pt[]) {
    put(g, x, y, 'G');
    put(g, x + 1, y, 'G');
  }
  for (const [x, y] of [
    [6, 6],
    [10, 7],
    [5, 8],
  ] as Pt[])
    put(g, x, y, 'r');
  return toRows(g);
})();
const TOILET_PAPER = (() => {
  const g = grid(12, 14);
  rect(g, 0, 2, 12, 9, 'w');
  ellipse(g, 6, 10.5, 6, 2, 'w');
  ellipse(g, 6, 2, 6, 2, 'W');
  ellipse(g, 6, 2, 2, 1, 'b');
  rect(g, 1, 9, 5, 5, 'w');
  for (let y = 10; y < 14; y += 2) put(g, 3, y, 'W');
  return toRows(g);
})();
const FOAM_FINGER = (() => {
  const g = grid(12, 24);
  rect(g, 4, 0, 4, 11, 'f');
  rect(g, 4, 0, 4, 1, 'F');
  rect(g, 1, 9, 10, 10, 'f');
  ellipse(g, 1.5, 12, 1.6, 3, 'f');
  text(g, '#1', 6, 11, 1, 'w');
  rect(g, 5, 19, 2, 5, 'k');
  return toRows(g);
})();

// =================================================================== the list

const both = (art: PixelArt) => ({ art, back: art });

const SNAP = { k: '#22202e', K: '#3a3850', g: '#7aff3a', G: '#4ac81a', s: '#e0e0ec' };
const MANKINI = { s: SKIN, h: '#3a2414', g: '#9aff2a', l: '#d4ff8a', n: '#c08a5a' };
const NIPPLE = {
  w: '#9aa0b4',
  W: '#6e7488',
  K: '#4a4e60',
  s: SKIN,
  l: '#ffe0c0',
  n: '#d8867a',
  N: '#9a4a40',
};
const TUX = { k: '#1a1820', K: '#3a3850', w: '#ffffff', b: '#08080c', G: '#8a8a98' };
const BANANA = { y: '#ffe14a', Y: '#e8b820', l: '#fff3a8', b: '#5a3a10' };
const BUILDER = {
  o: '#ff7a1a',
  O: '#c85008',
  r: '#e8e8f0',
  g: '#8a8a98',
  j: '#3a4a6a',
  J: '#24304a',
  s: SKIN,
  n: '#8a5a3a',
};
const BOOBS = {
  s: '#f8d0b0',
  S: '#d8a080',
  p: '#e8b048',
  k: '#3a2410',
  w: '#ffffff',
  n: '#c08a5a',
};
const DIRNDL = {
  w: '#ffffff',
  s: SKIN,
  g: '#2a6a3a',
  y: '#ffd23f',
  r: '#c8283a',
  R: '#a01828',
  a: '#ff9ac8',
  A: '#ffd0e4',
};
const BURST = { p: '#7a3ab8', P: '#4a1a80', s: SKIN, n: '#c08a5a' };
const XMAS = {
  r: '#c8283a',
  R: '#8a1424',
  g: '#2a8a3a',
  w: '#ffffff',
  b: '#8a5a30',
  n: '#ff2a2a',
  k: '#1a1410',
};
const HAWAII = {
  t: '#2fb8a8',
  T: '#1a8070',
  p: '#ff5aa0',
  y: '#ffd23f',
  w: '#ffffff',
  s: SKIN,
  l: '#8ff0e0',
};
const MALLE = { s: SKIN, w: '#ffffff', r: '#e0202a', R: '#ff8a2a', Y: '#e8dca0' };
const JGA = { p: '#ff6ab0', P: '#c83a80', w: '#ffffff', r: '#ff2a5a' };
const FEINRIPP = { s: SKIN, w: '#f8f4e8', W: '#d8d0c0', r: '#d8202a', y: '#e8c020', n: '#b07850' };
const CHEST = { s: SKIN, h: '#3a2414', n: '#c08a5a', y: '#ffd23f', Y: '#c8961a' };
const TIE = { s: SKIN, w: '#ffffff', t: '#d8202a', T: '#ffd23f', n: '#c08a5a' };
const TRACK = {
  p: '#7a3ab8',
  P: '#4a1a80',
  t: '#2fb8a8',
  k: '#ff5ab0',
  s: '#d8d8e8',
  l: '#a870e0',
};
const BELLY = {
  g: '#8a8a98',
  G: '#5a5a68',
  s: SKIN,
  S: '#d8a070',
  n: '#b07850',
  y: '#ffc72c',
  w: '#ffffff',
  k: '#5a3a10',
};
const ROBE = { w: '#f4f0ec', W: '#d8d0c8', s: SKIN, h: '#3a2414', b: '#e0d8d0' };
const BULGE = { k: '#f4f2ee', K: '#a8a6b8', l: '#ffffff', b: '#5a3a18', y: '#d8c070' };
const LEDER = { l: '#7a4a22', b: '#5a3412', w: '#ffffff', g: '#3a8a3a', y: '#d8c070' };
const JOHNS = { a: '#f0e4cc', b: '#d8c8a8', k: '#8a7a60', y: '#c8b898' };
const SAG = { w: '#ffffff', r: '#ff3a5a', j: '#3a5aa8', J: '#24387a', y: '#c8a040' };
const HOT = { j: '#5a8ad8', J: '#3a62b0', y: '#d8b040', w: '#e8f0ff' };
const SPEEDO = { r: '#2a5ad8', R: '#1a3a98', y: '#ffd23f' };
const TOWEL = { b: '#3aa0ff', w: '#ffffff', p: '#d8a860', P: '#a87a38' };
const FLUTTER = { m: '#e8b020', f: '#a87a10', L: '#ffe070', k: '#22202e' };
const SOCKS = {
  w: '#f8f8f8',
  W: '#d8d8e0',
  r: '#d82a3a',
  b: '#8a5a30',
  B: '#5a3a18',
  k: '#6a4020',
};
const LIGHTS = {
  w: '#ffffff',
  p: '#ff5ab0',
  k: '#8a8698',
  r: '#ff3355',
  g: '#3aff6a',
  b: '#3aa0ff',
};
const BUNNY = { p: '#ffc0d8', q: '#ff7aa8', k: '#22202e', r: '#ff4f7a', w: '#f0e0e8' };
const DWI = seq(DWI_KEYS, dealWithIt);

export const FUN_ITEMS: Def[] = [
  // --------------------------------------------------------------------- hats
  {
    id: 'hat-beerhelmet',
    slot: 'hat',
    name: 'Bierhelm',
    sink: 30,
    art: P(beerHelmet(false), BEER_HELMET),
    back: P(beerHelmet(true), BEER_HELMET),
  },
  {
    id: 'hat-tinfoil',
    slot: 'hat',
    name: 'Aluhut (gegen 5G)',
    sink: 6,
    ...both(P(tinfoil(), { a: '#c8ccd4', l: '#f4f6fa', d: '#8a909c' })),
  },
  {
    id: 'hat-cone',
    slot: 'hat',
    name: 'Verkehrshütchen',
    sink: 8,
    art: P(trafficCone(false), { o: '#ff7a1a', O: '#c85008', w: '#ffffff', W: '#d8d8e8' }),
    back: P(trafficCone(true), { o: '#ff7a1a', O: '#c85008', w: '#ffffff', W: '#d8d8e8' }),
  },
  {
    id: 'hat-undies',
    slot: 'hat',
    name: 'Unterhose auf dem Kopf',
    sink: 8,
    art: P(undies(false), {
      w: '#fff8f4',
      b: '#8ad0ff',
      B: '#5aa0d8',
      k: '#3a2a30',
      K: '#5a4048',
      r: '#ff4f7a',
      l: '#d8d0c8',
    }),
    back: P(undies(true), { w: '#fff8f4', b: '#8ad0ff', B: '#5aa0d8', r: '#ff4f7a', l: '#d8d0c8' }),
  },
  {
    id: 'hat-snapback',
    slot: 'hat',
    name: 'Snapback (verkehrt rum)',
    sink: 8,
    art: P(snapback(false), SNAP),
    back: P(snapback(true), SNAP),
  },
  {
    id: 'hat-bucket',
    slot: 'hat',
    name: 'Festival-Fischerhut',
    sink: 7,
    ...both(P(bucketHat(), { g: '#6a7a3a', h: '#3e4a22', j: '#a89a5a', k: '#2a2a1a' })),
  },
  {
    id: 'hat-catears',
    slot: 'hat',
    name: 'Katzenohren-Haarreif',
    sink: 5,
    ...both(P(catEars(), { k: '#2a2430', p: '#ff8ac0' })),
  },
  {
    id: 'hat-lampshade',
    slot: 'hat',
    name: 'Lampenschirm (Partylöwe)',
    sink: 12,
    ...both(P(lampshade(), { s: '#f4e2b8', S: '#d8c090', r: '#c84a3a' })),
  },
  // animated (rare)
  {
    id: 'hat-siren',
    slot: 'hat',
    name: 'Blaulicht',
    sink: 4,
    frameMs: 220,
    ...both(
      anim(
        4,
        (f) => siren([0, 2, 1, 2][f]),
        { b: '#2a5ad0', B: '#8ad8ff', r: '#bfe8ff', k: '#2a2834', K: '#4a4860', w: '#ffffff' },
        { flat: true },
      ),
    ),
  },
  {
    id: 'hat-cake',
    slot: 'hat',
    name: 'Geburtstagstorte',
    sink: 6,
    frameMs: 160,
    ...both(
      anim(3, cake, {
        p: '#ff8ac0',
        P: '#d85a98',
        w: '#fff8f0',
        s: '#d8d8e8',
        c: '#5ac8ff',
        y: '#fff3a0',
        o: '#ff9a2a',
        r: '#ff3355',
      }),
    ),
  },
  {
    id: 'hat-disco',
    slot: 'hat',
    name: 'Discokugel-Helm',
    sink: 8,
    frameMs: 180,
    ...both(
      anim(
        3,
        discoBall,
        {
          m: '#b8c0d0',
          n: '#6a7088',
          o: '#8a90a8',
          w: '#ffffff',
          W: '#ffffff',
          p: '#ff7ae0',
          c: '#7ae8ff',
        },
        { flat: true },
      ),
    ),
  },
  // -------------------------------------------------------------------- hair
  {
    id: 'hair-emo',
    slot: 'hair',
    name: 'Emo-Pony (2006)',
    sink: emo.sink,
    art: P(emo.rows, { a: '#15121c', l: '#3a3650', d: '#050408', p: '#3ee0d0' }),
    back: P(emo.back, { a: '#15121c', l: '#3a3650', d: '#050408', p: '#3ee0d0' }),
  },
  {
    id: 'hair-manbun',
    slot: 'hair',
    name: 'Männerdutt mit Hipsterbart',
    sink: manBun.sink,
    art: P(manBun.rows, {
      a: '#5a3a22',
      l: '#8a5a36',
      d: '#2c1a0c',
      b: '#6a4428',
      B: '#4a2c16',
      s: '#2a1f3050',
      r: '#22202e',
    }),
    back: P(manBun.back, {
      a: '#5a3a22',
      l: '#8a5a36',
      d: '#2c1a0c',
      s: '#2a1f3050',
      r: '#22202e',
    }),
  },
  {
    id: 'hair-frosted',
    slot: 'hair',
    name: 'Boyband-Frosted-Tips',
    sink: frosted.sink,
    art: P(frosted.rows, { a: '#6a4426', l: '#c8a060', d: '#3a2412', t: '#fff0a8' }),
    back: P(frosted.back, { a: '#6a4426', l: '#c8a060', d: '#3a2412', t: '#fff0a8' }),
  },
  {
    id: 'hair-combover',
    slot: 'hair',
    name: 'Kamm-drüber-Glatze',
    sink: combOver.sink,
    art: P(combOver.rows, { a: '#4a3424', d: '#2a1a10', l: '#6a5040' }),
    back: P(combOver.back, { a: '#4a3424', d: '#2a1a10', l: '#6a5040' }),
  },
  {
    id: 'hair-karen',
    slot: 'hair',
    name: 'Ich-will-den-Chef-sprechen-Bob',
    sink: karen.sink,
    art: P(karen.rows, { a: '#c89a4a', h: '#fff0b0', d: '#7a5420', l: '#e8c070' }),
    back: P(karen.back, { a: '#c89a4a', h: '#fff0b0', d: '#7a5420', l: '#e8c070' }),
  },
  {
    id: 'hair-eboy',
    slot: 'hair',
    name: 'E-Boy-Mittelscheitel',
    sink: eboy.sink,
    art: P(eboy.rows, { a: '#3a2618', l: '#6a4a30', d: '#1a0e06' }),
    back: P(eboy.back, { a: '#3a2618', l: '#6a4a30', d: '#1a0e06' }),
  },
  {
    id: 'hair-lockdown',
    slot: 'hair',
    name: 'Lockdown-Matte',
    sink: lockdown.sink,
    art: P(lockdown.rows, { a: '#5a4030', l: '#8a6a50', d: '#2a1a10', g: '#c8c0c8' }),
    back: P(lockdown.back, { a: '#5a4030', l: '#8a6a50', d: '#2a1a10', g: '#c8c0c8' }),
  },
  {
    id: 'hair-pastel',
    slot: 'hair',
    name: 'Einhorn-Pastellhaar',
    sink: pastel.sink,
    ...(() => {
      const colors = {
        p: '#ffb3d9',
        o: '#ffd0a8',
        y: '#fff3a8',
        g: '#bff5c8',
        b: '#b8dcff',
        v: '#d8c0ff',
        P: '#e888b8',
        O: '#e8a878',
        Y: '#e8d878',
        G: '#88d898',
        B: '#88b0e8',
        V: '#a890e0',
        l: '#ffffff',
      };
      return { art: P(pastel.rows, colors), back: P(pastel.back, colors) };
    })(),
  },
  // animated (rare): the sparkle on a freshly polished head
  {
    id: 'hair-bald',
    slot: 'hair',
    name: 'Polierte Glatze',
    sink: bald(0).sink,
    frameMs: 200,
    ...(() => {
      const colors = { w: '#ffffffb0', W: '#ffffff', y: '#fff6b0' };
      const keys = [0, 0, 0, 1, 2, 1, 0, 0];
      return {
        art: P(bald(0).rows, colors, {
          flat: true,
          frames: keys.slice(1).map((k) => bald(k).rows),
        }),
        back: P(bald(0).back, colors, { flat: true }),
      };
    })(),
  },
  // ------------------------------------------------------ glasses, masks & co.
  {
    id: 'glasses-mustache',
    slot: 'glasses',
    name: 'Pornobalken',
    nsfw: true,
    y: 21,
    art: P(pornstache(), { m: '#4a2a14', n: '#2a160a', l: '#7a4a2a' }),
    back: null,
  },
  {
    id: 'glasses-censor',
    slot: 'glasses',
    name: 'Zensurbalken',
    y: 13,
    art: P(toRows(grid(42, 8, 'k')), { k: '#08080c' }, { flat: true }),
    back: null,
  },
  {
    id: 'glasses-groucho',
    slot: 'glasses',
    name: 'Nasenbrille mit Schnauzer',
    y: 8,
    art: P(groucho(), { k: '#1a1410', f: '#2a2a2a', n: '#f0a890', N: '#c07860', w: '#ffffff' }),
    back: null,
  },
  {
    id: 'glasses-robot',
    slot: 'glasses',
    name: 'Definitiv kein Blitzcrank',
    y: 2,
    art: P(robotMask(), {
      m: '#d8a830',
      M: '#a87a18',
      l: '#ffe080',
      k: '#2a2010',
      e: '#3a9ad8',
      i: '#9af0ff',
      w: '#ffffff',
      r: '#8a5a10',
    }),
    back: P(
      toRows(
        (() => {
          const g = grid(42, 36);
          rect(g, 0, 12, 42, 4, 's');
          rect(g, 17, 10, 8, 8, 'm');
          return g;
        })(),
      ),
      { s: '#3a3428', m: '#a87a18' },
    ),
  },
  {
    id: 'glasses-aviator',
    slot: 'glasses',
    name: 'Pornobrille',
    nsfw: true,
    y: 13,
    art: P(aviators(), { y: '#e8c050', g: '#a86a3a', G: '#6a3a1a', w: '#ffe8d0' }),
    back: null,
  },
  {
    id: 'glasses-sleepmask',
    slot: 'glasses',
    name: 'Schlafmaske (Montag)',
    y: 12,
    art: P(sleepMask(), { p: '#ff8ac0', P: '#d85a98', k: '#3a1a2a' }),
    back: P(
      toRows(
        (() => {
          const g = grid(38, 11);
          rect(g, 0, 4, 38, 2, 'P');
          return g;
        })(),
      ),
      { P: '#d85a98' },
    ),
  },
  // animated (rare)
  {
    id: 'glasses-dealwithit',
    slot: 'glasses',
    name: 'Deal-With-It-Brille',
    y: -8,
    frameMs: 130,
    art: P(DWI.rows, { k: '#0a0a0f', w: '#ffffff' }, { flat: true, frames: DWI.frames }),
    back: null,
  },
  {
    id: 'glasses-laser',
    slot: 'glasses',
    name: 'Laseraugen',
    y: 11,
    frameMs: 90,
    art: anim(3, laserEyes, { r: '#ff2a2a', R: '#ff8a6a', w: '#fff0e8' }, { flat: true }),
    back: null,
  },
  {
    id: 'glasses-googly',
    slot: 'glasses',
    name: 'Wackelaugen',
    y: 11,
    frameMs: 170,
    art: anim(4, googly, { k: '#14121a', w: '#ffffff', W: '#ffffff' }),
    back: null,
  },
  // ------------------------------------------------------------------ outfits
  {
    id: 'outfit-uglyxmas',
    slot: 'outfit',
    name: 'Hässlicher Weihnachtspulli',
    arms: '#c8283a',
    art: { torso: uglyXmas(false), colors: XMAS },
    back: { torso: uglyXmas(true), colors: XMAS },
  },
  {
    id: 'outfit-hawaii',
    slot: 'outfit',
    name: 'Hawaiihemd',
    arms: '#2fb8a8',
    art: { torso: hawaii(false), colors: HAWAII },
    back: { torso: hawaii(true), colors: HAWAII },
  },
  {
    id: 'outfit-malle',
    slot: 'outfit',
    name: 'Malle-Tanktop',
    arms: SKIN,
    art: { torso: malle(false), colors: MALLE },
    back: { torso: malle(true), colors: MALLE },
  },
  {
    id: 'outfit-jga',
    slot: 'outfit',
    name: 'JGA-Shirt',
    nsfw: true,
    arms: '#ff6ab0',
    art: { torso: jga(false), colors: JGA },
    back: { torso: jga(true), colors: JGA },
  },
  {
    id: 'outfit-feinripp',
    slot: 'outfit',
    name: 'Feinripp mit Ketchupfleck',
    arms: SKIN,
    legs: '#5a5a68',
    art: { torso: feinripp(false), colors: FEINRIPP },
    back: { torso: feinripp(true), colors: FEINRIPP },
  },
  {
    id: 'outfit-chesthair',
    slot: 'outfit',
    name: 'Brusthaar & Goldkettchen',
    arms: SKIN,
    art: { torso: chestHair(false), colors: CHEST },
    back: { torso: chestHair(true), colors: CHEST },
  },
  {
    id: 'outfit-tie',
    slot: 'outfit',
    name: 'Nur Krawatte (Firmenfeier, 3 Uhr)',
    nsfw: true,
    arms: SKIN,
    art: { torso: tieOnly(false), colors: TIE },
    back: { torso: tieOnly(true), colors: TIE },
  },
  {
    id: 'outfit-tracksuit',
    slot: 'outfit',
    name: 'Ballonseide-Trainingsanzug',
    arms: '#7a3ab8',
    legs: '#2fb8a8',
    art: { torso: tracksuit(false), colors: TRACK },
    back: { torso: tracksuit(true), colors: TRACK },
  },
  {
    id: 'outfit-beerbelly',
    slot: 'outfit',
    name: 'Bierbauch-Shirt',
    arms: '#8a8a98',
    legs: '#3a5aa8',
    art: { torso: beerBelly(false), colors: BELLY },
    back: { torso: beerBelly(true), colors: BELLY },
  },
  {
    id: 'outfit-bathrobe',
    slot: 'outfit',
    name: 'Homeoffice-Bademantel',
    arms: '#f4f0ec',
    art: { torso: bathrobe(false), colors: ROBE },
    back: { torso: bathrobe(true), colors: ROBE },
  },
  {
    id: 'outfit-mankini',
    slot: 'outfit',
    name: 'Mankini (Very nice!)',
    nsfw: true,
    arms: SKIN,
    legs: SKIN,
    art: { torso: mankini(false), colors: MANKINI },
    back: { torso: mankini(true), colors: MANKINI },
  },
  {
    id: 'outfit-nipples',
    slot: 'outfit',
    name: 'Nippel-Netzabdeckung-Shirt',
    nsfw: true,
    arms: '#9aa0b4',
    art: { torso: nippleShirt(false), colors: NIPPLE },
    back: { torso: nippleShirt(true), colors: NIPPLE },
  },
  {
    id: 'outfit-tuxedo',
    slot: 'outfit',
    name: 'Smoking-T-Shirt (Abiball-Edition)',
    arms: '#1a1820',
    art: { torso: tuxedoTee(false), colors: TUX },
    back: { torso: tuxedoTee(true), colors: TUX },
  },
  {
    id: 'outfit-banana',
    slot: 'outfit',
    name: 'Bananenkostüm',
    arms: '#ffe14a',
    legs: '#ffe14a',
    art: { torso: banana(false), colors: BANANA },
    back: { torso: banana(true), colors: BANANA },
  },
  {
    id: 'outfit-builder',
    slot: 'outfit',
    name: 'Bauarbeiter mit Maurerdekolleté',
    nsfw: true,
    arms: '#8a8a98',
    legs: '#3a4a6a',
    art: { torso: builder(false), colors: BUILDER },
    back: { torso: builder(true), colors: BUILDER },
  },
  {
    id: 'outfit-rubberboobs',
    slot: 'outfit',
    name: 'Gummibrüste im Leo-Bikini (JGA)',
    nsfw: true,
    arms: SKIN,
    art: { torso: rubberBoobs(false), colors: BOOBS },
    back: { torso: rubberBoobs(true), colors: BOOBS },
  },
  {
    id: 'outfit-dirndl',
    slot: 'outfit',
    name: 'Dirndl',
    arms: '#ffffff',
    legs: SKIN,
    art: { torso: dirndl(false), colors: DIRNDL },
    back: { torso: dirndl(true), colors: DIRNDL },
  },
  {
    id: 'outfit-burst',
    slot: 'outfit',
    name: 'Geplatztes Muskelshirt',
    arms: SKIN,
    art: { torso: burstShirt(false), colors: BURST },
    back: { torso: burstShirt(true), colors: BURST },
  },
  // -------------------------------------------------------------------- pants
  {
    id: 'pants-bulge',
    slot: 'pants',
    name: 'Hose mit Ansage',
    nsfw: true,
    y: 20,
    pants: { legs: '#f4f2ee' },
    art: { torso: bulge(false), colors: BULGE },
    back: { torso: bulge(true), colors: BULGE },
  },
  {
    id: 'pants-jogger',
    slot: 'pants',
    name: 'Kontrollverlust-Jogginghose',
    y: 24,
    pants: { legs: '#7a7a88', stripe: '#ffffff' },
    art: {
      torso: waistband(9, 'g', (g, w) => {
        hline(g, 0, w - 1, 0, 'G');
        vline(g, w / 2 - 2, 3, 8, 'w');
        vline(g, w / 2 + 1, 3, 7, 'w');
      }),
      colors: { g: '#7a7a88', G: '#5a5a68', w: '#ffffff' },
    },
    back: {
      torso: waistband(4, 'g', (g, w) => hline(g, 0, w - 1, 0, 'G')),
      colors: { g: '#7a7a88', G: '#5a5a68' },
    },
  },
  {
    id: 'pants-lederhose',
    slot: 'pants',
    name: 'Lederhose',
    y: 0,
    pants: { legs: '#7a4a22', shorts: 9 },
    art: { torso: lederhose(false), colors: LEDER },
    back: { torso: lederhose(true), colors: LEDER },
  },
  {
    id: 'pants-longjohns',
    slot: 'pants',
    name: 'Liebestöter',
    y: 20,
    pants: { legs: '#f0e4cc', pattern: RIBS },
    art: { torso: longJohns(false), colors: JOHNS },
    back: { torso: longJohns(true), colors: JOHNS },
  },
  {
    id: 'pants-sagging',
    slot: 'pants',
    name: 'Baggy-Jeans auf halb acht',
    y: 23,
    pants: { legs: '#3a5aa8' },
    art: { torso: sagging(false), colors: SAG },
    back: { torso: sagging(true), colors: SAG },
  },
  {
    id: 'pants-hotpants',
    slot: 'pants',
    name: 'Hotpants',
    y: 20,
    pants: { legs: '#5a8ad8', shorts: 2 },
    art: { torso: hotpants(false), colors: HOT },
    back: { torso: hotpants(true), colors: HOT },
  },
  {
    id: 'pants-speedo',
    slot: 'pants',
    name: 'Knappe Badehose',
    y: 22,
    pants: { legs: '#2a5ad8', shorts: 1 },
    art: { torso: speedo(false), colors: SPEEDO },
    back: { torso: speedo(true), colors: SPEEDO },
  },
  {
    id: 'pants-galaxy',
    slot: 'pants',
    name: 'Galaxy-Leggings',
    y: 24,
    pants: { legs: '#1a1030', pattern: GALAXY },
    art: { torso: waistband(4, 'k'), colors: { k: '#1a1030' } },
    back: { torso: waistband(4, 'k'), colors: { k: '#1a1030' } },
  },
  {
    id: 'pants-golf',
    slot: 'pants',
    name: 'Karierte Golfhose',
    y: 24,
    pants: { legs: '#e8d8a0', pattern: PLAID },
    art: {
      torso: waistband(4, 'w', (g, w) => rect(g, w / 2 - 2, 0, 4, 4, 'y')),
      colors: { w: '#ffffff', y: '#d8b040' },
    },
    back: { torso: waistband(4, 'w'), colors: { w: '#ffffff' } },
  },
  // -------------------------------------------------------------------- arms
  {
    id: 'arms-watch',
    slot: 'arms',
    name: 'Protzuhr',
    arm: { place: 'wrist', sides: 'one' },
    ...both(P(WATCH, { y: '#ffd23f', w: '#f8f8ff', k: '#22202e' })),
  },
  {
    id: 'arms-balloon',
    slot: 'arms',
    name: 'Ballon-Muckis',
    arm: {
      place: 'upper',
      sides: 'both',
      sleeve: '#f6c08e',
      hand: '#f6c08e',
      muscle: 1.35,
      stretch: 10,
    },
    ...both(P(ANCHOR, { k: '#24407a', w: '#f6c08e' }, { flat: true })),
  },
  {
    id: 'arms-tribal',
    slot: 'arms',
    name: 'Tribal-Tattoo von 2003',
    arm: { sleeve: SKIN, hand: SKIN, pattern: TRIBAL },
  },
  {
    id: 'arms-hairy',
    slot: 'arms',
    name: 'Affenarme',
    arm: { sleeve: SKIN, hand: SKIN, pattern: HAIRY },
  },
  {
    id: 'arms-festival',
    slot: 'arms',
    name: 'Festival-Bändchen (nie abgeschnitten)',
    arm: { place: 'wrist', sides: 'both' },
    ...both(P(BANDS, { r: '#ff3a5a', y: '#ffd23f', g: '#3ae06a', b: '#3a8aff', p: '#ff5ae0' })),
  },
  {
    id: 'arms-floaties',
    slot: 'arms',
    name: 'Schwimmflügel',
    arm: { place: 'upper', sides: 'both' },
    ...both(P(FLOATIES, { o: '#ff8a1a', O: '#c85a08', w: '#ffd0a0' })),
  },
  {
    id: 'arms-boxing',
    slot: 'arms',
    name: 'Boxhandschuhe',
    arm: { place: 'hand', sides: 'both' },
    ...both(P(BOXING, { r: '#e0202a', w: '#ffffff', k: '#22202e', l: '#ff8a8a' })),
  },
  {
    id: 'arms-rubber',
    slot: 'arms',
    name: 'Putz-Gummihandschuhe',
    arm: { place: 'wrist', sides: 'both', hand: '#ffd23f' },
    ...both(P(CUFF, { y: '#ffd23f', Y: '#d8a820' })),
  },
  // gadgets: one hand holds something in every pose, the other one acts
  {
    id: 'arms-beer',
    slot: 'arms',
    name: 'Feierabendbier',
    arm: { place: 'gadget', hold: 'high', grip: [3, 12] },
    ...both(P(BEER, { g: '#6a3a0a', l: '#b07a3a', w: '#f4e8c8', r: '#d8202a', y: '#ffd23f' })),
  },
  {
    id: 'arms-foamfinger',
    slot: 'arms',
    name: 'Schaumstoff-Finger',
    arm: { place: 'gadget', hold: 'high', grip: [6, 21] },
    ...both(P(FOAM_FINGER, { f: '#3a8aff', F: '#1a5ad0', w: '#ffffff', k: '#8a6a40' })),
  },
  {
    id: 'arms-avocado',
    slot: 'arms',
    name: 'Avocado-Toast (statt Eigenheim)',
    arm: { place: 'gadget', grip: [7, 9], over: true },
    ...both(
      P(AVOCADO_TOAST, { t: '#e8b86a', T: '#a8702a', g: '#8ac83a', G: '#5a8a1a', r: '#e0402a' }),
    ),
  },
  {
    id: 'arms-toiletpaper',
    slot: 'arms',
    name: 'Klopapier (Hamsterkauf)',
    arm: { place: 'gadget', grip: [6, 7] },
    ...both(P(TOILET_PAPER, { w: '#ffffff', W: '#d8d8e4', b: '#c8a070' })),
  },
  // animated gadgets (rare)
  {
    id: 'arms-cat',
    slot: 'arms',
    name: 'Katze im Arm',
    frameMs: 260,
    arm: { place: 'gadget', grip: [16, 14], over: true },
    ...both(
      anim(6, (f) => cat([0, 1, 2, 1, 0, 3][f]), {
        c: '#f0962a',
        o: '#c06a10',
        w: '#fff4e0',
        p: '#ff9ab0',
        k: '#22202e',
        l: '#ffffff',
      }),
    ),
  },
  {
    id: 'arms-coffee',
    slot: 'arms',
    name: 'Hafermilch-Latte to go',
    frameMs: 200,
    arm: { place: 'gadget', grip: [4, 13] },
    ...both(anim(3, coffee, { w: '#ffffff', k: '#5a3a20', b: '#c8965a', v: '#ffffffa0' })),
  },
  // Bombenstimmung: 10 rounds won
  {
    id: 'arms-fusebomb',
    slot: 'arms',
    name: 'Bombenstimmung',
    frameMs: 140,
    unlock: { achievement: 'blast:veteran' },
    arm: { place: 'gadget', hold: 'high', grip: [10, 27] },
    ...both(
      anim(6, fuseBomb, {
        k: '#2a2838',
        g: '#5a5870',
        w: '#c8c8e0',
        m: '#8a8aa0',
        M: '#c0c0d4',
        f: '#c8a070',
        y: '#ffd23f',
        o: '#ff7a1a',
      }),
    ),
  },
  {
    id: 'arms-phone',
    slot: 'arms',
    name: 'Handy (Doomscrolling)',
    frameMs: 160,
    arm: { place: 'gadget', grip: [4, 10] },
    ...both(
      anim(3, phone, { k: '#22202e', S: '#3a4a7a', L: '#a8c8ff', p: '#ff7ab0' }, { flat: true }),
    ),
  },
  {
    id: 'arms-spinner',
    slot: 'arms',
    name: 'Fidget Spinner',
    frameMs: 70,
    arm: { place: 'gadget', grip: [7, 7], over: true },
    ...both(anim(3, spinner, { b: '#3a8aff', s: '#c3c3c3', y: '#ffd23f' })),
  },
  {
    id: 'arms-vape',
    slot: 'arms',
    name: 'Dampfer (Geschmack: Mango-Eis)',
    frameMs: 240,
    arm: { place: 'gadget', grip: [14, 15] },
    ...both(
      anim(
        4,
        vape,
        { k: '#2a2a34', b: '#3aa0ff', s: '#c3c3c3', v: '#e8f0ffc0', V: '#e8f0ff70' },
        { flat: true },
      ),
    ),
  },
  // -------------------------------------------------------------------- capes
  {
    id: 'cape-showercurtain',
    slot: 'cape',
    name: 'Duschvorhang',
    y: -2,
    ...both(
      P(showerCurtain(), {
        w: '#e8f4ffd8',
        f: '#c8e4f8d8',
        r: '#a8a8b8',
        y: '#ffd23f',
        o: '#ff8a1a',
        k: '#22202e',
      }),
    ),
  },
  {
    id: 'cape-blanket',
    slot: 'cape',
    name: 'Chill-Kuscheldecke',
    y: -2,
    ...both(P(blanketCape(), { r: '#c8283a', R: '#8a1424', k: '#1a1418', w: '#f0e0e0' })),
  },
  {
    id: 'cape-towel',
    slot: 'cape',
    name: 'Handtuch-Superheld',
    y: -2,
    art: P(towelCape(false), TOWEL),
    back: P(towelCape(true), TOWEL),
  },
  // animated (rare)
  {
    id: 'cape-flutter',
    slot: 'cape',
    name: 'Dramatisch wehender Umhang',
    y: -2,
    frameMs: 150,
    art: anim(4, (f) => flutterCape(f, false), FLUTTER),
    back: anim(4, (f) => flutterCape(f, true), FLUTTER),
  },
  {
    id: 'cape-bat',
    slot: 'cape',
    name: 'Fledermausflügel',
    y: -6,
    frameMs: 140,
    ...both(anim(4, batWings, { m: '#2a1a3a', M: '#3e2650', b: '#120818' })),
  },
  // -------------------------------------------------------------------- shoes
  {
    id: 'boots-sockssandals',
    slot: 'boots',
    name: 'Socken in Sandalen',
    dx: -4,
    art: P(SOCKS_SANDALS, SOCKS),
    back: P(heel(SOCKS_SANDALS, 3), SOCKS),
  },
  {
    id: 'boots-clogs',
    slot: 'boots',
    name: 'Gummi-Clogs',
    dx: -5,
    art: P(CLOGS, { g: '#9ae03a', G: '#6aa820', h: '#4a7a10', p: '#ff5ab0' }),
    back: P(heel(CLOGS, 4), { g: '#9ae03a', G: '#6aa820', h: '#4a7a10', p: '#ff5ab0' }),
  },
  {
    id: 'boots-buffalo',
    slot: 'boots',
    name: 'Plateau-Buffalos',
    dx: -2,
    art: P(BUFFALO, { w: '#ffffff', k: '#1a1820', K: '#3a3850' }),
    back: P(heel(BUFFALO, 2), { w: '#ffffff', k: '#1a1820', K: '#3a3850' }),
  },
  {
    id: 'boots-heels',
    slot: 'boots',
    name: 'High Heels',
    dx: -3,
    art: P(HEELS, { r: '#e0102a', R: '#8a0818', k: '#22202e' }),
    back: P(heel(HEELS, 3), { r: '#e0102a', R: '#8a0818', k: '#22202e' }),
  },
  {
    id: 'boots-slides',
    slot: 'boots',
    name: 'Badelatschen',
    dx: -4,
    art: P(SLIDES, {
      s: SKIN,
      S: '#c8966a',
      b: '#1a2a6a',
      w: '#ffffff',
      k: '#2a2a34',
      K: '#1a1a22',
    }),
    back: P(heel(SLIDES, 4), {
      s: SKIN,
      S: '#c8966a',
      b: '#1a2a6a',
      w: '#ffffff',
      k: '#2a2a34',
      K: '#1a1a22',
    }),
  },
  // animated (rare)
  {
    id: 'boots-lightup',
    slot: 'boots',
    name: 'Blink-Sneaker',
    dx: -4,
    frameMs: 120,
    art: anim(3, lightSneaker, LIGHTS),
    back: anim(3, (f) => heel(lightSneaker(f), 3), LIGHTS),
  },
  {
    id: 'boots-bunny',
    slot: 'boots',
    name: 'Häschen-Hausschuhe',
    dx: -6,
    frameMs: 320,
    art: anim(2, bunny, BUNNY),
    back: anim(2, (f) => heel(bunny(f), 6), BUNNY),
  },
];
