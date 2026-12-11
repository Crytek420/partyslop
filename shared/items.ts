/**
 * Accessories for the pixel avatars – shared by the phone (shop), the TV (rendering) and the
 * server (validation, shop listing). No DOM in here.
 *
 * An item: { id, slot, name, art: { rows, colors }, …slot specific anchor, price, unlock }
 *   rows    pixel rows, one character per art pixel ('.' = transparent)
 *   colors  character → color; 'C' is always the player's color, 'D' a darker, 'E' a lighter shade
 *           of it. The client adds a light top edge and a dark bottom edge (unless `flat`).
 *   price   gold to buy it (default ITEM_PRICE; 0 = free for everybody)
 *   unlock  null, or { achievement: '<game>:<id>' }: not for sale – the item is a reward for that
 *           achievement (hidden as "?" in the shop until then). See server/shop.ts.
 *
 * Art pixels are half a layout pixel ("16 bit": twice the resolution of the old 8-bit look).
 * Anchors (art pixels; the head is 40×40, the torso 24×28):
 *   hat      centred above the head, `sink` rows overlap the head (negative: floats above it)
 *   hair     like hats, drawn over the head and under glasses and hats
 *   glasses  centred on the head, top row at head + `y`
 *   cape     centred behind the torso, top row at torso + `y`
 *   outfit   drawn over the torso: art.torso(width) returns the rows for the torso width of the
 *            body build (slim 16, normal 24, fat 36); `arms` / `legs` recolor arms (sleeves) and
 *            legs (trousers); `noArms` hides the arms – the outfit draws them itself and is `wrap`
 *            pixels wider on each side (straitjacket)
 *   boots    one boot per foot (drawn for the left foot, mirrored for the right one); `dx` moves
 *            the left boot relative to the foot so the toe can stick out
 * Custom items (PNG files in <content>/shop/<slot folder>/) use the same anchors with defaults.
 *
 * Back sides: every avatar can be drawn from behind (`facing: 'back'`, e.g. the bowler on the TV).
 * Every built-in item has `back`: its art as seen from behind (already left/right as on screen,
 * same anchors – for outfits again a `torso(w)` generator), or `null` when it can't be seen from
 * behind (most glasses). Custom items: an optional `<name>.back.png` next to the item, otherwise
 * the server mirrors the front (glasses: hidden).
 */
import {
  mirrorRows,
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
  rim,
  P,
  hair,
  faceWindow,
  strands,
  shine,
  type Grid,
  type Pt,
} from './pixelkit.ts';
import { FUN_ITEMS } from './items-fun.ts';
import { PREMIUM_ITEMS } from './items-premium.ts';
export const SLOTS = [
  'hat',
  'hair',
  'glasses',
  'outfit',
  'pants',
  'arms',
  'cape',
  'boots',
] as const;
export type Slot = (typeof SLOTS)[number];
/** How far a profile moves its glasses up (negative) or down (positive), in art pixels. */
export const GLASSES_Y_MAX = 8;
/** A valid glasses offset from untrusted input, or null. */
export const glassesYOf = (x: unknown): number | null =>
  Number.isInteger(x) && Math.abs(x as number) <= GLASSES_Y_MAX ? (x as number) : null;
/** Body builds a profile can choose. */
export const BUILDS = ['slim', 'normal', 'fat'] as const;
export type Build = (typeof BUILDS)[number];
/** Head skins instead of the pixel face (robot: the default look of bots). */
export const SKINS = ['robot'] as const;
export type Skin = (typeof SKINS)[number];
/** Emotions a player can upload an own selfie for (idle = the normal profile picture). */
export const FACE_EMOTIONS = [
  'happy',
  'laughing',
  'proud',
  'thinking',
  'surprised',
  'angry',
  'sad',
] as const;
export type FaceEmotion = (typeof FACE_EMOTIONS)[number];
/** Emotions an emote can trigger on the sender's avatar (every pose except idle). */
export const EMOTE_EMOTIONS = [...FACE_EMOTIONS, 'disappointed'] as const;
export type Emotion = (typeof EMOTE_EMOTIONS)[number];
/** Every avatar pose: the emotions plus the neutral one. */
export type Pose = Emotion | 'idle';

/** Type guards for untrusted strings (request bodies, URLs, websocket messages). */
const oneOf =
  <T extends string>(list: readonly T[]) =>
  (x: unknown): x is T =>
    list.includes(x as T);
export const isSlot = oneOf(SLOTS);
export const isBuild = oneOf(BUILDS);
export const isFaceEmotion = oneOf(FACE_EMOTIONS);
export const isEmotion = oneOf(EMOTE_EMOTIONS);

/** Pixel art: rows of characters, each mapped to a color ('.' = transparent, 'C'/'D'/'E' = player color). */
export interface PixelArt {
  rows?: string[];
  /** outfits: the rows for a torso of width w (depends on the body build) */
  torso?: (w: number) => string[];
  colors: Record<string, string>;
  /** no automatic edge shading (highlight on top, shadow below) */
  flat?: boolean;
  /**
   * Animated items: further frames (rows like `rows`, frame 0 is `rows` itself). The avatar
   * flips through them every `frameMs` of the item.
   */
  frames?: string[][];
}

/**
 * Trousers (slot `pants`): the legs in `legs`; `shorts` = only the top n rows of the legs are
 * covered (the rest is bare skin); `stripe`: a stripe down the outside of each leg. The item's
 * art (`torso(w)`, optional) is drawn over the bottom of the torso from torso row `y` on – the
 * waistband, and whatever sits in front (it may reach below the torso, between the legs).
 */
export interface PantsSpec {
  legs: string;
  shorts?: number;
  stripe?: string;
  /** colour of the bare legs below shorts (default: the skin of the hands) */
  skin?: string;
  /** tiled over the trousers (plaid, galaxy print …) */
  pattern?: PixelArt;
}

/**
 * Arm skins (slot `arms`). `sleeve` / `hand` recolor arms and hands, `puff` makes the arms wider
 * (negative: thinner) on each side, `pattern` is tiled over arms and hands (tattoos …).
 * The item's art (if any) is placed by `place`:
 *   wrist   at the wrist of the hands (`sides`: 'both' or 'one' – one hand only, like a watch)
 *   hand    centred on the hands, replacing them (gloves)
 *   upper   on the upper arms (water wings, balloon muscles)
 *   gadget  held in one hand: that arm is fixed (it holds the thing in every pose), only the other
 *           arm acts out the poses. `grip` = the art pixel that sits in the middle of the hand;
 *           `over`: the art is drawn over the hand (else the hand holds it from the front).
 */
export interface ArmSpec {
  place?: 'wrist' | 'hand' | 'upper' | 'gadget';
  sides?: 'both' | 'one';
  sleeve?: string;
  hand?: string;
  puff?: number;
  pattern?: PixelArt;
  grip?: [number, number];
  over?: boolean;
  /** gadgets: held in front of the belly (low, default) or raised (high – "cheers!") */
  hold?: 'low' | 'high';
  /** longer arms: the forearm grows by n art pixels towards the hand, the hand moves along */
  stretch?: number;
  /**
   * Muscle arms: drawn as a tube along the arm (shoulder → hand) with big shoulders, biceps and
   * forearms, `muscle` times the normal size (1 ≈ shoulders twice as wide as an arm). `upper` art
   * sits on the biceps then (tattoos).
   */
  muscle?: number;
}

/** Where an item sits on the avatar (see the anchors above). */
export interface ItemAnchors {
  sink?: number;
  y?: number;
  dx?: number | null;
  arms?: string;
  legs?: string;
  noArms?: boolean;
  wrap?: number;
  pants?: PantsSpec;
  arm?: ArmSpec;
  /** animated items: ms per frame (see PixelArt.frames) */
  frameMs?: number;
}

/** A rule that has to be met before an item can be used. */
export interface UnlockRule {
  achievement?: string;
}

export interface Item extends ItemAnchors {
  id: string;
  slot: Slot;
  name: string;
  /** built-in items: pixel art drawn by the client */
  art?: PixelArt;
  /** built-in items: the art seen from behind (null: not visible from behind) */
  back?: PixelArt | null;
  /** custom items: a PNG */
  url?: string;
  custom?: boolean;
  builtin?: boolean;
  price: number;
  unlock: UnlockRule | null;
  /**
   * Rarity: shown as a colored border in the shop (rare blue, epic pink, legendary gold) and
   * priced by TIER_PRICE. Animated items are at least rare.
   */
  tier?: Tier;
  /** adult item (18+): hidden in SFW lobbies and taken off when its wearer joins one */
  nsfw?: boolean;
}

/** Folder names of custom items (in CONTENT_DIR/shop/) */
export const SLOT_FOLDERS: Record<Slot, string> = {
  hat: 'hut',
  hair: 'frisur',
  glasses: 'brille',
  outfit: 'kleidung',
  pants: 'hose',
  arms: 'arme',
  cape: 'umhang',
  boots: 'schuhe',
};
/** Max size (art pixels) of custom item images per slot */
export const SLOT_MAX: Record<Slot, [number, number]> = {
  hat: [48, 20],
  hair: [56, 44],
  glasses: [36, 12],
  outfit: [36, 30],
  pants: [36, 16],
  arms: [12, 10],
  cape: [52, 48],
  boots: [18, 12],
};
export const SLOT_DEFAULTS: Record<Slot, ItemAnchors> = {
  hat: { sink: 4 },
  hair: { sink: 12 },
  glasses: { y: 14 },
  outfit: {},
  pants: { y: 20 },
  arms: { arm: { place: 'wrist' } },
  cape: { y: -2 },
  boots: { dx: null },
};

/** Which way an avatar looks: at the viewer, or away from it (seen from behind). */
export const FACINGS = ['front', 'back'] as const;
export type Facing = (typeof FACINGS)[number];

export { mirrorRows };

// ================================================================ drawing toolkit: shared/pixelkit.ts

// ================================================================ hats
// Hats are centred above the 40 × 40 head; `sink` rows overlap it (at most 16 rows stick out).

const partyHat = (back: boolean) => {
  const g = grid(26, 22);
  poly(
    g,
    [
      [2, 20],
      [13, 1],
      [24, 20],
    ],
    'p',
  );
  map(g, (c, x, y) => c === 'p' && (x + y * (back ? -1 : 1) + 40) % 9 < 3 && 'y');
  // the right side of the cone is in the shade
  map(g, (c, x, y) => c !== '.' && x > 13 + (y - 1) * 0.42 && (c === 'p' ? 'q' : 'o'));
  disk(g, 13, 2.5, 3.2, 'w');
  put(g, 12, 1, 'W');
  rect(g, 1, 19, 24, 3, 'c');
  hline(g, 1, 24, 19, 'C');
  return toRows(g);
};
const topHat = (back: boolean) => {
  const g = grid(30, 21);
  rect(g, 6, 0, 18, 15, 'k');
  hline(g, 7, 22, 0, 'g');
  if (!back) {
    rect(g, 8, 1, 2, 9, 'g');
    put(g, 8, 11, 'g');
  }
  rect(g, 21, 1, 3, 14, 'K');
  rect(g, 6, 10, 18, 4, 'r');
  hline(g, 6, 23, 13, 'R');
  if (!back) rect(g, 18, 10, 3, 4, 'R');
  hline(g, 1, 28, 15, 'g');
  rect(g, 0, 16, 30, 3, 'k');
  hline(g, 2, 27, 19, 'K');
  return toRows(g);
};
const cowboyHat = (back: boolean) => {
  const g = grid(52, 20);
  // crown with the pinch on top
  poly(
    g,
    [
      [16, 14],
      [17, 3],
      [21, 0],
      [26, 2],
      [31, 0],
      [35, 3],
      [36, 14],
    ],
    'b',
  );
  line(g, 26, 2, 26, 8, 'd');
  if (!back) {
    line(g, 19, 3, 19, 12, 'l');
    line(g, 20, 2, 20, 6, 'l');
  }
  rect(g, 16, 10, 21, 3, 'd');
  if (!back) {
    rect(g, 24, 10, 4, 3, 'y');
    put(g, 25, 11, 'd');
    put(g, 26, 11, 'd');
  }
  // the brim, curled up at both ends
  ellipse(g, 26, 15, 22, 3.2, 'b');
  tube(g, [6, 15], [1, 15], [1, 9], 2.2, 1.4, 'b');
  tube(g, [46, 15], [51, 15], [51, 9], 2.2, 1.4, 'b');
  map(g, (c, x, y) => c === 'b' && y >= 16 && x > 4 && x < 48 && 'D');
  hline(g, 8, 44, 13, 'l');
  return toRows(g);
};
const vikingHelm = () => {
  const g = grid(56, 22);
  ellipse(g, 28, 17, 21, 16, 's');
  rect(g, 0, 18, 56, 4, '.');
  rect(g, 7, 16, 42, 5, 'g');
  hline(g, 7, 48, 16, 'G');
  for (let x = 10; x < 48; x += 5) put(g, x, 18, 'G');
  rect(g, 27, 2, 2, 14, 'S');
  map(
    g,
    (c, x, y) => c === 's' && ((x - 28) / 18) ** 2 + ((y - 15) / 12) ** 2 > 1 && x < 26 && 'S',
  );
  map(g, (c, x) => c === 's' && x > 40 && 'k');
  for (const side of [0, 1]) {
    const f = (x: number) => (side ? 55 - x : x);
    const h = grid(56, 22);
    tube(h, [11, 15], [1, 15], [3, 0], 3.6, 0.9, 'w');
    for (const t of [0.35, 0.6]) {
      const [bx, by] = bez([11, 15], [1, 15], [3, 0], t);
      disk(h, bx, by, 3.8 - 2.7 * t, 'W', 'w');
    }
    h.forEach((row, y) =>
      row.forEach((ch, x) => {
        if (ch !== '.' && at(g, f(x), y) === '.') put(g, f(x), y, ch);
      }),
    );
  }
  return toRows(g);
};
const wizardHat = (back: boolean) => {
  const g = grid(34, 22);
  poly(
    g,
    [
      [5, 18],
      [13, 9],
      [19, 2],
      [25, 0],
      [28, 3],
      [23, 5],
      [21, 10],
      [29, 18],
    ],
    'u',
  );
  map(g, (c, x, y) => c === 'u' && x > 16 + (18 - y) * 0.2 && 'v');
  if (!back) {
    for (const [x, y] of [
      [13, 13],
      [21, 9],
      [17, 16],
    ]) {
      put(g, x, y, 'y');
      put(g, x - 1, y, 'Y');
      put(g, x + 1, y, 'Y');
      put(g, x, y - 1, 'Y');
      put(g, x, y + 1, 'Y');
    }
    disk(g, 22, 15, 2.4, 'y');
    disk(g, 23.2, 14.2, 2, 'u');
  }
  put(g, 27, 1, 'y');
  rect(g, 4, 16, 26, 2, 'y');
  ellipse(g, 17, 19.5, 17, 2.6, 'u');
  hline(g, 2, 31, 18, 'U');
  return toRows(g);
};
/** f = animation frame 0…3: the propeller turns (full, foreshortened, edge-on, turned round). */
const propellerCap = (back: boolean, f = 0) => {
  const g = grid(30, 20);
  ellipse(g, 15, 17, 14, 12, 'r');
  rect(g, 0, 18, 30, 2, '.');
  map(g, (c, x) =>
    c === 'r' && (back ? x >= 20 : x < 10)
      ? 'r'
      : c === 'r' && x >= 10 && x < 20
        ? 'y'
        : c === 'r'
          ? 'b'
          : null,
  );
  vline(g, 9, 6, 17, 'd');
  vline(g, 20, 6, 17, 'd');
  rect(g, 1, 16, 28, 3, 'g');
  hline(g, 1, 28, 16, 'G');
  rect(g, 14, 2, 2, 4, 'k');
  const [l, r] = f === 3 ? ['b', 'r'] : ['r', 'b'];
  const len = [7, 4, 1.4, 6][f];
  ellipse(g, 15 - len - 0.5, 2, len, f === 2 ? 1.2 : 1.6, l);
  ellipse(g, 15 + len + 0.5, 2, len, f === 2 ? 1.2 : 1.6, r);
  disk(g, 15, 2, 1.6, 'y');
  return toRows(g);
};
const chefHat = (back: boolean) => {
  const g = grid(30, 22);
  rect(g, 5, 10, 20, 12, 'w');
  for (const [x, y, r] of [
    [8, 8, 6],
    [15, 5.5, 7],
    [22, 8, 6],
    [11, 11, 5],
    [19, 11, 5],
  ] as [number, number, number][])
    disk(g, x, y, r, 'w');
  for (const [x, y, r] of [
    [8, 8, 6],
    [15, 5.5, 7],
    [22, 8, 6],
  ] as [number, number, number][]) {
    map(
      g,
      (c, px, py) =>
        c === 'w' &&
        (px + 0.5 - x) ** 2 + (py + 0.5 - y) ** 2 > (r - 1.6) ** 2 &&
        (px + 0.5 - x) ** 2 + (py + 0.5 - y) ** 2 <= r * r &&
        py > y + (back ? 1 : 2) &&
        's',
    );
  }
  for (let x = 8; x < 24; x += 4) vline(g, x, 14, 18, 'S');
  rect(g, 5, 18, 20, 4, 'w');
  hline(g, 5, 24, 18, 's');
  return toRows(g);
};
const knightHelm = (back: boolean) => {
  const g = grid(44, 44);
  rect(g, 0, 0, 44, 44, 's');
  for (const [x, y] of [
    [0, 0],
    [1, 0],
    [2, 0],
    [0, 1],
    [0, 2],
    [1, 1],
  ] as Pt[])
    for (const [fx, fy] of [
      [x, y],
      [43 - x, y],
      [x, 43 - y],
      [43 - x, 43 - y],
    ] as Pt[])
      put(g, fx, fy, '.');
  rect(g, 3, 3, 2, 34, 'L');
  rect(g, 0, 38, 44, 6, 'm');
  hline(g, 1, 42, 38, 'L');
  for (let x = 4; x < 42; x += 6) put(g, x, 41, 'L');
  if (back) {
    vline(g, 21, 1, 37, 'm');
    vline(g, 22, 1, 37, 'L');
    for (let x = 4; x < 42; x += 5) put(g, x, 10, 'L');
    return toRows(g);
  }
  // the visor: a cross-shaped slit, breathing holes on the right
  rect(g, 5, 15, 34, 3, 'k');
  rect(g, 20, 7, 4, 26, 'k');
  rect(g, 19, 6, 6, 1, 'm');
  hline(g, 5, 38, 18, 'm');
  for (let y = 23; y < 34; y += 4) for (let x = 28; x < 38; x += 4) rect(g, x, y, 2, 2, 'k');
  return toRows(g);
};
const fastFoodCap = (back: boolean) => {
  const g = grid(46, 18);
  ellipse(g, 23, 15, 20, 14, 'r');
  rect(g, 0, 15, 46, 3, '.');
  rect(g, 3, 12, 40, 3, 'R');
  vline(g, 23, 2, 11, 'R');
  map(g, (c, x, y) => c === 'r' && ((x - 18) / 14) ** 2 + ((y - 4) / 5) ** 2 < 1 && x < 22 && 'l');
  if (back) {
    // the strap opening at the back of the head
    ellipse(g, 23, 14, 5, 3, '.');
    hline(g, 18, 28, 14, 'y');
    return toRows(g);
  }
  rect(g, 17, 5, 12, 6, 'y');
  rect(g, 19, 6, 8, 1, 'o');
  rect(g, 18, 7, 10, 2, 'R');
  rect(g, 19, 9, 8, 1, 'o');
  // the visor sticks out to the left
  ellipse(g, 9, 15, 10, 2.5, 'v');
  rect(g, 0, 15, 22, 1, 'y');
  return toRows(g);
};
const santaHat = (back: boolean) => {
  const g = grid(38, 22);
  poly(
    g,
    [
      [4, 17],
      [11, 6],
      [19, 1],
      [27, 3],
      [33, 9],
      [34, 14],
      [30, 13],
      [26, 8],
      [30, 17],
    ],
    'r',
  );
  map(g, (c, x, y) => c === 'r' && x > 22 + (y - 4) * 0.4 && 'R');
  line(g, 13, 7, 18, 3, 'l');
  disk(g, 33, 14, 3.6, 'w');
  put(g, 32, 12, 'W');
  ellipse(g, 17, 18.5, 17, 3.5, 'w');
  map(g, (c, x, y) => c === 'w' && y > 15 && noise(x >> 1, y >> 1, 3) < 0.25 && 'W');
  return toRows(g);
};
const halo = () => {
  const g = grid(32, 8);
  ellipse(g, 16, 4, 15.5, 3.8, 'y');
  ellipse(g, 16, 4, 10.5, 1.6, '.');
  map(g, (c, x, y) => c === 'y' && y < 3 && 'w');
  map(g, (c, x, y) => c === 'y' && y > 5 && 'o');
  return toRows(g);
};
const devilHorns = () => {
  const g = grid(44, 14);
  tube(g, [9, 13], [3, 11], [2, 0], 3.4, 0.6, 'r');
  map(g, (c, x, y) => c === 'r' && x > 5 + (13 - y) * -0.1 && x > 6 && 'd');
  map(g, (c, x, y) => c === 'r' && at(g, x - 1, y) === '.' && 'l');
  symmetric(g);
  return toRows(g);
};
const unicornHorn = (back: boolean) => {
  const g = grid(16, 20);
  poly(
    g,
    [
      [3.5, 18],
      [8, 0],
      [12.5, 18],
    ],
    'w',
  );
  map(g, (c, x, y) => c === 'w' && (y * 2 + (back ? -x : x) + 40) % 7 < 2 && 'y');
  map(g, (c, x) => c !== '.' && x >= 9 && (c === 'w' ? 'W' : 'Y'));
  rect(g, 1, 17, 14, 3, 'p');
  hline(g, 1, 14, 19, 'P');
  return toRows(g);
};

// ================================================================ glasses
// 32–36 wide, centred on the head; their top row sits at head row `y` (the eyes are rows 16–22).

const sunglasses = () => {
  const g = grid(32, 9);
  for (const x0 of [1, 18]) {
    rect(g, x0, 1, 13, 6, 'k');
    rect(g, x0 + 1, 7, 11, 1, 'k');
    rect(g, x0 + 2, 8, 9, 1, 'k');
    rect(g, x0 + 1, 2, 11, 3, 'm');
    line(g, x0 + 3, 5, x0 + 6, 2, 'g');
    line(g, x0 + 5, 5, x0 + 8, 2, 'g');
  }
  rect(g, 0, 0, 32, 2, 'k');
  hline(g, 2, 29, 0, 'f');
  return toRows(g);
};
const hornRims = () => {
  const g = grid(32, 10);
  for (const x0 of [1, 18]) {
    rect(g, x0, 0, 13, 10, 'k');
    rect(g, x0 + 2, 2, 9, 6, '.');
    hline(g, x0, x0 + 12, 0, 'K');
    put(g, x0 + 3, 3, 'w');
    put(g, x0 + 4, 3, 'w');
    put(g, x0 + 3, 4, 'w');
  }
  rect(g, 14, 2, 4, 2, 'k');
  rect(g, 0, 1, 1, 2, 'k');
  rect(g, 31, 1, 1, 2, 'k');
  return toRows(g);
};
const heartGlasses = () => {
  const g = grid(32, 12);
  for (const x0 of [1, 18]) {
    disk(g, x0 + 3.5, 3.5, 3.5, 'k');
    disk(g, x0 + 9.5, 3.5, 3.5, 'k');
    poly(
      g,
      [
        [x0, 4],
        [x0 + 6.5, 11.5],
        [x0 + 13, 4],
      ],
      'k',
    );
    disk(g, x0 + 3.5, 3.8, 2.4, 'p');
    disk(g, x0 + 9.5, 3.8, 2.4, 'p');
    poly(
      g,
      [
        [x0 + 1.4, 4.4],
        [x0 + 6.5, 9.8],
        [x0 + 11.6, 4.4],
      ],
      'p',
    );
    put(g, x0 + 3, 2, 'w');
    put(g, x0 + 2, 3, 'w');
    map(g, (c, x, y) => c === 'p' && y > 6 && x > x0 + 6 && 'q');
  }
  rect(g, 14, 3, 4, 2, 'k');
  return toRows(g);
};
const monocle = () => {
  const g = grid(32, 12);
  disk(g, 22, 6, 5.5, 'y');
  disk(g, 22, 6, 4, '.');
  map(g, (c, x, y) => c === 'y' && y > 6 && x > 21 && 'o');
  put(g, 20, 4, 'w');
  put(g, 21, 3, 'w');
  put(g, 20, 5, 'w');
  for (let i = 0; i < 6; i++) put(g, 26 - (i % 2), 10 + (i >> 1), i % 2 ? 'o' : 'y');
  return toRows(g);
};
const glasses3d = () => {
  const g = grid(32, 9);
  rect(g, 0, 0, 32, 9, 'w');
  rect(g, 2, 2, 12, 5, 'r');
  rect(g, 18, 2, 12, 5, 'b');
  hline(g, 2, 13, 2, 'R');
  hline(g, 18, 29, 2, 'B');
  rect(g, 14, 6, 4, 3, '.');
  hline(g, 0, 31, 8, 'W');
  return toRows(g);
};
const nightVision = () => {
  const g = grid(36, 10);
  rect(g, 0, 3, 36, 4, 's');
  for (const x0 of [4, 20]) {
    rect(g, x0, 0, 12, 10, 'm');
    hline(g, x0, x0 + 11, 0, 'M');
    disk(g, x0 + 6, 5, 4, 'g');
    disk(g, x0 + 6, 5, 2.6, 'G');
    put(g, x0 + 5, 3, 'W');
    put(g, x0 + 4, 4, 'W');
  }
  rect(g, 16, 2, 4, 6, 'k');
  return toRows(g);
};

// ================================================================ capes
// Centred behind the torso, top row at torso row `y`. The folds run down and fan out.

const capeGrid = (w: number, h: number, trim: string | null = null) => {
  const g = grid(w, h);
  for (let y = 0; y < h; y++) {
    const width = Math.min(w, 24 + Math.round((y / (h - 1)) * (w - 24)) + (y < 4 ? 0 : 4));
    const pad = Math.floor((w - width) / 2);
    for (let x = pad; x < pad + width; x++) {
      const t = ((x - pad + 0.5) / width) * 5;
      const f = t - Math.floor(t);
      let ch = 'm';
      if (y > 5 && f < 0.16) ch = 'f';
      else if (y > 5 && f < 0.3) ch = 'L';
      if (trim && y >= h - 3) ch = trim;
      put(g, x, y, ch);
    }
    // scalloped hem: the folds lift the bottom edge
    if (y === h - 1)
      for (let x = pad; x < pad + width; x++)
        if ((((x - pad) / width) * 5) % 1 < 0.16) put(g, x, y, '.');
  }
  return g;
};
const capeArt = (
  w: number,
  h: number,
  colors: Record<string, string>,
  trim: string | null,
  backPaint: (g: Grid) => void,
): { art: PixelArt; back: PixelArt } => {
  const front = capeGrid(w, h, trim);
  const back = capeGrid(w, h, trim);
  backPaint(back);
  return { art: P(toRows(front), colors), back: P(toRows(back), colors) };
};

// ================================================================ outfits
// Generated for any torso width w (16 slim, 24 normal, 36 fat; 28 rows).
const TH = 28;

const sixPack = (w: number) => {
  const g = grid(w, TH, 's');
  const c = w / 2;
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? 2 : c + 1;
    const x1 = s < 0 ? c - 2 : w - 3;
    hline(g, x0, x1, 3, 'l');
    hline(g, x0 + 1, x1 - 1, 8, 'd');
    put(g, s < 0 ? x1 : x0, 7, 'd');
  }
  vline(g, c - 1, 10, 24, 'd');
  for (const y of [11, 15, 19]) {
    hline(g, Math.max(2, c - 6), c - 3, y + 3, 'd');
    hline(g, c + 1, Math.min(w - 3, c + 4), y + 3, 'd');
    hline(g, Math.max(2, c - 6), c - 4, y, 'l');
    hline(g, c + 1, Math.min(w - 3, c + 3), y, 'l');
  }
  rect(g, c - 1, 25, 2, 1, 'd');
  return toRows(g);
};
const sixPackBack = (w: number) => {
  const g = grid(w, TH, 's');
  const c = w / 2;
  vline(g, c - 1, 3, 25, 'd');
  vline(g, c, 3, 25, 'l');
  for (const s of [-1, 1]) {
    const x = s < 0 ? Math.max(2, c - 7) : c + 2;
    line(g, x, 4, x + 4, 9, 'd');
    hline(g, x, x + 4, 3, 'l');
  }
  return toRows(g);
};
const knight = (back: boolean) => (w: number) => {
  const g = grid(w, TH, 'w');
  map(g, (ch, x, y) => (x < 3 || x >= w - 3) && ((x + y) % 2 ? 'm' : 'M'));
  const c = w / 2;
  rect(g, c - 2, 3, 4, 18, 'k');
  rect(g, Math.max(4, c - 7), 8, Math.min(w - 8, 14), 4, 'k');
  if (!back) {
    vline(g, c - 2, 3, 20, 'K');
    hline(g, Math.max(4, c - 7), Math.min(w - 5, c + 6), 8, 'K');
  }
  rect(g, 0, 23, w, 3, 'b');
  hline(g, 0, w - 1, 23, 'B');
  if (!back) {
    rect(g, c - 2, 22, 4, 5, 'y');
    rect(g, c - 1, 23, 2, 3, 'b');
  }
  hline(g, 3, w - 4, TH - 1, 'W');
  return toRows(g);
};
const fastFood = (back: boolean) => (w: number) => {
  const g = grid(w, TH, 'r');
  const c = w / 2;
  rect(g, 0, 0, w, 2, 'y');
  if (!back) {
    rect(g, c - 4, 2, 8, 2, 'y');
    rect(g, c - 2, 4, 4, 2, 'y');
    vline(g, c, 6, 20, 'R');
    for (let y = 8; y < 21; y += 4) put(g, c - 1, y, 'w');
    const tw = Math.min(7, c - 3);
    rect(g, 1, 8, tw, 5, 'w');
    hline(g, 2, tw - 1, 10, 'k');
    put(g, 2, 9, 'r');
  }
  rect(g, 0, 21, w, 2, 'y');
  if (back) {
    rect(g, c - 4, 19, 8, 6, 'y');
    rect(g, c - 1, 25, 2, 3, 'y');
    rect(g, c - 2, 20, 4, 4, 'o');
  }
  map(g, (ch, x, y) => ch === 'r' && (x === 0 || x === w - 1) && y > 2 && 'R');
  return toRows(g);
};
const pastor = (back: boolean) => (w: number) => {
  const g = grid(w, TH, 'k');
  const c = w / 2;
  hline(g, 0, w - 1, 0, 'g');
  if (back) {
    rect(g, c - 4, 0, 8, 2, 'w');
    rect(g, 0, 22, w, 2, 'g');
    vline(g, c - 1, 3, 21, 'G');
    return toRows(g);
  }
  rect(g, c - 2, 0, 4, 3, 'w');
  line(g, c - 6, 1, c - 2, 8, 'y');
  line(g, c + 5, 1, c + 1, 8, 'y');
  rect(g, c - 1, 9, 2, 8, 'y');
  rect(g, c - 3, 11, 6, 2, 'y');
  for (let y = 19; y < 27; y += 3) rect(g, c - 1, y, 2, 1, 'G');
  rect(g, 0, 22, w, 2, 'g');
  return toRows(g);
};
/** Straitjacket: w includes the 6 wrap columns on each side (arms bound to the body). */
const straitjacket = (back: boolean) => (w: number) => {
  const g = grid(w, TH, 'c');
  for (const [x, y] of [
    [0, 0],
    [1, 0],
    [2, 0],
    [0, 1],
    [0, 2],
    [1, 1],
  ] as Pt[]) {
    put(g, x, y, '.');
    put(g, w - 1 - x, y, '.');
  }
  put(g, 0, TH - 1, '.');
  put(g, w - 1, TH - 1, '.');
  // the sleeves along the sides
  rect(g, 0, 3, 5, 20, 'a');
  rect(g, w - 5, 3, 5, 20, 'a');
  vline(g, 5, 3, 22, 'A');
  vline(g, w - 6, 3, 22, 'A');
  if (!back) {
    // crossed over the chest
    line(g, 4, 9, w - 5, 17, 'a', 4);
    line(g, w - 5, 9, 4, 17, 'a', 4);
  } else {
    vline(g, w / 2 - 1, 1, 26, 'A');
  }
  const straps = back ? [5, 13, 21] : [5, 21];
  for (const y of straps) {
    rect(g, 0, y, w, 2, 'b');
    rect(g, w / 2 - 2, y - 1, 4, 4, 'y');
    rect(g, w / 2 - 1, y, 2, 2, 'b');
  }
  return toRows(g);
};

// ================================================================ boots
// One boot, drawn for the left foot (mirrored for the right one); the leg is 8 wide.

const SNEAKER = [
  '....rrrrrrr.',
  '...rrwrwrrr.',
  '..rrrrrrrrrr',
  '.rrwwwwrrrrr',
  'rrrrrrwwwrrr',
  'rrrrrrrrrrrr',
  'WWWWWWWWWWWW',
  'kkkkkkkkkkkk',
];
const SNEAKER_BACK = [
  '....rrrrrrr.',
  '....rrrrrrr.',
  '....rrwwrrr.',
  '....rrrrrrr.',
  '...rrrrrrrr.',
  '...rrrrrrrr.',
  '...WWWWWWWW.',
  '...kkkkkkkk.',
];
const COWBOY_BOOT = [
  '....bbbbbbb.',
  '....bybbbyb.',
  '....bbybybb.',
  '....bbbybbb.',
  '....bbbbbbb.',
  '....dddddddd',
  '...bbbbbbbbb',
  '.bbbbbbbbbbb',
  'bbbbbbbbbbbb',
  'kkkkkkk..kkk',
  '.........y.y',
];
const COWBOY_BACK = [
  '....bbbbbbb.',
  '....bbbbbbb.',
  '....bbbbbbb.',
  '....bbbbbbb.',
  '....bbbbbbb.',
  '....dddddddd',
  '....bbbbbbbb',
  '....bbbbbbbb',
  '....bbbbbbbb',
  '....kkkkkkkk',
  '...yyy..yyy.',
];
const RAIN_BOOT = [
  '.llllllllll',
  '.yyyyyyyyyy',
  '.yyyyyyyyyy',
  '.yyyyyyyyyy',
  '.yyyyyyyyyy',
  '.yyyyyyyyyy',
  'yyyyyyyyyyy',
  'yyyyyyyyyyy',
  'kkkkkkkkkkk',
  'kkkkkkkkkkk',
];
const RAIN_BACK = [
  '.llllllllll',
  '.yyyyyyyyyy',
  '.yyyyyyyyyy',
  '.yyyyyyyyyy',
  '.yyyyyyyyyy',
  '.yyyyyyyyyy',
  '.yyyyyyyyyy',
  '.yyyyyyyyyy',
  '.kkkkkkkkkk',
  '.kkkkkkkkkk',
];
const CLOWN_SHOE = [
  '..........rrrrrr',
  '.....rrrrrrrrrrr',
  '...rrwwrrrrrrrrr',
  '..rrwwrrrrrrrrrr',
  '.rrrrrrrrrrrrrrr',
  'rrrrrrrrrrrrrrrr',
  'kkkkkkkkkkkkkkkk',
  '.kkkkkkkkkkkkkk.',
];
const CLOWN_BACK = [
  '..........rrrrrr',
  '..........rrrrrr',
  '...rrrrrrrrrrrrr',
  '..rrrrrrrrrrrrrr',
  '.rrrrrrrrrrrrrrr',
  'rrrrrrrrrrrrrrrr',
  'kkkkkkkkkkkkkkkk',
  '.kkkkkkkkkkkkkk.',
];
const GOLD_SHOE = [
  '....yyyyyyy.',
  '...yywyyyyy.',
  '..yywyyyyyyy',
  '.yyyyyyyyyyy',
  'yyyyyyyyyyyy',
  'yyyyyyyyyyyy',
  'dddddddddddd',
  'DDDDDDDDDDDD',
];
const GOLD_BACK = [
  '....yyyyyyy.',
  '....yyyyyyy.',
  '....yywyyyy.',
  '....yyyyyyy.',
  '...yyyyyyyy.',
  '...yyyyyyyy.',
  '...dddddddd.',
  '...DDDDDDDD.',
];

// ================================================================ hairstyles
// Hair is drawn over the head (under glasses and hats). A hair grid is `w` wide and centred on the
// 40 × 40 head; `above` rows stick out above it (at most 16), the rest covers the head from its
// top row on. The face (brows from head row 9, eyes 13–22, mouth to 32) stays free – only
// fringes and the sides cover the head. Every style has its own back side.

const AFRO = hair(60, 14, 30, (g, back, h) => {
  ellipse(g, 30, 22, 27, 21, 'a');
  for (let i = 0; i < 18; i++) {
    const t = (i / 18) * Math.PI * 2;
    disk(g, 30 + Math.cos(t) * 25, 22 + Math.sin(t) * 19, 4.2, 'a');
  }
  if (!back) faceWindow(g, h, 9, 4);
  // tight curls: light dabs on top, dark ones below
  map(g, (c, x, y) => {
    if (c !== 'a') return null;
    const n = noise(x >> 1, y >> 1, 1);
    if (n < 0.16 && y < 30) return 'l';
    if (n > 0.84) return 'd';
    return (x + y * 3) % 11 === 0 && 'd';
  });
  shine(g, 'a', 'l', 30, 22, 26, 20, 3, 6, 30);
});
const SPIKES = hair(60, 16, 24, (g, back, h) => {
  ellipse(g, 30, 27, 22, 13, 'y');
  const spikes: [number, number, number, number][] = [
    [5, 10, 12, 5],
    [12, 2, 17, 6],
    [20, 0, 24, 6],
    [30, 0, 30, 6],
    [40, 0, 36, 6],
    [48, 2, 43, 6],
    [55, 10, 48, 5],
    [3, 22, 11, 6],
    [57, 22, 49, 6],
  ];
  for (const [tx, ty, bx, bw] of spikes) {
    const by = 16 + (ty > 20 ? 6 : 4);
    poly(
      g,
      [
        [bx - bw, by + 3],
        [tx, ty],
        [bx + bw, by + 3],
      ],
      'y',
    );
    line(g, tx, ty, bx - bw + 2, by + 2, 'l');
    line(g, tx, ty + 1, bx + bw - 1, by + 3, 'o');
  }
  if (back) {
    rect(g, h.x, h.y + 4, 40, 22, 'y');
    for (const x of [h.x + 4, h.x + 12, h.x + 20, h.x + 28, h.x + 35])
      poly(
        g,
        [
          [x - 4, h.y + 24],
          [x, h.y + 31],
          [x + 4, h.y + 24],
        ],
        'y',
      );
    strands(g, 'y', 'o', 8, 4, h.y + 6);
  } else {
    faceWindow(g, h, 9, 5);
    // the fringe: pointed strands over the forehead
    for (const [x, len] of [
      [h.x + 9, 13],
      [h.x + 16, 12],
      [h.x + 24, 13],
      [h.x + 31, 11],
    ] as Pt[])
      poly(
        g,
        [
          [x - 4, h.y + 6],
          [x + 1, h.y + len],
          [x + 4, h.y + 6],
        ],
        'y',
      );
    for (const x of [h.x + 2, h.x + 37])
      poly(
        g,
        [
          [x - 3, h.y + 8],
          [x, h.y + 24],
          [x + 3, h.y + 8],
        ],
        'y',
      );
    map(g, (c, x, y) => c === 'y' && at(g, x - 1, y) === '.' && y > h.y + 6 && 'o');
  }
  shine(g, 'y', 'l', 30, 27, 21, 12, 2, 12, 30);
});
const MOHAWK = hair(48, 16, 20, (g, back, h) => {
  // the crest: a row of big tufts from the forehead to the neck, leaning back
  for (const [x, top, lean] of [
    [17, 4, -3],
    [21, 0, -2],
    [25, 0, 1],
    [29, 3, 3],
  ] as [number, number, number][])
    poly(
      g,
      [
        [x - 3, h.y + 6],
        [x + lean, top],
        [x + 4, h.y + 6],
      ],
      'a',
    );
  rect(g, 17, 8, 14, h.y + 6 - 8, 'a');
  ellipse(g, 24, h.y + 4, 7, 4, 'a');
  map(g, (c, x, y) => c === 'a' && (at(g, x - 1, y) === '.' || at(g, x - 2, y) === '.') && 'l');
  map(g, (c, x, y) => c === 'a' && (at(g, x + 1, y) === '.' || at(g, x + 2, y) === '.') && 'd');
  strands(g, 'a', 'd', 4, 3);
  // shaved sides: a few stubble dots
  for (let y = h.y + 1; y < h.y + (back ? 34 : 12); y++)
    for (let x = h.x + 3; x < h.x + 37; x++) {
      if (at(g, x, y) === '.' && (x + y) % 3 === 0 && noise(x, y, 7) < 0.35) put(g, x, y, 's');
    }
  if (back) {
    rect(g, 19, h.y, 10, 32, 'a');
    map(g, (c, x) => c === 'a' && x < 21 && 'l');
    strands(g, 'a', 'd', 3, 3, h.y);
  }
});
const SIDE_PART = hair(46, 4, 30, (g, back, h) => {
  ellipse(g, 23, 17, 22, 15, 'a');
  if (back) {
    rect(g, h.x, h.y + 6, 40, 24, 'a');
    for (const x of [h.x + 1, h.x + 38]) put(g, x, h.y + 29, '.');
    strands(g, 'a', 'd', 6, 6, h.y);
    shine(g, 'a', 'l', 23, 17, 21, 14, 2);
    return;
  }
  faceWindow(g, h, 10, 4);
  // the parting on the left, the hair swept over to the right in a wave
  poly(
    g,
    [
      [h.x + 12, h.y + 1],
      [h.x + 30, h.y + 3],
      [h.x + 40, h.y + 7],
      [h.x + 39, h.y + 15],
      [h.x + 33, h.y + 12],
      [h.x + 25, h.y + 9],
      [h.x + 16, h.y + 8],
    ],
    'a',
  );
  line(g, h.x + 12, h.y - 3, h.x + 11, h.y + 7, 'd');
  for (let i = 0; i < 4; i++)
    line(g, h.x + 14, h.y + i * 2 - 1, h.x + 37, h.y + 6 + i * 2, i % 2 ? 'd' : 'l');
  for (let i = 0; i < 3; i++) line(g, h.x + 10, h.y + i * 3, h.x + 1, h.y + 8 + i * 4, 'd');
  shine(g, 'a', 'l', 23, 17, 21, 14, 2, 26, 44);
});
const LONG = hair(52, 4, 48, (g, back, h) => {
  ellipse(g, 26, 18, 23, 16, 'a');
  // two long curtains of hair, wavy at the ends
  for (let y = h.y + 8; y < g.length; y++) {
    const wv = Math.round(Math.sin(y / 4) * 1.2);
    const spread = Math.floor((y - h.y) / 12);
    hline(g, h.x - 4 - spread + wv, h.x + 6, y, 'a');
    hline(g, h.x + 33, h.x + 43 + spread + wv, y, 'a');
    if (back) hline(g, h.x, h.x + 39, y, 'a');
  }
  if (!back) faceWindow(g, h, 9, 6);
  map(
    g,
    (c, x, y) =>
      c === 'a' && y >= g.length - 3 && (x % 4 === 0 || (y === g.length - 1 && x % 2 === 0)) && '.',
  );
  strands(g, 'a', 'd', 4, 5, h.y + 4);
  if (back) vline(g, 26, 0, h.y + 6, 'd');
  else {
    line(g, 26, 2, 26, h.y + 4, 'd');
    line(g, 25, 3, 18, h.y + 8, 'd');
    line(g, 27, 3, 34, h.y + 8, 'd');
  }
  shine(g, 'a', 'l', 26, 18, 22, 15, 2, 4, 48);
});
const BUN = hair(44, 16, 22, (g, back, h) => {
  disk(g, 22, 8, 8, 'a');
  // the bun is a twisted coil
  for (let t = 0; t < 12; t += 0.1)
    put(g, 22 + Math.cos(t) * t * 0.55, 8 + Math.sin(t) * t * 0.5, 'd');
  ellipse(g, 22, h.y + 12, 21, 13, 'a');
  if (back) rect(g, h.x, h.y + 10, 40, 12, 'a');
  else faceWindow(g, h, 9, 5);
  // combed up into the bun
  for (const [x0, y0] of [
    [h.x + 1, h.y + 16],
    [h.x + 6, h.y + 8],
    [h.x + 34, h.y + 8],
    [h.x + 39, h.y + 16],
    [h.x + 14, h.y + 5],
    [h.x + 26, h.y + 5],
  ] as Pt[])
    line(g, x0, y0, 22 + (x0 < 22 ? -2 : 2), 16, 'd');
  if (back) for (const x of [h.x + 10, h.x + 20, h.x + 30]) line(g, x, h.y + 21, 22, 16, 'd');
  rect(g, 16, 14, 12, 3, 'r');
  hline(g, 16, 27, 16, 'R');
  shine(g, 'a', 'l', 22, 8, 7.5, 7.5, 2, 0, 22);
  shine(g, 'a', 'l', 22, h.y + 12, 20, 12, 2, 0, 18);
});
const HAIR_RING = hair(48, 4, 28, (g, back, h) => {
  // a wreath of grey hair round the bald head
  for (const s of [0, 1]) {
    const cx = s ? h.x + 39 : h.x;
    ellipse(g, cx, h.y + 19, 5, 9, 'a');
    disk(g, cx + (s ? -2 : 2), h.y + 13, 3.5, 'a');
  }
  if (back) for (let y = h.y + 12; y < h.y + 28; y++) hline(g, h.x, h.x + 39, y, 'a');
  else {
    // three brave hairs on top
    for (const [x, d] of [
      [h.x + 16, -1],
      [h.x + 20, 1],
      [h.x + 24, 2],
    ] as Pt[])
      for (let i = 0; i < 6; i++) put(g, x + Math.round(Math.sin(i / 2) * d), h.y + 1 - i, 'd');
  }
  strands(g, 'a', 'd', 3, 2);
  map(g, (c, x, y) => c === 'a' && at(g, x, y - 1) === '.' && 'l');
});
const BOWL = hair(48, 4, 26, (g, back, h) => {
  ellipse(g, 24, 18, 23.5, 18, 'a');
  rect(g, 0, h.y + 24, 48, 10, '.');
  if (back) rect(g, h.x - 1, h.y + 10, 42, 14, 'a');
  else {
    // the straight-cut fringe
    for (let y = h.y + 12; y < g.length; y++) hline(g, h.x + 5, h.x + 34, y, '.');
    for (let x = h.x + 5; x < h.x + 35; x += 4) put(g, x + 2, h.y + 11, '.');
  }
  strands(g, 'a', 'd', 5, 99, h.y - 2);
  shine(g, 'a', 'l', 24, 18, 21, 15, 2);
});
const QUIFF = hair(46, 16, 22, (g, back, h) => {
  ellipse(g, 23, h.y + 11, 21, 12, 'a');
  for (let y = h.y + 8; y < h.y + 22; y++) {
    hline(g, h.x - 1, h.x + 3, y, 'a');
    hline(g, h.x + 36, h.x + 40, y, 'a');
  }
  if (back) {
    rect(g, h.x, h.y + 4, 40, 18, 'a');
    // the duck tail at the neck
    for (const x of [h.x + 10, h.x + 18, h.x + 26])
      poly(
        g,
        [
          [x - 3, h.y + 20],
          [x + 2, h.y + 26],
          [x + 5, h.y + 20],
        ],
        'a',
      );
  } else faceWindow(g, h, 8, 4);
  // the big wave on top, rolling forward
  ellipse(g, 24, 10, 15, 9, 'a');
  ellipse(g, 30, 6, 11, 6, 'a');
  if (!back) {
    disk(g, 37, 13, 5, 'a');
    for (let t = 0; t < 7; t += 0.15)
      put(g, 37 + Math.cos(t) * t * 0.5, 13 + Math.sin(t) * t * 0.45, 'd');
  }
  for (let i = 0; i < 3; i++) line(g, 12 + i * 3, 12 - i, 32 + i, 2 + i * 2, i === 1 ? 'L' : 'l');
  strands(g, 'a', 'd', 6, 4, h.y + 6);
});
const CURLS = hair(52, 8, 34, (g, back, h) => {
  const spots: Pt[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = Math.PI + (i / 10) * Math.PI;
    spots.push([26 + Math.cos(t) * 21, h.y + 12 + Math.sin(t) * 16]);
  }
  for (let y = h.y + 16; y < h.y + 34; y += 6)
    spots.push([h.x - 1, y], [h.x + 41, y], [h.x + 3, y + 3], [h.x + 37, y + 3]);
  spots.push([20, h.y + 2], [32, h.y + 2], [26, h.y + 6], [14, h.y + 8], [38, h.y + 8]);
  if (back)
    for (let y = h.y + 8; y < h.y + 34; y += 6)
      for (let x = h.x + 4; x < h.x + 40; x += 7) spots.push([x + (y % 12 ? 3 : 0), y]);
  // every curl: a ball with a spiral and a highlight
  for (const [x, y] of spots) disk(g, x, y, 4.6, 'a');
  if (!back) faceWindow(g, h, 10, 5);
  for (const [x, y] of spots) {
    for (let t = 0; t < 7; t += 0.25) {
      const px = x + Math.cos(t) * t * 0.5;
      const py = y + Math.sin(t) * t * 0.5;
      if (at(g, Math.round(px), Math.round(py)) === 'a') put(g, px, py, 'd');
    }
    if (at(g, Math.round(x - 2), Math.round(y - 3)) === 'a') {
      put(g, x - 2, y - 3, 'l');
      put(g, x - 1, y - 3, 'l');
    }
  }
});
const PIGTAILS = hair(60, 4, 46, (g, back, h) => {
  ellipse(g, 30, h.y + 13, 21.5, 15, 'a');
  if (back) rect(g, h.x, h.y + 8, 40, 18, 'a');
  else faceWindow(g, h, 9, 4);
  if (back) vline(g, 30, 0, h.y + 25, 'd');
  else {
    line(g, 30, 0, 30, h.y + 3, 'd');
    for (let i = 0; i < 4; i++) {
      line(g, 29, 1 + i, 14 + i * 2, h.y + 9, 'd');
      line(g, 31, 1 + i, 46 - i * 2, h.y + 9, 'd');
    }
  }
  // a braid on each side, tied with a ribbon
  for (const s of [0, 1]) {
    const x = s ? h.x + 42 : h.x - 2;
    for (let y = h.y + 20, k = 0; y < g.length - 3; y += 4, k++) {
      ellipse(g, x + (k % 2 ? 1 : -1), y, 3.6, 2.8, 'a');
      hline(g, x - 2 + (k % 2 ? 1 : -1), x + 2 + (k % 2 ? 1 : -1), y + 2, 'd');
    }
    poly(
      g,
      [
        [x - 3, g.length - 5],
        [x, g.length - 1],
        [x + 3, g.length - 5],
      ],
      'a',
    );
    const ry = h.y + 17;
    poly(
      g,
      [
        [x, ry],
        [x - 6, ry - 3],
        [x - 6, ry + 3],
      ],
      'r',
    );
    poly(
      g,
      [
        [x, ry],
        [x + 6, ry - 3],
        [x + 6, ry + 3],
      ],
      'r',
    );
    rect(g, x - 1, ry - 1, 3, 3, 'R');
  }
  shine(g, 'a', 'l', 30, h.y + 13, 20.5, 14, 2);
});
const LIBERTY = hair(60, 16, 18, (g, back, h) => {
  ellipse(g, 30, h.y + 9, 21, 10, 'a');
  // spikes radiating from the head
  const n = 7;
  for (let i = 0; i < n; i++) {
    const t = Math.PI * (1.08 + (0.84 * i) / (n - 1));
    const cx = 30;
    const cy = h.y + 14;
    const tip: Pt = [cx + Math.cos(t) * 30, Math.max(0, cy + Math.sin(t) * 30)];
    const nx = -Math.sin(t) * 4.2;
    const ny = Math.cos(t) * 4.2;
    const bx = cx + Math.cos(t) * 12;
    const by = cy + Math.sin(t) * 12;
    poly(g, [[bx + nx, by + ny], tip, [bx - nx, by - ny]], 'a');
    line(g, bx + nx * 0.6, by + ny * 0.6, tip[0], tip[1], 'd');
    disk(g, tip[0], tip[1] + 1, 1.8, 'l', 'a');
  }
  if (back) rect(g, h.x + 1, h.y + 4, 38, 14, 'a');
  else faceWindow(g, h, 8, 6);
});
const DREADS = hair(52, 6, 46, (g, back, h) => {
  ellipse(g, 26, h.y + 12, 22, 14, 'a');
  if (!back) faceWindow(g, h, 9, 6);
  // locs: hanging cords with ridges and a few golden beads
  const locs = back
    ? Array.from({ length: 12 }, (_, i) => h.x - 4 + i * 4)
    : [h.x - 5, h.x - 1, h.x + 3, h.x + 33, h.x + 37, h.x + 41];
  locs.forEach((x, i) => {
    const end = g.length - 1 - ((i * 7) % 6);
    for (let y = h.y + 8; y <= end; y++) {
      const wx = x + Math.round(Math.sin((y + i * 3) / 6));
      hline(g, wx, wx + 3, y, (y + i) % 4 === 0 ? 'd' : 'a');
      put(g, wx, y, 'd');
    }
    const by = h.y + 22 + ((i * 11) % 14);
    rect(g, x, by, 4, 3, 'y');
    hline(g, x, x + 3, by, 'Y');
  });
  if (back) rect(g, h.x + 1, h.y + 6, 38, 4, 'a');
  shine(g, 'a', 'l', 26, h.y + 12, 21, 13, 2);
});
const MULLET = hair(48, 4, 50, (g, back, h) => {
  ellipse(g, 24, h.y + 12, 22, 13.5, 'a');
  if (back) {
    rect(g, h.x - 1, h.y + 8, 42, 34, 'a');
    for (let y = h.y + 40; y < g.length; y++)
      hline(g, h.x + 1 + (y - h.y - 40), h.x + 38 - (y - h.y - 40), y, 'a');
  } else {
    faceWindow(g, h, 9, 4);
    // short spiky fringe
    for (const x of [h.x + 8, h.x + 14, h.x + 20, h.x + 26, h.x + 32])
      poly(
        g,
        [
          [x - 3, h.y + 8],
          [x, h.y + 12],
          [x + 3, h.y + 8],
        ],
        'a',
      );
    // business in the front, party in the back: long hair behind the ears
    for (let y = h.y + 16; y < g.length; y++) {
      const wv = Math.round(Math.sin(y / 3));
      hline(g, h.x - 4 + wv, h.x + 1, y, 'a');
      hline(g, h.x + 38, h.x + 43 + wv, y, 'a');
    }
  }
  map(g, (c, x, y) => c === 'a' && y === g.length - 1 && x % 3 === 0 && '.');
  strands(g, 'a', 'd', 5, 4, h.y + 14);
  shine(g, 'a', 'l', 24, h.y + 12, 21, 12.5, 2);
});

/** Hair colors: a = base, l = light, d = dark (+ extras). */
const HAIR = (base: string, light: string, dark: string, more: Record<string, string> = {}) => ({
  a: base,
  l: light,
  d: dark,
  ...more,
});
const hairItem = (
  id: string,
  name: string,
  art: ReturnType<typeof hair>,
  colors: Record<string, string>,
) => ({
  id,
  slot: 'hair' as const,
  name,
  sink: art.sink,
  art: P(art.rows, colors),
  back: P(art.back, colors),
});

const PROP_COLORS = {
  k: '#c3c3c3',
  r: '#ff4057',
  y: '#ffd23f',
  b: '#4a8cff',
  d: '#2a1f40',
  g: '#6fdc4a',
  G: '#b8ff9a',
};

/** Built-in items; price and unlock are filled in below. */
const ITEMS: (Omit<Item, 'price' | 'unlock'> & Partial<Pick<Item, 'price' | 'unlock'>>)[] = [
  // ------------------------------------------------------------------ hats
  {
    id: 'hat-party',
    slot: 'hat',
    name: 'Partyhut',
    sink: 6,
    art: P(partyHat(false), {
      p: '#ff4f9a',
      q: '#c8306e',
      y: '#ffd23f',
      o: '#d8a020',
      w: '#ffffff',
      W: '#ffe0f0',
      c: '#3ee0d0',
      C: '#a8fff4',
    }),
    back: P(partyHat(true), {
      p: '#ff4f9a',
      q: '#c8306e',
      y: '#ffd23f',
      o: '#d8a020',
      w: '#ffffff',
      W: '#ffe0f0',
      c: '#3ee0d0',
      C: '#a8fff4',
    }),
  },
  {
    id: 'hat-top',
    slot: 'hat',
    name: 'Zylinder',
    sink: 5,
    art: P(topHat(false), { k: '#22202e', K: '#121018', g: '#4a4760', r: '#ff4057', R: '#b02236' }),
    back: P(topHat(true), { k: '#22202e', K: '#121018', g: '#4a4760', r: '#ff4057', R: '#b02236' }),
  },
  {
    id: 'hat-cowboy',
    slot: 'hat',
    name: 'Cowboyhut',
    sink: 6,
    art: P(cowboyHat(false), {
      b: '#a86b32',
      l: '#c88a4a',
      d: '#5e3a17',
      D: '#7a4a20',
      y: '#ffd23f',
    }),
    back: P(cowboyHat(true), {
      b: '#a86b32',
      l: '#c88a4a',
      d: '#5e3a17',
      D: '#7a4a20',
      y: '#ffd23f',
    }),
  },
  {
    id: 'hat-viking',
    slot: 'hat',
    name: 'Wikingerhelm',
    sink: 8,
    art: P(vikingHelm(), {
      s: '#a8a8b8',
      S: '#e0e0ec',
      k: '#70708a',
      g: '#d8a03a',
      G: '#fff0a0',
      w: '#f4ecd8',
      W: '#c8b898',
    }),
    back: P(vikingHelm(), {
      s: '#a8a8b8',
      S: '#e0e0ec',
      k: '#70708a',
      g: '#d8a03a',
      G: '#fff0a0',
      w: '#f4ecd8',
      W: '#c8b898',
    }),
  },
  {
    id: 'hat-wizard',
    slot: 'hat',
    name: 'Zauberhut',
    sink: 6,
    art: P(wizardHat(false), {
      u: '#4a3aa8',
      U: '#6a5ad0',
      v: '#2e2270',
      y: '#ffd23f',
      Y: '#fff2a0',
    }),
    back: P(mirrorRows(wizardHat(true)), {
      u: '#4a3aa8',
      U: '#6a5ad0',
      v: '#2e2270',
      y: '#ffd23f',
      Y: '#fff2a0',
    }),
  },
  // the reward for the first game
  {
    id: 'hat-propeller',
    slot: 'hat',
    name: 'Propellermütze',
    sink: 6,
    unlock: { achievement: 'core:first_game' },
    frameMs: 90,
    art: P(propellerCap(false), PROP_COLORS, {
      frames: [1, 2, 3].map((f) => propellerCap(false, f)),
    }),
    back: P(propellerCap(true), PROP_COLORS, {
      frames: [1, 2, 3].map((f) => propellerCap(true, f)),
    }),
  },
  {
    id: 'hat-chef',
    slot: 'hat',
    name: 'Kochmütze',
    sink: 6,
    art: P(chefHat(false), { w: '#ffffff', s: '#c8c8d8', S: '#e0e0ec' }),
    back: P(chefHat(true), { w: '#ffffff', s: '#c8c8d8', S: '#e0e0ec' }),
  },
  // pot helm of the knight – covers the whole face
  {
    id: 'hat-knight',
    slot: 'hat',
    name: 'Topfhelm',
    sink: 42,
    art: P(knightHelm(false), { s: '#a8a8b8', L: '#e4e4ee', m: '#7a7a8c', k: '#151320' }),
    back: P(knightHelm(true), { s: '#a8a8b8', L: '#e4e4ee', m: '#7a7a8c' }),
  },
  {
    id: 'hat-fastfood',
    slot: 'hat',
    name: 'Burgerbuden-Kappe',
    sink: 8,
    art: P(fastFoodCap(false), {
      r: '#d8232a',
      R: '#a01418',
      l: '#ff5a50',
      y: '#ffc72c',
      o: '#e89a10',
      v: '#a01418',
    }),
    back: P(fastFoodCap(true), { r: '#d8232a', R: '#a01418', l: '#ff5a50', y: '#ffc72c' }),
  },
  {
    id: 'hat-santa',
    slot: 'hat',
    name: 'Weihnachtsmütze',
    sink: 6,
    art: P(santaHat(false), {
      r: '#e8323c',
      R: '#a81c28',
      l: '#ff7078',
      w: '#ffffff',
      W: '#d8d8e8',
    }),
    back: P(mirrorRows(santaHat(true)), {
      r: '#e8323c',
      R: '#a81c28',
      l: '#ff7078',
      w: '#ffffff',
      W: '#d8d8e8',
    }),
  },
  // --------------------------------------------------------------- glasses
  {
    id: 'glasses-sun',
    slot: 'glasses',
    name: 'Sonnenbrille',
    y: 14,
    art: P(sunglasses(), { k: '#151320', f: '#3a3850', m: '#2c2a40', g: '#8a8ab8' }),
    back: null,
  },
  {
    id: 'glasses-nerd',
    slot: 'glasses',
    name: 'Hornbrille',
    y: 13,
    art: P(hornRims(), { k: '#3a2410', K: '#7a5030', w: '#ffffff' }),
    back: null,
  },
  {
    id: 'glasses-heart',
    slot: 'glasses',
    name: 'Herzbrille',
    y: 12,
    art: P(heartGlasses(), { k: '#7a1d48', p: '#ff4f9a', q: '#d02a70', w: '#ffd0e8' }),
    back: null,
  },
  {
    id: 'glasses-monocle',
    slot: 'glasses',
    name: 'Monokel',
    y: 12,
    art: P(monocle(), { y: '#ffd23f', o: '#c8861a', w: '#ffffff' }),
    back: null,
  },
  {
    id: 'glasses-3d',
    slot: 'glasses',
    name: '3D-Brille',
    y: 14,
    art: P(glasses3d(), {
      w: '#f4f0ff',
      W: '#c8c0dc',
      r: '#ff4057',
      R: '#ff8a98',
      b: '#3ee0d0',
      B: '#a0fff4',
    }),
    back: null,
  },
  // night-vision goggles: two dark housings on a head strap, glowing green lenses
  {
    id: 'glasses-nightvision',
    slot: 'glasses',
    name: 'Nachtsichtbrille',
    y: 13,
    art: P(nightVision(), {
      s: '#26262c',
      m: '#3c4148',
      M: '#5c636c',
      k: '#1a1c20',
      g: '#2f8f3a',
      G: '#7dff6a',
      W: '#e6ffe0',
    }),
    back: P(
      toRows(
        (() => {
          const g = grid(36, 10);
          rect(g, 0, 3, 36, 4, 's');
          rect(g, 15, 2, 6, 6, 'm');
          return g;
        })(),
      ),
      { s: '#26262c', m: '#3c4148' },
    ),
  },
  // ------------------------------------------------------------- hairstyles
  hairItem('hair-afro', 'Afro', AFRO, HAIR('#3b2416', '#6a4630', '#24140b')),
  hairItem('hair-spikes', 'Goldene Stachelfrisur', SPIKES, {
    y: '#ffe14a',
    l: '#fff6b0',
    o: '#e0a010',
  }),
  hairItem(
    'hair-mohawk',
    'Irokese',
    MOHAWK,
    HAIR('#c02a8a', '#ff6ac8', '#7a1458', { s: '#2a1f3050' }),
  ),
  hairItem('hair-sidepart', 'Seitenscheitel', SIDE_PART, HAIR('#4a2f1c', '#7a5232', '#2b1a0e')),
  hairItem('hair-long', 'Lange Mähne', LONG, HAIR('#f2cf63', '#fff0a8', '#c99a30')),
  hairItem(
    'hair-bun',
    'Dutt',
    BUN,
    HAIR('#4a2a1a', '#7a4a30', '#2c180e', { r: '#ff4f9a', R: '#c02a6a' }),
  ),
  hairItem('hair-ring', 'Haarkranz', HAIR_RING, HAIR('#a8a4b4', '#dcd8e4', '#78748a')),
  hairItem('hair-bowl', 'Pilzkopf', BOWL, HAIR('#3a2a20', '#6e5240', '#22160f')),
  hairItem(
    'hair-quiff',
    'Rock-’n’-Roll-Tolle',
    QUIFF,
    HAIR('#1c1826', '#4a4870', '#08060c', { L: '#9a98c8' }),
  ),
  hairItem('hair-curls', 'Feuerrote Locken', CURLS, HAIR('#e0482c', '#ffa060', '#9a2a14')),
  hairItem(
    'hair-pigtails',
    'Zöpfe',
    PIGTAILS,
    HAIR('#c8602a', '#e88a4a', '#8a3a14', { r: '#3ea0ff', R: '#1a6ad0' }),
  ),
  hairItem('hair-liberty', 'Punk-Stacheln', LIBERTY, HAIR('#3ed05a', '#c6ff7a', '#1e8a34')),
  hairItem(
    'hair-dreads',
    'Rastas',
    DREADS,
    HAIR('#5a3a20', '#7a5636', '#2c1a0c', { y: '#ffd23f', Y: '#fff2a0' }),
  ),
  hairItem('hair-mullet', 'Vokuhila', MULLET, HAIR('#8a5a30', '#b8844e', '#4a2c12')),
  // ------------------------------------------------------------------ more hats
  // floats above the head (negative sink)
  {
    id: 'hat-halo',
    slot: 'hat',
    name: 'Heiligenschein',
    sink: -4,
    art: P(halo(), { y: '#ffe866', w: '#fffbd8', o: '#e8c030' }, { flat: true }),
    back: P(halo(), { y: '#ffe866', w: '#fffbd8', o: '#e8c030' }, { flat: true }),
  },
  {
    id: 'hat-devil',
    slot: 'hat',
    name: 'Teufelshörner',
    sink: 4,
    art: P(devilHorns(), { r: '#e8323c', d: '#9a1520', l: '#ff7a80' }),
    back: P(devilHorns(), { r: '#e8323c', d: '#9a1520', l: '#ff7a80' }),
  },
  {
    id: 'hat-unicorn',
    slot: 'hat',
    name: 'Einhorn-Horn',
    sink: 4,
    art: P(unicornHorn(false), {
      y: '#ffd23f',
      Y: '#d8a820',
      w: '#fff6d8',
      W: '#e0d0b0',
      p: '#ff7ac8',
      P: '#d04a98',
    }),
    back: P(unicornHorn(true), {
      y: '#ffd23f',
      Y: '#d8a820',
      w: '#fff6d8',
      W: '#e0d0b0',
      p: '#ff7ac8',
      P: '#d04a98',
    }),
  },
  // ----------------------------------------------------------------- capes
  {
    id: 'cape-hero',
    slot: 'cape',
    name: 'Heldenumhang',
    y: -2,
    ...capeArt(
      52,
      46,
      { m: '#d01c3a', f: '#8a0e22', L: '#f04a60', y: '#ffd23f', Y: '#c89a10' },
      null,
      (g) => {
        poly(
          g,
          [
            [28, 6],
            [19, 22],
            [26, 22],
            [22, 36],
            [34, 17],
            [27, 17],
            [31, 6],
          ],
          'y',
        );
        rim(g, 'y', 'yY', 1, 0, 'Y');
      },
    ),
  },
  {
    id: 'cape-royal',
    slot: 'cape',
    name: 'Königsmantel',
    y: -2,
    ...capeArt(
      52,
      48,
      { m: '#7b2fbf', f: '#4a1a80', L: '#a050e8', w: '#f4f0ff', k: '#151320' },
      'w',
      (g) => {
        rect(g, 13, 0, 26, 5, 'w');
        for (let x = 15; x < 38; x += 5) put(g, x, 2, 'k');
        for (let x = 3; x < 50; x += 6) put(g, x, 46, 'k');
      },
    ),
  },
  {
    id: 'cape-vampire',
    slot: 'cape',
    name: 'Vampirumhang',
    y: -4,
    ...capeArt(52, 48, { m: '#1c1826', f: '#0a0810', L: '#3a3450', r: '#b3122a' }, null, (g) => {
      rect(g, 13, 0, 26, 3, 'r');
      hline(g, 14, 37, 3, 'r');
    }),
  },
  {
    id: 'cape-team',
    slot: 'cape',
    name: 'Fanschal-Umhang',
    y: -2,
    ...capeArt(48, 44, { m: 'C', f: 'D', L: 'E', w: '#ffffff', W: '#d8d8e8' }, 'w', (g) => {
      for (const y of [10, 11]) hline(g, 8, 39, y, 'w');
      rect(g, 22, 15, 4, 18, 'w');
      line(g, 22, 15, 18, 19, 'w', 2);
      rect(g, 19, 32, 10, 3, 'w');
    }),
  },
  // ---------------------------------------------------------------- outfits
  {
    id: 'outfit-sixpack',
    slot: 'outfit',
    name: 'Fake-Sixpack',
    arms: '#f2c79b',
    art: { torso: sixPack, colors: { s: '#f2c79b', l: '#ffe2c0', d: '#c08a5a' } },
    back: { torso: sixPackBack, colors: { s: '#f2c79b', l: '#ffe2c0', d: '#c08a5a' } },
  },
  {
    id: 'outfit-knight',
    slot: 'outfit',
    name: 'Ordensritter-Rüstung',
    arms: '#a8a8b8',
    legs: '#7a7a8a',
    art: {
      torso: knight(false),
      colors: {
        w: '#f4f0ff',
        W: '#c8c0dc',
        m: '#a8a8b8',
        M: '#787888',
        k: '#151320',
        K: '#3a3650',
        b: '#5e3a17',
        B: '#8a5a2a',
        y: '#ffd23f',
      },
    },
    back: {
      torso: knight(true),
      colors: {
        w: '#f4f0ff',
        W: '#c8c0dc',
        m: '#a8a8b8',
        M: '#787888',
        k: '#151320',
        b: '#5e3a17',
        B: '#8a5a2a',
      },
    },
  },
  {
    id: 'outfit-fastfood',
    slot: 'outfit',
    name: 'Burgerbuden-Uniform',
    arms: '#d8232a',
    legs: '#2a2a3a',
    art: {
      torso: fastFood(false),
      colors: {
        r: '#d8232a',
        R: '#a01418',
        y: '#ffc72c',
        o: '#e89a10',
        w: '#ffffff',
        k: '#22202e',
      },
    },
    back: {
      torso: fastFood(true),
      colors: { r: '#d8232a', R: '#a01418', y: '#ffc72c', o: '#e89a10' },
    },
  },
  {
    id: 'outfit-pastor',
    slot: 'outfit',
    name: 'Pfarrer-Gewand',
    arms: '#151320',
    legs: '#151320',
    art: {
      torso: pastor(false),
      colors: { k: '#1c1a2a', w: '#ffffff', y: '#ffd23f', g: '#3a3650', G: '#5a5670' },
    },
    back: {
      torso: pastor(true),
      colors: { k: '#1c1a2a', w: '#ffffff', g: '#3a3650', G: '#5a5670' },
    },
  },
  {
    id: 'outfit-straitjacket',
    slot: 'outfit',
    name: 'Zwangsjacke',
    noArms: true,
    wrap: 6,
    legs: '#5a5a66',
    art: {
      torso: straitjacket(false),
      colors: { c: '#e8e2cf', a: '#d4cbb0', A: '#a89e80', b: '#6b4a2b', y: '#c0c0c8' },
    },
    back: {
      torso: straitjacket(true),
      colors: { c: '#e8e2cf', a: '#d4cbb0', A: '#a89e80', b: '#6b4a2b', y: '#c0c0c8' },
    },
  },
  // ----------------------------------------------------------------- boots
  {
    id: 'boots-sneaker',
    slot: 'boots',
    name: 'Sneaker',
    dx: -4,
    art: P(SNEAKER, { r: '#ff4057', w: '#ffffff', W: '#f0ecf8', k: '#8a8698' }),
    back: P(SNEAKER_BACK, { r: '#ff4057', w: '#ffffff', W: '#f0ecf8', k: '#8a8698' }),
  },
  {
    id: 'boots-cowboy',
    slot: 'boots',
    name: 'Cowboystiefel',
    dx: -4,
    art: P(COWBOY_BOOT, { b: '#a86b32', d: '#6a4018', k: '#3a2410', y: '#ffd23f' }),
    back: P(COWBOY_BACK, { b: '#a86b32', d: '#6a4018', k: '#3a2410', y: '#ffd23f' }),
  },
  {
    id: 'boots-rain',
    slot: 'boots',
    name: 'Gummistiefel',
    dx: -2,
    art: P(RAIN_BOOT, { y: '#ffd23f', l: '#fff2a0', k: '#3a3a3a' }),
    back: P(RAIN_BACK, { y: '#ffd23f', l: '#fff2a0', k: '#3a3a3a' }),
  },
  {
    id: 'boots-clown',
    slot: 'boots',
    name: 'Clownsschuhe',
    dx: -9,
    art: P(CLOWN_SHOE, { r: '#e8323c', w: '#ffb0b8', k: '#22202e' }),
    back: P(CLOWN_BACK, { r: '#e8323c', k: '#22202e' }),
  },
  {
    id: 'boots-gold',
    slot: 'boots',
    name: 'Goldene Treter',
    dx: -4,
    art: P(GOLD_SHOE, { y: '#ffd23f', w: '#fff6b0', d: '#c8861a', D: '#8a5a10' }),
    back: P(GOLD_BACK, { y: '#ffd23f', w: '#fff6b0', d: '#c8861a', D: '#8a5a10' }),
  },
  // the big collection of silly stuff (shared/items-fun.ts)
  ...FUN_ITEMS,
  // legendary and epic showpieces (shared/items-premium.ts)
  ...PREMIUM_ITEMS,
];

/** What a buyable item costs. One win ≈ one item (see server/gold.ts). */
export const ITEM_PRICE = 30;
/** Rarity tiers, from common (none) up. */
export const TIERS = ['rare', 'epic', 'legendary'] as const;
export type Tier = (typeof TIERS)[number];
/** What an item of a tier costs. */
export const TIER_PRICE: Record<Tier, number> = { rare: 100, epic: 250, legendary: 500 };
/** Animated items are rare (at least). */
export const RARE_PRICE = TIER_PRICE.rare;

/** Animated items (more than one frame) are rare. */
export const isAnimated = (it: Pick<Item, 'art' | 'frameMs'>) =>
  !!it.frameMs && !!it.art?.frames?.length;

/** Every item: bought with gold (price), or – with `unlock` – a reward for an achievement (never for sale). */
export const BUILTIN_ITEMS: Item[] = ITEMS.map((it) => {
  const tier = it.tier ?? (isAnimated(it) ? 'rare' : undefined);
  return {
    ...it,
    tier,
    price: it.unlock ? 0 : (it.price ?? (tier ? TIER_PRICE[tier] : ITEM_PRICE)),
    unlock: it.unlock ?? null,
  };
});
export const BUILTIN_BY_ID = new Map(BUILTIN_ITEMS.map((it) => [it.id, it]));

/** Custom item ids look like "c-<slot>-<name>" and are served as /media/items/<id>.png */
export const customItemId = (slot: Slot, name: string) => `c-${slot}-${name}`;
export const isCustomItem = (id: unknown): id is string =>
  typeof id === 'string' && /^c-(hat|hair|glasses|outfit|pants|arms|cape|boots)-[\w-]+$/.test(id);
export const slotOfCustom = (id: string) => id.split('-')[1] as Slot;
