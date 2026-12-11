/**
 * Premium shop items: the legendary showpieces (500 gold, gold border) and a few epic ones (250 gold,
 * pink border). Same format and anchors as the items in shared/items.ts (read the comment there
 * first). Hats, hair and arm gadgets are animated; outfits can't be (they are generated per torso
 * width), so they get the richest static art.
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
  P,
  hair,
  faceWindow,
  type Grid,
  type Pt,
} from './pixelkit.ts';
import type { Item, PixelArt, Tier } from './items.ts';

type Def = Omit<Item, 'price' | 'unlock'> & Partial<Pick<Item, 'price' | 'unlock'>>;

const TH = 28;
/** An art with its frames: gen(f) for f = 0 … n-1. */
const anim = (
  n: number,
  gen: (f: number) => string[],
  colors: Record<string, string>,
  more: Partial<PixelArt> = {},
): PixelArt =>
  P(gen(0), colors, { ...more, frames: Array.from({ length: n - 1 }, (_, i) => gen(i + 1)) });
const both = (art: PixelArt) => ({ art, back: art });
/** A 4-point sparkle of radius r at x, y. */
const sparkle = (g: Grid, x: number, y: number, r: number, ch: string, core = ch) => {
  for (let i = -r; i <= r; i++) {
    put(g, x + i, y, ch);
    put(g, x, y + i, ch);
  }
  put(g, x, y, core);
};

// ===================================================================== hats

/**
 * Crown of the party king: a light glint runs over the gold, the gems twinkle (f 0…5). The left half
 * is drawn and mirrored, so the points sit exactly symmetric, each topped by a pearl.
 */
const crown = (back: boolean) => (f: number) => {
  const g = grid(38, 22);
  ellipse(g, 19, 15, 14, 8, 'v');
  // points: outer and middle ones end in one pixel column (4, 11), the centre one spans 18–19
  for (const [x, top] of [
    [4.5, 6],
    [11.5, 3],
  ] as Pt[])
    poly(
      g,
      [
        [x - 4.5, 15],
        [x, top],
        [x + 4.5, 15],
      ],
      'y',
    );
  poly(
    g,
    [
      [14, 15],
      [19, 2],
      [24, 15],
    ],
    'y',
  );
  rect(g, 3, 14, 16, 7, 'y');
  for (const row of g) for (let x = 19; x < 38; x++) row[x] = row[37 - x];
  map(
    g,
    (c, x, y) => c === 'y' && y < 14 && (at(g, x + 1, y) === '.' || at(g, x + 1, y) === 'v') && 'o',
  );
  map(
    g,
    (c, x, y) => c === 'y' && y < 14 && (at(g, x - 1, y) === '.' || at(g, x - 1, y) === 'v') && 'Y',
  );
  // pearls sitting right on the tips
  const pearl = (x0: number, w: number, top: number) => {
    hline(g, x0, x0 + w - 1, top - 2, 'w');
    rect(g, x0 - 1, top - 1, w + 2, 2, 'w');
    put(g, x0, top - 2, 'W');
  };
  for (const [x, top] of [
    [4, 6],
    [11, 3],
    [26, 3],
    [33, 6],
  ] as Pt[])
    pearl(x, 1, top);
  pearl(18, 2, 2);
  hline(g, 3, 34, 14, 'Y');
  hline(g, 3, 34, 20, 'o');
  for (let x = 5; x < 34; x += 3) put(g, x, 15, 'o');
  if (!back) {
    disk(g, 19, 17.5, 2.6, 'r');
    put(g, 18, 16, 'R');
    disk(g, 11, 17.5, 1.9, 'b');
    put(g, 10, 17, 'B');
    disk(g, 27, 17.5, 1.9, 'g');
    put(g, 26, 17, 'G');
    for (const x of [6, 32]) disk(g, x, 17.5, 1.2, 'w');
  } else disk(g, 19, 17.5, 2, 'g');
  // the glint: a diagonal light stripe sliding over the gold
  const gx = -8 + f * 10;
  map(g, (c, x, y) => 'yoY'.includes(c) && x + y * 0.5 - gx >= 0 && x + y * 0.5 - gx < 2.5 && 'W');
  // a sparkle hops from pearl to pearl
  const tw: Pt[] = [
    [18, 0],
    [4, 4],
    [33, 4],
    [11, 1],
    [26, 1],
    [19, 0],
  ];
  if (f % 2 === 0) sparkle(g, tw[f][0], tw[f][1], 3, 'W');
  return toRows(g);
};
const CROWN = {
  y: '#ffd23f',
  Y: '#fff2a0',
  o: '#c8861a',
  v: '#a01a4a',
  w: '#fff8e0',
  W: '#ffffff',
  r: '#e8203a',
  R: '#ffa0b0',
  b: '#2a6aff',
  B: '#a8d0ff',
  g: '#20c060',
  G: '#a0ffc8',
};

// ===================================================================== hair

/** Teased glam-rock mane in rainbow bands that roll through it. */
const rainbowHair = (f: number) =>
  hair(66, 14, 44, (g, back, h) => {
    ellipse(g, 33, 20, 30, 19, 'a');
    for (let i = 0; i < 16; i++) {
      const t = (i / 16) * Math.PI * 2;
      disk(g, 33 + Math.cos(t) * 28, 20 + Math.sin(t) * 17, 4.5, 'a');
    }
    for (let y = 30; y < g.length; y++) {
      const spread = Math.floor((y - 30) / 4);
      hline(g, h.x - 9 - spread, h.x + 6, y, 'a');
      hline(g, h.x + 33, h.x + 48 + spread, y, 'a');
      if (back) hline(g, h.x - 2, h.x + 41, y, 'a');
    }
    map(g, (c, x, y) => c === 'a' && y >= g.length - 4 && (x + (y % 2) * 2) % 5 === 0 && '.');
    if (!back) faceWindow(g, h, 9, 5);
    const bands = 'roygbv';
    map(g, (c, x, y) => c === 'a' && bands[(((Math.floor((x + y * 0.7) / 5) - f) % 6) + 6) % 6]);
    map(g, (c, x, y) => 'roygbv'.includes(c) && c !== '.' && noise(x, y, 3) > 0.97 && 'w');
  });
const RAINBOW = {
  r: '#ff3a4a',
  o: '#ff9a2a',
  y: '#ffe040',
  g: '#3ad86a',
  b: '#3a8aff',
  v: '#9a4aff',
  w: '#ffffff',
};

// ===================================================================== outfits

/** Sequinned tuxedo: purple glitter, black satin lapels with gold piping, diamond studs. */
const sequinTux = (back: boolean) => (w: number) => {
  const g = grid(w, TH, 'p');
  map(g, (ch, x, y) => {
    const n = noise(x, y, 77);
    return (x + y) % 2 === 0 ? 'q' : n > 0.9 ? 'W' : n < 0.12 ? 'P' : null;
  });
  const c = w / 2;
  if (back) {
    vline(g, c - 1, 16, 27, 'P');
    return toRows(g);
  }
  // shirt, bow tie, studs
  poly(
    g,
    [
      [c - 4, 0],
      [c + 4, 0],
      [c, 16],
    ],
    'w',
  );
  rect(g, c - 4, 1, 8, 3, 'k');
  put(g, c - 1, 2, 'K');
  put(g, c, 2, 'K');
  for (const y of [6, 9, 12]) put(g, c - (y > 9 ? 0 : 1), y, 'd');
  // lapels
  for (const s of [-1, 1]) {
    const X = (x: number) => (s < 0 ? x : w - 1 - x);
    poly(
      g,
      [
        [X(c - 4.5), 0],
        [X(c - 0.5), 17],
        [X(c - 4), 17],
        [X(Math.max(1, c - 9)), 6],
        [X(c - 7), 0],
      ].map(([x, y]) => [x + (s > 0 ? 1 : 0), y] as Pt),
      'k',
    );
  }
  map(
    g,
    (ch, x, y) => ch === 'k' && y > 3 && 'pqPW'.includes(at(g, x + (x < c ? -1 : 1), y)) && 'y',
  );
  for (const y of [19, 23]) {
    disk(g, c - 0.5, y, 1, 'y');
  }
  put(g, 2, 9, 'y');
  put(g, 3, 9, 'y');
  return toRows(g);
};
const SEQUIN = {
  p: '#6a2aa8',
  q: '#8a4ad0',
  P: '#3e1670',
  W: '#ffe8ff',
  w: '#ffffff',
  k: '#14101c',
  K: '#3a3048',
  y: '#ffd23f',
  d: '#a8f0ff',
};

/** Space suit: white with a control box on the chest, a mission patch and a metal neck ring. */
const spaceSuit = (back: boolean) => (w: number) => {
  const g = grid(w, TH, 'w');
  const c = w / 2;
  map(g, (ch, x) => (x < 2 || x >= w - 2) && 's');
  rect(g, 0, 0, w, 3, 'm');
  hline(g, 0, w - 1, 0, 'M');
  hline(g, 0, w - 1, 2, 'k');
  if (back) {
    rect(g, 2, 4, w - 4, 18, 's');
    rect(g, 3, 5, w - 6, 16, 'S');
    for (let y = 7; y < 20; y += 3) hline(g, 5, w - 6, y, 'k');
    return toRows(g);
  }
  // control box
  const bw = Math.min(14, w - 4);
  rect(g, c - bw / 2, 10, bw, 8, 'k');
  rect(g, c - bw / 2 + 1, 11, bw - 2, 6, 'K');
  const btn = 'rygc';
  for (let i = 0; i < Math.floor((bw - 2) / 3); i++) {
    put(g, c - bw / 2 + 2 + i * 3, 12, btn[i % 4]);
    put(g, c - bw / 2 + 2 + i * 3, 15, btn[(i + 2) % 4]);
  }
  hline(g, c - bw / 2 + 2, c + bw / 2 - 3, 14, 'g');
  // mission patch (left chest, as seen) and flag stripes (right)
  disk(g, 5, 6, 2.6, 'b');
  put(g, 5, 5, 'w');
  put(g, 4, 6, 'w');
  put(g, 6, 6, 'w');
  put(g, 5, 7, 'y');
  if (w > 18) {
    rect(g, w - 8, 4, 5, 4, 'r');
    hline(g, w - 8, w - 4, 5, 'w');
    hline(g, w - 8, w - 4, 7, 'w');
  }
  // hoses
  line(g, c - bw / 2, 17, 2, 22, 'h', 2);
  rect(g, 0, 22, w, 2, 's');
  for (let x = 2; x < w - 2; x += 4) put(g, x, 23, 'k');
  return toRows(g);
};
const SPACE = {
  w: '#f4f4fa',
  s: '#c8c8d8',
  S: '#dcdce8',
  m: '#8a90a8',
  M: '#c8d0e8',
  k: '#2a2a3a',
  K: '#3a4a6a',
  r: '#ff4057',
  y: '#ffd23f',
  g: '#3ae06a',
  c: '#4af0ff',
  b: '#2a5ad0',
  h: '#a8a8b8',
};

// ===================================================================== arms

/** Plasma katana, held up: the blade pulses, a shimmer runs up it (f 0…3). */
const katana = (f: number) => {
  const g = grid(11, 42);
  const glow = f % 2 ? 'C' : 'D';
  rect(g, 2, 1, 7, 31, glow);
  rect(g, 3, 0, 5, 32, 'c');
  rect(g, 4, 1, 3, 31, 'w');
  for (const x of [2, 8]) {
    put(g, x, 1, '.');
  }
  put(g, 3, 0, '.');
  put(g, 7, 0, '.');
  const sy = 28 - f * 8;
  rect(g, 3, sy, 5, 3, 'W');
  rect(g, 0, 32, 11, 2, 'y');
  hline(g, 0, 10, 32, 'Y');
  rect(g, 3, 34, 5, 8, 'k');
  for (let y = 35; y < 42; y += 2) {
    put(g, 4, y, 'r');
    put(g, 6, y + 1, 'r');
  }
  return toRows(g);
};
const KATANA = {
  w: '#ffffff',
  W: '#ffffff',
  c: '#ff5ad8',
  C: '#ff5ad860',
  D: '#ff5ad830',
  y: '#ffd23f',
  Y: '#fff2a0',
  k: '#22202e',
  r: '#a01a4a',
};

/** A magnum of champagne, held high and spraying a fountain (f 0…3). */
const champagne = (f: number) => {
  const g = grid(22, 44);
  // bottle
  rect(g, 7, 22, 8, 22, 'g');
  ellipse(g, 11, 22, 4, 3, 'g');
  rect(g, 9, 13, 4, 9, 'y');
  hline(g, 9, 12, 16, 'o');
  vline(g, 8, 24, 42, 'G');
  rect(g, 7, 28, 8, 7, 'w');
  hline(g, 7, 14, 28, 'y');
  hline(g, 7, 14, 34, 'y');
  rect(g, 9, 30, 4, 3, 'r');
  // the spray: a fan of foam with drops falling out of it
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI / 2 + (i - 3) * 0.32 + Math.sin(f * 1.7 + i) * 0.08;
    const len = 9 + ((i + f) % 3);
    line(g, 11, 12, 11 + Math.cos(a) * len, 12 + Math.sin(a) * len, i % 2 ? 'f' : 'F', 2);
  }
  disk(g, 11, 11, 2, 'F');
  for (let i = 0; i < 8; i++) {
    const x = 1 + Math.floor(noise(i, 0, 3) * 20);
    const y = (Math.floor(noise(i, 1, 4) * 18) + f * 3) % 20;
    put(g, x, y, 'd');
  }
  return toRows(g);
};
const CHAMPAGNE = {
  g: '#1a5a2a',
  G: '#3a8a4a',
  y: '#ffd23f',
  o: '#c8861a',
  w: '#fff8e8',
  r: '#c81a3a',
  f: '#fff6d0',
  F: '#ffffff',
  d: '#ffe9a0c0',
};

/** A golden karaoke microphone, held high: notes float up from it (f 0…3). */
const goldMic = (f: number) => {
  const g = grid(24, 32);
  disk(g, 12, 7, 4.6, 'y');
  map(g, (c, x, y) => c === 'y' && (x + y) % 2 === 0 && 'o');
  hline(g, 7, 17, 7, 'Y');
  rect(g, 9, 11, 7, 2, 'Y');
  poly(
    g,
    [
      [9, 13],
      [16, 13],
      [14, 31],
      [11, 31],
    ],
    'y',
  );
  vline(g, 11, 14, 29, 'Y');
  rect(g, 11, 19, 3, 2, 'r');
  put(g, 10, 4, 'w');
  put(g, 9, 5, 'w');
  // notes rising and swaying
  const notes: [number, number][] = [
    [3, 0],
    [20, 2],
  ];
  notes.forEach(([x, ph], i) => {
    const y = 14 - ((f * 3 + ph * 3) % 12);
    const xx = x + (f % 2 ? 1 : 0) * (i ? -1 : 1);
    rect(g, xx, y + 3, 2, 2, 'n');
    vline(g, xx + 1, y, y + 3, 'n');
    put(g, xx + 2, y, 'n');
  });
  if (f % 2 === 0) {
    put(g, 19, 9, 'w');
    put(g, 18, 9, 'w');
    put(g, 20, 9, 'w');
    put(g, 19, 8, 'w');
    put(g, 19, 10, 'w');
  } else {
    put(g, 4, 11, 'w');
    put(g, 4, 10, 'w');
    put(g, 4, 12, 'w');
    put(g, 3, 11, 'w');
    put(g, 5, 11, 'w');
  }
  return toRows(g);
};
const MIC = { y: '#ffd23f', Y: '#fff2a0', o: '#c8861a', r: '#e8203a', w: '#ffffff', n: '#ff7ae0' };

/** Animated hair item: gen(f) builds the hair for frame f (front and back animate). */
const animHair = (
  id: string,
  name: string,
  n: number,
  gen: (f: number) => ReturnType<typeof hair>,
  colors: Record<string, string>,
  frameMs: number,
  tier: Tier,
  flat = false,
): Def => {
  const fr = Array.from({ length: n }, (_, i) => gen(i));
  return {
    id,
    slot: 'hair',
    name,
    tier,
    sink: fr[0].sink,
    frameMs,
    art: P(fr[0].rows, colors, { flat, frames: fr.slice(1).map((x) => x.rows) }),
    back: P(fr[0].back, colors, { flat, frames: fr.slice(1).map((x) => x.back) }),
  };
};

export const PREMIUM_ITEMS: Def[] = [
  // ------------------------------------------------------------------ hats
  {
    id: 'hat-crown',
    slot: 'hat',
    name: 'Krone des Partykönigs',
    tier: 'legendary',
    sink: 7,
    frameMs: 160,
    art: anim(6, crown(false), CROWN),
    back: anim(6, crown(true), CROWN),
  },
  // ------------------------------------------------------------------ hair
  animHair('hair-rainbow', 'Regenbogen-Glamrock', 6, rainbowHair, RAINBOW, 140, 'legendary'),
  // ------------------------------------------------------------------ outfits (static: generated per torso width)
  {
    id: 'outfit-sequin',
    slot: 'outfit',
    name: 'Glitzer-Smoking',
    tier: 'legendary',
    arms: '#7a3ab8',
    legs: '#14101c',
    art: { torso: sequinTux(false), colors: SEQUIN },
    back: { torso: sequinTux(true), colors: SEQUIN },
  },
  {
    id: 'outfit-astronaut',
    slot: 'outfit',
    name: 'Raumanzug',
    tier: 'epic',
    arms: '#e8e8f2',
    legs: '#e8e8f2',
    art: { torso: spaceSuit(false), colors: SPACE },
    back: { torso: spaceSuit(true), colors: SPACE },
  },
  // ------------------------------------------------------------------ arms
  {
    id: 'arms-katana',
    slot: 'arms',
    name: 'Plasma-Katana',
    tier: 'legendary',
    frameMs: 120,
    arm: { place: 'gadget', hold: 'high', grip: [5, 37] },
    ...both(anim(4, katana, KATANA, { flat: true })),
  },
  {
    id: 'arms-champagne',
    slot: 'arms',
    name: 'Champagner-Dusche',
    tier: 'epic',
    frameMs: 130,
    arm: { place: 'gadget', hold: 'high', grip: [11, 36] },
    ...both(anim(4, champagne, CHAMPAGNE)),
  },
  {
    id: 'arms-goldmic',
    slot: 'arms',
    name: 'Goldenes Mikro',
    tier: 'legendary',
    frameMs: 200,
    arm: { place: 'gadget', hold: 'high', grip: [12, 24] },
    ...both(anim(4, goldMic, MIC)),
  },
];
