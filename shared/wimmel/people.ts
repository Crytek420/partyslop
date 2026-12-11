/**
 * Wimmelbild: the people (and animals) of the scenes. A person is a `Look` (what they wear – the
 * part the wanted poster describes) in a `Pose` (what they are doing). Sprites are 9×20 pixels with
 * the feet at the bottom centre; see SPRITE_W / SPRITE_H and the anchor in drawPerson.
 */
import { Raster, tint, type Color, type Rnd } from './raster.ts';

export const SKIN: readonly Color[] = [0xf6d0b1, 0xe8b48a, 0xc98b5e, 0x8d5a3b, 0x5b3a26];
export const CLOTH = {
  red: 0xe8323c,
  orange: 0xff8a1a,
  yellow: 0xffd23f,
  green: 0x3ddc84,
  blue: 0x29adff,
  navy: 0x3346a8,
  purple: 0xa259ff,
  pink: 0xff6fb0,
  white: 0xf4f0ff,
  black: 0x2b2b38,
  brown: 0x8a5a33,
  teal: 0x14a394,
} as const satisfies Record<string, Color>;
export const PANTS = {
  black: 0x2b2b38,
  denim: 0x3a4a8c,
  brown: 0x7a4b2a,
  grey: 0x6a6a78,
  beige: 0xd9c89a,
  olive: 0x56703a,
  red: 0xb5222b,
} as const satisfies Record<string, Color>;
export const HAIR = {
  black: 0x1a1414,
  darkbrown: 0x3b2416,
  brown: 0x7a4520,
  blond: 0xe0b048,
  red: 0xc0442b,
  grey: 0xb8b8c0,
} as const satisfies Record<string, Color>;

export type Cloth = keyof typeof CLOTH;
export type PantsColor = keyof typeof PANTS;
export type HairColor = keyof typeof HAIR;
export const HATS = ['none', 'cap', 'beanie', 'bobble', 'top', 'straw'] as const;
export type Hat = (typeof HATS)[number];
export const HAIR_STYLES = ['short', 'long', 'bun', 'bald'] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];
export const BOTTOMS = ['pants', 'shorts', 'skirt'] as const;
export type Bottom = (typeof BOTTOMS)[number];

/** What a person wears. Plain JSON: the wanted poster is sent to the phones as this. */
export interface Look {
  /** index in SKIN */
  skin: number;
  hair: HairColor;
  hairStyle: HairStyle;
  hat: Hat;
  hatC: Cloth;
  shirt: Cloth;
  stripe: Cloth | null;
  bottom: Bottom;
  bottomC: PantsColor;
  glasses: boolean;
  scarf: Cloth | null;
}

export type Season = 'summer' | 'mild' | 'winter';

export const POSES = [
  'stand',
  'walk',
  'wave',
  'cheer',
  'dance',
  'disco',
  'hips',
  'point',
  'phone',
  'carry',
  'balloon',
  'jump',
  'lean',
  'sit',
  'sitGround',
  'lie',
  'swim',
  'window',
] as const;
export type Pose = (typeof POSES)[number];
/** Poses that show the whole outfit – the wanted person and the look-alikes use only these. */
export const FULL_POSES: readonly Pose[] = [
  'stand',
  'walk',
  'wave',
  'cheer',
  'dance',
  'disco',
  'hips',
  'point',
  'phone',
  'carry',
  'balloon',
  'jump',
  'lean',
  'sit',
];
/** What people out and about do (weighted by repetition). */
export const FREE_POSES: readonly Pose[] = [
  'stand',
  'stand',
  'stand',
  'walk',
  'walk',
  'walk',
  'walk',
  'wave',
  'cheer',
  'dance',
  'disco',
  'hips',
  'point',
  'phone',
  'phone',
  'carry',
  'carry',
  'balloon',
  'jump',
  'sitGround',
];

export const SPRITE_W = 9;
export const SPRITE_H = 20;
/** The feet: the sprite's (FOOT_X, FOOT_Y) is drawn at the person's position. */
export const FOOT_X = 4;
export const FOOT_Y = 19;

const SHOE = 0x2a1a12;
const DARK = 0x1a1033;

type Arm = 'down' | 'up' | 'wave' | 'out' | 'hip' | 'diag' | 'phone' | 'carry' | 'balloon';
type Legs = 'stand' | 'walk' | 'dance' | 'cross' | 'sit' | 'ground';
const BODY: Record<Pose, [Arm | 'crossed', Arm | 'crossed', Legs]> = {
  stand: ['down', 'down', 'stand'],
  walk: ['down', 'down', 'walk'],
  wave: ['down', 'wave', 'stand'],
  cheer: ['up', 'up', 'stand'],
  dance: ['diag', 'diag', 'dance'],
  disco: ['hip', 'diag', 'dance'],
  hips: ['hip', 'hip', 'stand'],
  point: ['down', 'out', 'stand'],
  phone: ['down', 'phone', 'stand'],
  carry: ['down', 'carry', 'walk'],
  balloon: ['down', 'balloon', 'stand'],
  jump: ['up', 'up', 'stand'],
  lean: ['crossed', 'crossed', 'cross'],
  sit: ['down', 'down', 'sit'],
  sitGround: ['down', 'down', 'ground'],
  lie: ['down', 'down', 'stand'],
  swim: ['down', 'down', 'stand'],
  window: ['down', 'wave', 'stand'],
};

/**
 * A person as a 9×20 sprite. `acc` is the colour of what they carry (bag, balloon) – not part of
 * the look, so the poster check ignores it.
 */
export function personSprite(L: Look, pose: Pose, acc: Color = 0xff4f9a): Raster {
  const s = new Raster(SPRITE_W, SPRITE_H);
  const skin = SKIN[L.skin] ?? SKIN[0];
  const hair = HAIR[L.hair];
  const shirt = CLOTH[L.shirt];
  const stripe = L.stripe ? CLOTH[L.stripe] : null;
  const bot = PANTS[L.bottomC];
  const [la, ra, legs] = BODY[pose];
  const jump = pose === 'jump' ? -2 : 0;
  const u = (legs === 'sit' ? 2 : legs === 'ground' ? 4 : 0) + jump;
  // sprite rows are drawn 1 lower than designed: row 0 stays free for balloons and top hats
  const R = (x: number, y: number, w: number, h: number, c: Color) => s.rect(x, y + 1, w, h, c);
  const P = (x: number, y: number, c: Color) => s.px(x, y + 1, c);

  // shadow on the ground
  if (pose !== 'swim' && pose !== 'window') s.shade(jump ? 3 : 2, 19, jump ? 3 : 5, 1, 0, 0.3);

  // ---- legs (rows 12–17)
  const legC = (row: number) => (L.bottom === 'pants' || row <= 13 ? bot : skin);
  const leg = (x: number, top: number, len: number) => {
    for (let r = top; r < top + len; r++) R(x, r + jump, 2, 1, legC(r));
  };
  if (legs === 'stand' || legs === 'dance' || legs === 'cross') {
    leg(2, 12, 4);
    R(2, 16 + jump, 2, 1, SHOE);
    if (legs === 'stand') {
      leg(5, 12, 4);
      R(5, 16 + jump, 2, 1, SHOE);
    } else if (legs === 'dance') {
      // knee up
      R(5, 12, 2, 2, bot);
      R(6, 14, 2, 1, L.bottom === 'pants' ? bot : skin);
      R(7, 15, 1, 1, SHOE);
    } else {
      // legs crossed (leaning against something)
      R(5, 12, 2, 2, bot);
      R(4, 14, 2, 2, legC(14));
      R(3, 16, 2, 1, SHOE);
    }
    R(4, 12 + jump, 1, 1, bot);
  } else if (legs === 'walk') {
    R(2, 12, 5, 1, bot);
    leg(1, 13, 3);
    leg(6, 13, 3);
    R(1, 16, 2, 1, SHOE);
    R(6, 16, 2, 1, SHOE);
  } else if (legs === 'sit') {
    R(2, 14, 5, 1, bot);
    R(2, 15, 2, 1, legC(15));
    R(5, 15, 2, 1, legC(15));
    R(2, 16, 2, 1, SHOE);
    R(5, 16, 2, 1, SHOE);
  } else {
    // sitting cross-legged on the ground
    R(1, 15, 7, 2, bot);
    P(0, 16, SHOE);
    P(8, 16, SHOE);
  }
  if (L.bottom === 'skirt' && legs !== 'sit' && legs !== 'ground') R(1, 12 + jump, 7, 2, bot);

  // ---- body (rows 8–11)
  if (L.hairStyle === 'long') {
    R(1, 5 + u, 1, 5, hair);
    R(7, 5 + u, 1, 5, hair);
  }
  R(2, 8 + u, 5, 4, shirt);
  if (stripe) {
    R(2, 8 + u, 5, 1, stripe);
    R(2, 10 + u, 5, 1, stripe);
  }
  // ---- arms: designed for the right side (x 7), mirrored for the left
  const arm = (side: 1 | -1, kind: Arm) => {
    const X = (x: number) => (side > 0 ? x : 8 - x);
    const A = (x: number, y: number, h: number, c: Color) => R(X(x), y + u, 1, h, c);
    switch (kind) {
      case 'down':
        A(7, 8, 3, shirt);
        A(7, 11, 1, skin);
        break;
      case 'up':
        A(7, 5, 3, shirt);
        A(7, 4, 1, skin);
        break;
      case 'wave':
        A(7, 8, 1, shirt);
        A(8, 5, 3, shirt);
        A(8, 4, 1, skin);
        break;
      case 'diag':
        A(7, 8, 1, shirt);
        A(8, 6, 2, shirt);
        A(8, 5, 1, skin);
        break;
      case 'out':
        A(7, 8, 1, shirt);
        A(8, 8, 1, skin);
        break;
      case 'hip':
        A(7, 8, 2, shirt);
        A(6, 10, 1, skin);
        break;
      case 'phone':
        A(7, 8, 2, shirt);
        A(7, 7, 1, skin);
        A(7, 6, 1, 0x202030);
        break;
      case 'carry':
        A(7, 8, 3, shirt);
        A(7, 11, 1, skin);
        R(X(side > 0 ? 7 : 8), 12 + u, 2, 3, acc);
        A(8, 11, 1, tint(acc, -0.35));
        break;
      case 'balloon':
        A(7, 8, 1, shirt);
        A(8, 8, 1, skin);
        for (let y = 3; y < 8; y++) A(8, y, 1, 0xd8d8e0);
        R(X(side > 0 ? 7 : 8), -1 + u, 2, 4, acc);
        break;
    }
  };
  if (la === 'crossed') {
    R(1, 10 + u, 7, 1, shirt);
    P(2, 10 + u, skin);
    P(6, 10 + u, skin);
    R(1, 8 + u, 1, 2, shirt);
    R(7, 8 + u, 1, 2, shirt);
  } else {
    arm(-1, la);
    arm(1, ra as Arm);
  }
  if (L.scarf) {
    R(2, 8 + u, 5, 1, CLOTH[L.scarf]);
    R(5, 9 + u, 1, 2, CLOTH[L.scarf]);
  }

  // ---- head (rows 3–7)
  R(2, 5 + u, 5, 3, skin);
  if (L.hairStyle === 'bald') R(3, 4 + u, 3, 1, skin);
  else {
    R(3, 3 + u, 3, 1, hair);
    R(2, 4 + u, 5, 1, hair);
    P(2, 5 + u, hair);
    P(6, 5 + u, hair);
    if (L.hairStyle === 'bun') R(4, 1 + u, 1, 2, hair);
  }
  if (L.glasses) {
    R(2, 6 + u, 5, 1, 0x141018);
    P(3, 6 + u, 0x9fd8ff);
    P(5, 6 + u, 0x9fd8ff);
  } else {
    P(3, 6 + u, DARK);
    P(5, 6 + u, DARK);
  }
  const hc = CLOTH[L.hatC];
  switch (L.hat) {
    case 'cap':
      R(3, 2 + u, 3, 1, hc);
      R(2, 3 + u, 5, 1, hc);
      R(1, 4 + u, 7, 1, tint(hc, -0.3));
      break;
    case 'beanie':
      R(3, 1 + u, 3, 1, hc);
      R(2, 2 + u, 5, 2, hc);
      R(2, 4 + u, 5, 1, tint(hc, -0.3));
      break;
    case 'bobble':
      P(4, 0 + u, 0xf4f0ff);
      R(3, 1 + u, 3, 1, hc);
      R(2, 2 + u, 5, 2, hc);
      R(2, 4 + u, 5, 1, 0xf4f0ff);
      break;
    case 'top':
      R(3, -1 + u, 3, 4, hc);
      R(3, 2 + u, 3, 1, tint(hc, 0.45));
      R(1, 3 + u, 7, 1, hc);
      break;
    case 'straw':
      R(3, 2 + u, 3, 1, hc);
      R(0, 3 + u, 9, 1, tint(hc, -0.15));
      break;
    case 'none':
      break;
  }

  if (pose === 'swim') {
    // only head and shoulders above the water
    for (let y = 10; y < SPRITE_H; y++)
      for (let x = 0; x < SPRITE_W; x++) s.data[(y * SPRITE_W + x) * 4 + 3] = 0;
    s.rect(1, 10, 7, 1, 0xbfe8ff);
    s.px(0, 10, 0x8fd0ff);
    s.px(8, 10, 0x8fd0ff);
  }
  if (pose === 'window')
    for (let y = 13; y < SPRITE_H; y++)
      for (let x = 0; x < SPRITE_W; x++) s.data[(y * SPRITE_W + x) * 4 + 3] = 0;
  return s;
}

/**
 * Paints a person with the feet at (fx, fy). Lying people are turned a quarter (head right, about
 * 20×9 pixels around the anchor); `clip` keeps them inside a window.
 */
export function drawPerson(
  r: Raster,
  fx: number,
  fy: number,
  L: Look,
  pose: Pose,
  { flip = false, acc, clip }: { flip?: boolean; acc?: Color; clip?: Box } = {},
) {
  const s = personSprite(L, pose, acc);
  if (pose === 'lie') return r.blit(s, fx - 10, fy - 6, { flip, rotate: true });
  r.blit(s, fx - FOOT_X, fy - FOOT_Y, { flip, clip });
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The box a person covers in the scene (the shadow left out) – the wanted person's hit box. */
export function personBox(fx: number, fy: number, L: Look, pose: Pose): Box {
  if (pose === 'lie') return { x: fx - 10, y: fy - 6, w: SPRITE_H, h: SPRITE_W };
  const s = personSprite(L, pose);
  let x0 = 99,
    y0 = 99,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < SPRITE_H - 1; y++)
    for (let x = 0; x < SPRITE_W; x++) {
      if (s.data[(y * SPRITE_W + x) * 4 + 3] !== 255) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  return { x: fx - FOOT_X + x0, y: fy - FOOT_Y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** The pixels of a look in a pose (accessories in a fixed colour): equal → you can't tell them apart. */
export function signature(L: Look, pose: Pose): string {
  const d = personSprite(L, pose, 0x808080).data;
  let out = '';
  for (let i = 0; i < d.length; i += 4)
    out += d[i + 3] === 255 ? ((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]).toString(36) : '.';
  return out;
}

// ------------------------------------------------------------------ random looks

const keys = <T extends object>(o: T) => Object.keys(o) as (keyof T)[];
const weighted = <T>(r: Rnd, pairs: [T, number][]): T => {
  let x = r() * pairs.reduce((s, p) => s + p[1], 0);
  for (const [v, w] of pairs) if ((x -= w) < 0) return v;
  return pairs[pairs.length - 1][0];
};

/** A random outfit that fits the season (shorts in summer, scarves and bobble hats in winter). */
export function randomLook(r: Rnd, season: Season): Look {
  const shirt = r.pick(keys(CLOTH));
  let stripe: Cloth | null = r.chance(0.25) ? r.pick(keys(CLOTH)) : null;
  if (stripe === shirt) stripe = null;
  const hat = weighted<Hat>(
    r,
    season === 'winter'
      ? [
          ['none', 3],
          ['beanie', 3],
          ['bobble', 3],
          ['cap', 1],
          ['top', 0.5],
        ]
      : season === 'summer'
        ? [
            ['none', 5],
            ['cap', 3],
            ['straw', 3],
            ['top', 0.3],
            ['beanie', 0.3],
          ]
        : [
            ['none', 6],
            ['cap', 2],
            ['beanie', 1],
            ['bobble', 0.5],
            ['top', 0.7],
            ['straw', 0.7],
          ],
  );
  return {
    skin: r.int(0, SKIN.length - 1),
    hair: r.pick(keys(HAIR)),
    hairStyle: weighted<HairStyle>(r, [
      ['short', 5],
      ['long', 3],
      ['bun', 1],
      ['bald', 1],
    ]),
    hat,
    hatC: r.pick(keys(CLOTH)),
    shirt,
    stripe,
    bottom: weighted<Bottom>(
      r,
      season === 'winter'
        ? [
            ['pants', 9],
            ['skirt', 1],
          ]
        : season === 'summer'
          ? [
              ['pants', 4],
              ['shorts', 4],
              ['skirt', 2],
            ]
          : [
              ['pants', 6],
              ['shorts', 2],
              ['skirt', 2],
            ],
    ),
    bottomC: r.pick(keys(PANTS)),
    glasses: r.chance(0.15),
    scarf: r.chance(season === 'winter' ? 0.55 : season === 'mild' ? 0.05 : 0)
      ? r.pick(keys(CLOTH))
      : null,
  };
}

/** The wanted person: always a hat and at least one more thing to look for. */
export function wantedLook(r: Rnd, season: Season): Look {
  const L = randomLook(r, season);
  if (L.hat === 'none')
    L.hat =
      season === 'winter'
        ? r.pick(['beanie', 'bobble', 'top'] as const)
        : r.pick(['cap', 'straw', 'top', 'beanie'] as const);
  if (!L.stripe && !L.glasses && !L.scarf) {
    if (r.chance(0.6)) L.stripe = r.pick(keys(CLOTH).filter((c) => c !== L.shirt));
    else L.glasses = true;
  }
  if (L.hatC === L.shirt) L.hatC = r.pick(keys(CLOTH).filter((c) => c !== L.shirt));
  return L;
}

/** A look-alike: the wanted look with exactly one thing changed. */
export function decoyLook(r: Rnd, t: Look): Look {
  const d: Look = { ...t };
  const other = <T>(all: readonly T[], v: T) => r.pick(all.filter((x) => x !== v));
  switch (
    r.pick([
      'hat',
      'hatC',
      'hatC',
      'shirt',
      'shirt',
      'stripe',
      'bottom',
      'bottomC',
      'glasses',
      'hair',
      'scarf',
    ] as const)
  ) {
    case 'hat':
      d.hat = other(HATS, t.hat);
      break;
    case 'hatC':
      d.hatC = other(keys(CLOTH), t.hatC);
      break;
    case 'shirt':
      d.shirt = other(keys(CLOTH), t.shirt);
      if (d.stripe === d.shirt) d.stripe = null;
      break;
    case 'stripe':
      d.stripe = t.stripe ? null : other(keys(CLOTH), t.shirt);
      break;
    case 'bottom':
      d.bottom = other(BOTTOMS, t.bottom);
      break;
    case 'bottomC':
      d.bottomC = other(keys(PANTS), t.bottomC);
      break;
    case 'glasses':
      d.glasses = !t.glasses;
      break;
    case 'hair':
      d.hair = other(keys(HAIR), t.hair);
      break;
    case 'scarf':
      d.scarf = t.scarf ? null : other(keys(CLOTH), t.shirt);
      break;
  }
  return d;
}

// ------------------------------------------------------------------ animals

export const ANIMALS = [
  'dog',
  'cat',
  'sheep',
  'cow',
  'pig',
  'chicken',
  'duck',
  'horse',
  'pigeon',
  'gull',
  'deer',
] as const;
export type Animal = (typeof ANIMALS)[number];

/** ASCII sprites, facing right, feet on the last row. Letters: a body, b dark, w white, e eye, p pink, y beak, o orange. */
const ANIMAL_ART: Record<Animal, string[]> = {
  dog: ['.......bb', 'b......ae', '.b....aaa', '.aaaaaaa.', '.aaaaaa..', '.a.a..a.a'],
  cat: ['......a.a', 'a.....aaa', 'a.....aea', '.aaaaaaa.', '.aaaaaa..', '.a.a..a.a'],
  sheep: ['..www....', '.wwwwwbb.', 'wwwwwwbeb', 'wwwwwww..', '.wwwww...', '.b.b.b.b.'],
  cow: [
    '..........w',
    '.........bb',
    'b.wwbbwwwbe',
    '.wbbwwwbbwp',
    '.wwwwbbwww.',
    '.wwwwwwww..',
    '.b.b..b.b..',
  ],
  pig: ['......p.', '.pppppppe', 'pppppppppp', '.pppppp..', '.p.p.p.p.'],
  chicken: ['..r.', '.wwe', 'wwwy', 'www.', '.o..'],
  duck: ['...aa.', '...aey', 'w.aa..', 'wwwww.', '.www..'],
  horse: [
    '.........ab',
    '........aaa',
    '........ae.',
    'b.aaaaaaaa.',
    'baaaaaaaa..',
    '.aaaaaaaa..',
    '.a.a...a.a.',
    '.b.b...b.b.',
  ],
  pigeon: ['..ae', 'aaay', '.a..'],
  gull: ['...we', 'wwwwy', '.ww..', '.o...'],
  deer: ['......b.b', '.......bb', '.......ae', 'w.aaaaaaa', '.aaaaaaa.', '.aaaaaa..', '.a.a..a.a'],
};
const ANIMAL_COLORS: Record<Animal, Color[]> = {
  dog: [0x8a5a33, 0xd9b07a, 0x2b2b38, 0xf4f0ff, 0xc98b4a],
  cat: [0x2b2b38, 0xff9a3c, 0x9a9aa8, 0xf4f0ff],
  sheep: [0xf4f0ff],
  cow: [0xf4f0ff],
  pig: [0xffb0c0],
  chicken: [0xf4f0ff, 0xc96a1c],
  duck: [0x2e7d32, 0x8a5a33],
  horse: [0x7a4520, 0x3b2416, 0xd9c89a, 0xf4f0ff],
  pigeon: [0x8a8aa0],
  gull: [0xf4f0ff],
  deer: [0xa86a3a],
};

/** Paints an animal with the feet at (fx, fy). */
export function drawAnimal(
  r: Raster,
  fx: number,
  fy: number,
  kind: Animal,
  rand: Rnd,
  flip = false,
) {
  const art = ANIMAL_ART[kind];
  const main = rand.pick(ANIMAL_COLORS[kind]);
  const pal: Record<string, Color> = {
    a: main,
    b: tint(main === 0xf4f0ff ? 0x777777 : main, -0.45),
    w: 0xf4f0ff,
    e: DARK,
    p: 0xffa0b4,
    y: 0xffb020,
    o: 0xff8a1a,
    r: 0xe8323c,
  };
  if (kind === 'cow') pal.b = 0x2b2b38;
  if (kind === 'sheep' || kind === 'chicken') pal.b = 0x2b2b38;
  const w = Math.max(...art.map((l) => l.length));
  const s = new Raster(w, art.length + 1);
  art.forEach((line, y) =>
    [...line].forEach((ch, x) => {
      if (ch !== '.') s.px(x, y, pal[ch] ?? main);
    }),
  );
  s.shade(1, art.length, w - 2, 1, 0, 0.25);
  r.blit(s, fx - (w >> 1), fy - art.length, { flip });
}

/** Width and height of an animal sprite (for placement). */
export function animalSize(kind: Animal): [number, number] {
  const art = ANIMAL_ART[kind];
  return [Math.max(...art.map((l) => l.length)), art.length + 1];
}
