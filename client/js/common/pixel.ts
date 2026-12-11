import { h } from './dom.js';
import {
  SLOTS,
  SLOT_DEFAULTS,
  BUILTIN_BY_ID,
  isCustomItem,
  isAnimated,
  slotOfCustom,
  FACE_EMOTIONS,
  type ArmSpec,
  type Build,
  type FaceEmotion,
  type Facing,
  type Item,
  type ItemAnchors,
  type Pose,
  type Skin,
  type Slot,
} from '/shared/items.js';
import { EMOTE_SCALE, type Emote, type Title } from '/shared/protocol.js';
import { splitIcons, uiIconFor, type UiIcon } from '/shared/ui-icons.js';

/** What it takes to draw a player: any part of a public profile (missing parts get defaults). */
export interface Look {
  id?: string;
  name?: string;
  color?: string;
  avatar?: string | null;
  faces?: Partial<Record<FaceEmotion, string>>;
  equip?: Partial<Record<Slot, string>>;
  title?: Title | null;
  build?: Build;
  /** glasses moved up (−) or down (+), art pixels */
  glassesY?: number;
  /** head skin instead of the pixel face (bots: robot) */
  skin?: Skin;
}

/** An avatar or face element that repaints itself (see refreshPlayer and reactAvatars). */
export type LiveEl = HTMLElement & {
  ppSetPlayer?: (p: Look) => void;
  ppPose?: (p: Pose | null) => void;
  /** changes the resting pose (shown again once an emote reaction is over) */
  ppBase?: (p: Pose) => void;
};

export type { Pose };

type Img = HTMLImageElement | HTMLCanvasElement;
/** fills a rectangle (logical pixels) */
type Rect = (x: number, y: number, w: number, h: number, c: string) => void;

// ---------------------------------------------------------------- helpers

const imgCache = new Map<string, Promise<HTMLImageElement | null>>();
export function loadImg(src: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  if (!imgCache.has(src)) {
    imgCache.set(
      src,
      new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
      }),
    );
  }
  return imgCache.get(src)!;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function shade(hex: string, f: number): string {
  const [r, g, b] = hexToRgb(hex);
  const mix = (c: number) => Math.round(f >= 0 ? c + (255 - c) * f : c * (1 + f));
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

const OUTLINE = [20, 12, 28];

/** Adds a 1px dark outline around all opaque pixels. */
export function outline(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const a = (x: number, y: number) =>
    x < 0 || y < 0 || x >= w || y >= h ? 0 : d[(y * w + x) * 4 + 3];
  const marks: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (a(x, y) > 40) continue;
      if (a(x - 1, y) > 40 || a(x + 1, y) > 40 || a(x, y - 1) > 40 || a(x, y + 1) > 40)
        marks.push((y * w + x) * 4);
    }
  }
  for (const i of marks) {
    d[i] = OUTLINE[0];
    d[i + 1] = OUTLINE[1];
    d[i + 2] = OUTLINE[2];
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

// ----------------------------------------------------------------- avatar
// Layout is measured in "logical" pixels (AVATAR_W × AVATAR_H, `scale` = CSS px per logical
// pixel). The art itself is drawn on a twice as fine grid ("16 bit"): one art pixel is half a
// logical pixel. Poses, item anchors and item art (shared/items.ts) all use art pixels.

const W = 28;
const H = 44;
const PAD = 1;
/** Room above the head for hats */
const TOP = 7;
/** Internal resolution: every logical avatar pixel is K×K canvas pixels (= 2×2 art pixels). */
const K = 2;
/** Extra room left/right for wide builds and arms */
const SIDE = 2;
/** x of the body's logical column 0 in the canvas */
const OX = PAD + SIDE;
export const AVATAR_W = W + OX * 2;
export const AVATAR_H = H + PAD * 2 + TOP;
/** y of the head's top edge (logical pixels) in the avatar canvas, for things placed on the head */
export const HEAD_Y = PAD + TOP;
/** the body grid in art pixels */
const FW = W * 2;
const FOX = OX * 2;
const FOY = (PAD + TOP) * 2;

const mirror = (x: number, w: number) => FW - x - w;
const both = (r: Rect, x: number, y: number, w: number, hh: number, c: string) => {
  r(x, y, w, hh, c);
  r(mirror(x, w), y, w, hh, c);
};
type Box = [number, number, number, number];
/** gadget arms: the arm on the right (as seen in pose coordinates) holds the thing in every pose */
const HOLD: Record<'low' | 'high', { segs: Box[]; hand: Box }> = {
  low: {
    segs: [
      [42, 42, 6, 8],
      [37, 48, 11, 6],
    ],
    hand: [32, 48, 6, 6],
  },
  high: {
    segs: [
      [42, 42, 6, 6],
      [44, 30, 6, 14],
    ],
    hand: [44, 23, 6, 7],
  },
};
const bothBox = (x: number, y: number, w: number, hh: number): Box[] => [
  [x, y, w, hh],
  [mirror(x, w), y, w, hh],
];

/**
 * Poses (= emotions) for the body, in art pixels. Head is 40×40, torso 24×28, legs 8 wide, arms 6.
 * Each pose defines head/torso offsets, how arms & legs are drawn, the hands (x, y, w, h) and where
 * the feet are (left edge x, bottom y – for shoes and boots).
 */
interface PoseDef {
  head: [number, number];
  torso: [number, number];
  arms(r: Rect, c: string): void;
  legs(r: Rect, c: string): void;
  hands: Box[];
  /** hands drawn over the head (a hand on the chin) */
  handsOver?: Box[];
  feet: [number, number][];
}

const POSES: Record<Pose, PoseDef> = {
  idle: {
    head: [8, 0],
    torso: [16, 40],
    arms: (r, c) => both(r, 8, 42, 6, 20, c),
    hands: bothBox(8, 60, 6, 6),
    legs: (r, c) => both(r, 18, 68, 8, 20, c),
    feet: [
      [18, 88],
      [30, 88],
    ],
  },
  happy: {
    head: [8, 0],
    torso: [16, 40],
    arms: (r, c) => {
      both(r, 9, 40, 6, 6, c);
      both(r, 5, 31, 6, 11, c);
      both(r, 1, 21, 6, 12, c);
    },
    hands: bothBox(1, 15, 6, 7),
    legs: (r, c) => {
      both(r, 17, 68, 8, 13, c);
      both(r, 13, 79, 9, 7, c);
    },
    feet: [
      [13, 86],
      [34, 86],
    ],
  },
  proud: {
    head: [8, 0],
    torso: [16, 40],
    // fists on the hips
    arms: (r, c) => {
      both(r, 8, 42, 6, 6, c);
      both(r, 4, 46, 6, 10, c);
      both(r, 6, 55, 6, 4, c);
    },
    hands: bothBox(11, 54, 6, 6),
    legs: (r, c) => both(r, 16, 68, 8, 20, c),
    feet: [
      [16, 88],
      [32, 88],
    ],
  },
  laughing: {
    head: [8, 2],
    torso: [16, 42],
    // holding the belly
    arms: (r, c) => {
      both(r, 8, 44, 6, 12, c);
      both(r, 11, 53, 7, 6, c);
    },
    hands: bothBox(17, 52, 6, 6),
    legs: (r, c) => both(r, 18, 70, 8, 18, c),
    feet: [
      [18, 88],
      [30, 88],
    ],
  },
  thinking: {
    head: [8, 0],
    torso: [16, 40],
    // one hand on the chin, the other one hangs down
    arms: (r, c) => {
      r(8, 42, 6, 12, c);
      r(11, 40, 6, 6, c);
      r(mirror(8, 6), 42, 6, 20, c);
    },
    hands: [[mirror(8, 6), 60, 6, 6]],
    handsOver: [[14, 35, 7, 6]],
    legs: (r, c) => both(r, 18, 68, 8, 20, c),
    feet: [
      [18, 88],
      [30, 88],
    ],
  },
  surprised: {
    head: [8, 0],
    torso: [16, 40],
    arms: (r, c) => {
      both(r, 7, 40, 8, 6, c);
      both(r, 3, 28, 6, 14, c);
    },
    hands: bothBox(3, 22, 6, 7),
    legs: (r, c) => both(r, 20, 68, 8, 20, c),
    feet: [
      [20, 88],
      [28, 88],
    ],
  },
  angry: {
    head: [8, 2],
    torso: [16, 42],
    // fists out, wide stance
    arms: (r, c) => {
      both(r, 7, 44, 7, 10, c);
      both(r, 3, 52, 7, 6, c);
    },
    hands: bothBox(2, 56, 8, 7),
    legs: (r, c) => {
      both(r, 16, 70, 8, 10, c);
      both(r, 12, 78, 8, 10, c);
    },
    feet: [
      [12, 88],
      [36, 88],
    ],
  },
  disappointed: {
    head: [10, 4],
    torso: [16, 42],
    arms: (r, c) => both(r, 8, 46, 6, 20, c),
    hands: bothBox(8, 64, 6, 5),
    legs: (r, c) => both(r, 18, 70, 8, 18, c),
    feet: [
      [18, 88],
      [30, 88],
    ],
  },
  sad: {
    head: [8, 8],
    torso: [16, 46],
    arms: (r, c) => both(r, 8, 50, 6, 18, c),
    hands: bothBox(8, 66, 6, 5),
    legs: (r, c) => both(r, 18, 72, 8, 16, c),
    feet: [
      [18, 88],
      [30, 88],
    ],
  },
};
export const POSE_NAMES = Object.keys(POSES) as Pose[];
/** Emotions a player can upload an own selfie for (idle = the normal profile picture). */
export { FACE_EMOTIONS };
const FACE_OF_POSE: Partial<Record<Pose, FaceEmotion>> = { disappointed: 'sad' };

/**
 * Light from the top left: pixels at the top edge of a shape get lighter, at the bottom edge
 * darker (two bands of `s` canvas pixels = one art pixel each). Only edges next to transparency.
 */
export function bevel(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  s = 1,
  hi = 0.3,
  lo = 0.28,
) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const src = new Uint8ClampedArray(d);
  const a = (x: number, y: number) =>
    x < 0 || y < 0 || x >= w || y >= h ? 0 : src[(y * w + x) * 4 + 3];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (src[i + 3] < 128) continue;
      let f = 0;
      if (a(x, y - s) < 128) f += hi;
      else if (a(x, y - 2 * s) < 128) f += hi / 2.5;
      if (a(x, y + s) < 128) f -= lo;
      else if (a(x, y + 2 * s) < 128) f -= lo / 2.5;
      if (a(x - s, y) < 128) f += hi / 2.5;
      if (a(x + s, y) < 128) f -= lo / 2;
      if (!f) continue;
      for (let c = 0; c < 3; c++)
        d[i + c] = f > 0 ? src[i + c] + (255 - src[i + c]) * f : src[i + c] * (1 + f);
    }
  }
  ctx.putImageData(img, 0, 0);
}

// 8x11 question mark for the mystery head (logical pixels)
const QMARK = [
  '..XXXX..',
  '.XXXXXX.',
  'XX....XX',
  'XX....XX',
  '.....XX.',
  '....XX..',
  '...XX...',
  '...XX...',
  '........',
  '...XX...',
  '...XX...',
];

/**
 * Pixel faces per emotion, drawn on the head's 40×40 art grid.
 * f(x, y, w, h, color) fills art pixels.
 */
type FaceArt = (f: Rect, ink: string, cheek: string, mouth: string, white: string) => void;
/** an eye with a glint */
const eye = (f: Rect, x: number, y: number, w: number, hh: number, ink: string, white: string) => {
  f(x, y, w, hh, ink);
  f(x + 1, y + 1, 2, 2, white);
};
const FACES: Record<Pose, FaceArt> = {
  idle(f, ink, cheek, mouth, white) {
    eye(f, 12, 15, 5, 7, ink, white);
    eye(f, 23, 15, 5, 7, ink, white);
    f(17, 27, 6, 2, ink);
    f(16, 26, 1, 1, ink);
    f(23, 26, 1, 1, ink);
    f(6, 24, 5, 2, cheek);
    f(29, 24, 5, 2, cheek);
  },
  happy(f, ink, cheek) {
    // ^ ^ eyes and a smile
    for (const x of [11, 23]) {
      f(x, 19, 2, 2, ink);
      f(x + 1, 17, 2, 2, ink);
      f(x + 3, 16, 1, 1, ink);
      f(x + 3, 15, 2, 1, ink);
      f(x + 4, 16, 2, 2, ink);
      f(x + 5, 18, 2, 2, ink);
    }
    f(14, 26, 2, 2, ink);
    f(15, 28, 10, 2, ink);
    f(24, 26, 2, 2, ink);
    f(16, 30, 8, 1, ink);
    f(6, 23, 5, 3, cheek);
    f(29, 23, 5, 3, cheek);
  },
  laughing(f, ink, cheek, mouth) {
    // > < eyes, wide open mouth
    f(11, 15, 2, 2, ink);
    f(13, 17, 2, 2, ink);
    f(11, 19, 2, 2, ink);
    f(27, 15, 2, 2, ink);
    f(25, 17, 2, 2, ink);
    f(27, 19, 2, 2, ink);
    f(14, 24, 12, 9, ink);
    f(15, 25, 10, 2, '#ffffff');
    f(16, 29, 8, 4, mouth);
    f(6, 22, 5, 3, cheek);
    f(29, 22, 5, 3, cheek);
  },
  proud(f, ink, cheek) {
    // half closed eyes, smirk
    f(11, 18, 6, 3, ink);
    f(23, 18, 6, 3, ink);
    f(10, 16, 8, 1, ink);
    f(22, 16, 8, 1, ink);
    f(18, 28, 8, 2, ink);
    f(26, 26, 2, 2, ink);
    f(6, 24, 5, 2, cheek);
    f(29, 24, 5, 2, cheek);
  },
  thinking(f, ink, cheek, mouth, white) {
    // eyes looking up, one brow raised, small mouth to the side
    f(13, 13, 4, 5, ink);
    f(25, 13, 4, 5, ink);
    f(14, 13, 2, 1, white);
    f(26, 13, 2, 1, white);
    f(22, 9, 7, 2, ink);
    f(11, 11, 6, 2, ink);
    f(21, 28, 6, 2, ink);
  },
  surprised(f, ink, cheek, mouth, white) {
    f(11, 13, 6, 8, ink);
    f(23, 13, 6, 8, ink);
    f(12, 14, 2, 2, white);
    f(24, 14, 2, 2, white);
    f(17, 25, 6, 7, ink);
    f(18, 26, 4, 5, mouth);
  },
  angry(f, ink, cheek, mouth, white) {
    // slanted brows, frown, red cheeks
    f(10, 11, 3, 2, ink);
    f(13, 13, 3, 2, ink);
    f(27, 11, 3, 2, ink);
    f(24, 13, 3, 2, ink);
    f(12, 16, 4, 5, ink);
    f(24, 16, 4, 5, ink);
    f(13, 17, 1, 1, white);
    f(25, 17, 1, 1, white);
    f(16, 28, 8, 2, ink);
    f(14, 30, 2, 2, ink);
    f(24, 30, 2, 2, ink);
    f(5, 23, 5, 3, '#ff4057');
    f(30, 23, 5, 3, '#ff4057');
  },
  disappointed(f, ink) {
    f(12, 18, 4, 3, ink);
    f(24, 18, 4, 3, ink);
    f(11, 16, 6, 1, ink);
    f(23, 16, 6, 1, ink);
    f(16, 28, 8, 2, ink);
  },
  sad(f, ink, cheek, mouth, white) {
    f(10, 13, 3, 2, ink);
    f(13, 11, 3, 2, ink);
    f(27, 13, 3, 2, ink);
    f(24, 11, 3, 2, ink);
    eye(f, 12, 16, 4, 6, ink, white);
    eye(f, 24, 16, 4, 6, ink, white);
    f(16, 28, 8, 2, ink);
    f(14, 30, 2, 2, ink);
    f(24, 30, 2, 2, ink);
  },
};

/** Per row from the top: how many art pixels the head's corners are rounded off. */
const HEAD_ROUND = [6, 4, 3, 2, 1, 1];

/**
 * Draws the 40×40 (art pixels) rounded head onto a new canvas (k = canvas pixels per logical
 * pixel, i.e. k/2 per art pixel).
 * head: 'face' (selfie or pixel face for the emotion) | 'mystery' (question mark) | 'robot'
 * (metal head, the emotion glows on its visor; a selfie still wins).
 * k > 2 pixelates a photo on a 10*k grid (used for the "Wer bin ich?" faces).
 */
export type HeadKind = 'face' | 'mystery' | 'robot';

/** The head a player gets: their skin replaces the pixel face (callers asking for 'mystery' keep it). */
const headOf = (player: Look | null | undefined, head: HeadKind): HeadKind =>
  head === 'face' && player?.skin === 'robot' ? 'robot' : head;

const ROBOT = { metal: '#c3cad6', dark: '#7a8496', frame: '#4a5262', screen: '#141a26' };

/** The robot head (40×40 art pixels): rivets, side bolts and a visor that shows the emotion in the player colour. */
function drawRobotHead(f: Rect, color: string, emotion: Pose, back: boolean) {
  const glow = shade(color, 0.35);
  f(0, 0, 40, 40, ROBOT.metal);
  for (const [x, y] of [
    [4, 3],
    [34, 3],
    [4, 36],
    [34, 36],
  ])
    f(x, y, 2, 2, ROBOT.dark);
  // side bolts with a status light
  f(0, 15, 2, 10, ROBOT.frame);
  f(38, 15, 2, 10, ROBOT.frame);
  f(0, 19, 2, 2, glow);
  f(38, 19, 2, 2, glow);
  if (back) {
    // the service hatch with vents
    f(9, 8, 22, 22, ROBOT.dark);
    f(10, 9, 20, 20, ROBOT.metal);
    for (let i = 0; i < 4; i++) f(13, 12 + i * 4, 14, 2, ROBOT.frame);
    return;
  }
  // the forehead light and the visor
  f(17, 2, 6, 4, ROBOT.frame);
  f(18, 3, 4, 2, glow);
  f(4, 8, 32, 27, ROBOT.frame);
  f(5, 9, 30, 25, ROBOT.screen);
  (FACES[emotion] || FACES.idle)(f, glow, shade(glow, -0.5), shade(glow, -0.3), ROBOT.screen);
}

function drawHead(
  color: string,
  faceImg: Img | null,
  k = K,
  head: HeadKind = 'face',
  emotion: Pose = 'idle',
  facing: Facing = 'front',
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 20 * k;
  c.height = 20 * k;
  const ctx = c.getContext('2d')!;
  const s = k / 2;
  const f: Rect = (x, y, w, hh, col) => {
    ctx.fillStyle = col;
    ctx.fillRect(
      Math.round(x * s),
      Math.round(y * s),
      Math.max(1, Math.round(w * s)),
      Math.max(1, Math.round(hh * s)),
    );
  };
  // a custom face image is shown as-is (its own shape/transparency), without the square head
  const custom = facing === 'front' && !!faceImg && head !== 'mystery';
  const skin = shade(color, 0.55);
  const robot = head === 'robot' && !faceImg;
  if (robot) drawRobotHead(f, color, emotion, facing === 'back');
  else if (facing === 'back') {
    // the back of the head: no face, no selfie – a little shade at the neck and the ears
    f(0, 0, 40, 40, skin);
    f(4, 33, 32, 7, shade(color, 0.42));
    f(0, 16, 2, 9, shade(color, 0.4));
    f(38, 16, 2, 9, shade(color, 0.4));
  } else {
    if (!custom) f(0, 0, 40, 40, skin);
    if (head === 'mystery') {
      f(0, 0, 40, 40, shade(color, -0.2));
      QMARK.forEach((row, y) =>
        [...row].forEach((ch, x) => ch === 'X' && f(12 + x * 2, 8 + y * 2, 2, 2, '#ffd23f')),
      );
    } else if (faceImg && k > 2) {
      // high-res head (mystery figure reveal): pixelate the photo to 10*k px, then scale up 2x
      const t = document.createElement('canvas');
      t.width = 10 * k;
      t.height = 10 * k;
      const tc = t.getContext('2d')!;
      tc.imageSmoothingEnabled = true;
      tc.imageSmoothingQuality = 'high';
      tc.drawImage(faceImg, 0, 0, t.width, t.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(t, 0, 0, 20 * k, 20 * k);
    } else if (faceImg) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(faceImg, 0, 0, 20 * k, 20 * k);
    } else {
      // ears, a little nose shadow, then the face
      f(0, 18, 1, 6, shade(color, 0.35));
      f(39, 18, 1, 6, shade(color, 0.35));
      (FACES[emotion] || FACES.idle)(
        f,
        shade(color, -0.75),
        shade(color, 0.2),
        '#ff7aa8',
        '#ffffff',
      );
    }
  }
  if (custom) return c;
  // rounded corners
  HEAD_ROUND.forEach((n, y) => {
    for (const yy of [y, 39 - y]) {
      ctx.clearRect(0, Math.round(yy * s), Math.round(n * s), Math.max(1, Math.round(s)));
      ctx.clearRect(
        Math.round((40 - n) * s),
        Math.round(yy * s),
        Math.round(n * s),
        Math.max(1, Math.round(s)),
      );
    }
  });
  if (!faceImg || head === 'mystery')
    bevel(ctx, c.width, c.height, Math.max(1, Math.round(s)), 0.32, 0.2);
  return c;
}

// -------------------------------------------------------------- accessories

/**
 * Body builds (art pixels): `side` widens/narrows the torso on each side (arms move along), `leg`
 * the legs. normal = torso 24 wide, slim = 16, fat = 36.
 */
const BUILD: Record<Build, { side: number; leg: number }> = {
  slim: { side: -4, leg: -2 },
  normal: { side: 0, leg: 0 },
  fat: { side: 6, leg: 2 },
};

const artCache = new Map<string, HTMLCanvasElement>();
/** Renders item art (1 canvas pixel per art pixel), with the player color for 'C'/'D'/'E'. */
function artCanvas(
  item: Pick<Item, 'id' | 'art' | 'back'>,
  color: string,
  width: number | null = null,
  facing: Facing = 'front',
  frame = 0,
): HTMLCanvasElement | null {
  const key = `${item.id}|${color}|${width}|${facing}|${frame}`;
  if (artCache.has(key)) return artCache.get(key)!;
  // seen from behind: the item's back art (null: not visible from behind)
  const art = facing === 'back' ? item.back : item.art;
  if (!art) return null;
  // outfits are generated for the torso width of the body build; animated items have frames
  const rows =
    (width && art.torso
      ? art.torso(width)
      : frame && art.frames?.[frame - 1]
        ? art.frames[frame - 1]
        : art.rows) || [];
  const c = document.createElement('canvas');
  c.width = Math.max(1, ...rows.map((r) => r.length));
  c.height = Math.max(1, rows.length);
  const ctx = c.getContext('2d')!;
  const resolve = (v: string | undefined) =>
    v === 'C' ? color : v === 'D' ? shade(color, -0.35) : v === 'E' ? shade(color, 0.3) : v;
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      const col = ch === 'C' || ch === 'D' || ch === 'E' ? resolve(ch) : resolve(art.colors[ch]);
      if (!col) return;
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 1, 1);
    }),
  );
  // outfits are shaded together with the body
  if (!art.flat && !art.torso) bevel(ctx, c.width, c.height, 1, 0.22, 0.25);
  artCache.set(key, c);
  return c;
}

/** An equipped item and its picture (null for outfits: drawn in paintAvatar); animated: all frames. */
type GearPiece = { item: ItemAnchors & Partial<Item>; img: Img | null; frames?: Img[] };
/** The picture of a piece right now (animated items flip through their frames). */
const frameOf = (g: GearPiece | undefined, now = Date.now()): Img | null => {
  if (!g?.frames?.length) return g?.img ?? null;
  return g.frames[Math.floor(now / (g.item.frameMs || 200)) % g.frames.length];
};
/** A tiled pattern (art pixels scaled to s canvas pixels each). */
function patternOf(
  ctx: CanvasRenderingContext2D,
  art: NonNullable<ArmSpec['pattern']>,
  s: number,
  color: string,
): CanvasPattern | null {
  const src = artCanvas({ id: `pattern|${JSON.stringify(art.rows)}`, art }, color);
  if (!src) return null;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width * s));
  c.height = Math.max(1, Math.round(src.height * s));
  const cx = c.getContext('2d')!;
  cx.imageSmoothingEnabled = false;
  cx.drawImage(src, 0, 0, c.width, c.height);
  return ctx.createPattern(c, 'repeat');
}
type Gear = Partial<Record<Slot, GearPiece>>;

/**
 * The pictures of a player's equipped items: { slot: { item, img } } (custom items load async).
 * From behind every item shows its back side; items without one (most glasses) are left out.
 */
async function gearOf(player: Look | null | undefined, facing: Facing = 'front'): Promise<Gear> {
  const out: Gear = {};
  for (const slot of SLOTS) {
    const id = player?.equip?.[slot];
    if (!id) continue;
    const item = BUILTIN_BY_ID.get(id);
    if (item) {
      // (arm skins without art – colors and patterns only – are seen from behind as well)
      if (facing === 'back' && !item.back && item.art) continue;
      // outfits and pants are rendered in paintAvatar (their width depends on the body build)
      const art = facing === 'back' ? item.back : item.art;
      const color = player?.color || '#ff4f9a';
      const img = art?.torso ? null : artCanvas(item, color, null, facing);
      const frames =
        !art?.torso && isAnimated(item) && art?.frames
          ? [img, ...art.frames.map((_, i) => artCanvas(item, color, null, facing, i + 1))].filter(
              (x): x is HTMLCanvasElement => !!x,
            )
          : undefined;
      // arm skins without art (only colors / patterns) still count
      if (img || art?.torso || slot === 'arms') out[slot] = { item, img, frames };
    } else if (isCustomItem(id) && slotOfCustom(id) === slot) {
      // the server prepares a back side for every custom item (own picture or mirrored)
      const img = await loadImg(`/media/items/${id}${facing === 'back' ? '--back' : ''}.png`);
      if (img && img.width > 1) out[slot] = { item: { id, slot, ...SLOT_DEFAULTS[slot] }, img };
    }
  }
  return out;
}
const hasGear = (player: Look | null | undefined) => {
  const equip = player?.equip;
  return !!equip && SLOTS.some((s) => equip[s]);
};
/** Does the player wear something animated? */
const animatedGear = (player: Look | null | undefined) =>
  SLOTS.some((s) => {
    const it = player?.equip?.[s] ? BUILTIN_BY_ID.get(player.equip[s]!) : null;
    return !!it && isAnimated(it);
  });

interface PaintOptions {
  color?: string;
  pose?: Pose;
  k?: number;
  head?: HeadKind;
  build?: Build;
  /** 'back': seen from behind (back of the head, back sides of the items, cape over the body) */
  facing?: Facing;
  /** the player's glasses offset (Look.glassesY) */
  glassesY?: number;
}

const scaledCache = new WeakMap<Img, Map<number, HTMLCanvasElement>>();
/** A picture squeezed or stretched to width w by repeating or dropping whole pixel columns (stays crisp). */
function scaledWidth(img: Img, w: number): HTMLCanvasElement {
  let byW = scaledCache.get(img);
  if (!byW) scaledCache.set(img, (byW = new Map()));
  const hit = byW.get(w);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = img.height;
  const cx = c.getContext('2d')!;
  cx.imageSmoothingEnabled = false;
  for (let x = 0; x < w; x++)
    cx.drawImage(
      img,
      Math.floor(((x + 0.5) * img.width) / w),
      0,
      1,
      img.height,
      x,
      0,
      1,
      img.height,
    );
  byW.set(w, c);
  return c;
}

type Limb = { b: Box; left: boolean };
type HandBox = Limb & { over: boolean; gadget?: boolean };
type Pt2 = [number, number];
const centerOf = ([x, y, w, hh]: Box): Pt2 => [x + w / 2, y + hh / 2];
/** The arm segments of one side, nearest to the hand last. */
const sideSegs = (segs: Limb[], left: boolean) => segs.filter((x) => x.left === left);
const nearest = (list: Limb[], [px, py]: Pt2) =>
  list.reduce((a, b) => {
    const d = (l: Limb) => {
      const [cx, cy] = centerOf(l.b);
      return (cx - px) ** 2 + (cy - py) ** 2;
    };
    return d(b) < d(a) ? b : a;
  });

/** Longer arms (ArmSpec.stretch): the segment next to each hand grows towards it by n, the hand moves along. */
function stretchArms(segs: Limb[], hands: HandBox[], n: number) {
  for (const hb of hands) {
    // the hand on the chin and the arm holding a gadget stay where they are
    if (hb.over || hb.gadget) continue;
    const mine = sideSegs(segs, hb.left);
    if (!mine.length) continue;
    const hc = centerOf(hb.b);
    const seg = nearest(mine, hc).b;
    const [sx, sy] = centerOf(seg);
    const [ddx, ddy] = [hc[0] - sx, hc[1] - sy];
    if (Math.abs(ddy) >= Math.abs(ddx)) {
      if (ddy >= 0) seg[3] += n;
      else {
        seg[1] -= n;
        seg[3] += n;
      }
      hb.b[1] += ddy >= 0 ? n : -n;
    } else {
      if (ddx >= 0) seg[2] += n;
      else {
        seg[0] -= n;
        seg[2] += n;
      }
      hb.b[0] += ddx >= 0 ? n : -n;
    }
  }
}

/**
 * The line along one arm, from the shoulder to the hand: every segment is reduced to its long axis,
 * chained in drawing order (the pose draws from the shoulder outwards).
 */
function armPath(segs: Limb[], hand: HandBox | undefined, shoulderRef: Pt2): Pt2[] {
  const pts: Pt2[] = [];
  let prev = shoulderRef;
  const dist = (a: Pt2, b: Pt2) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  for (const {
    b: [x, y, w, hh],
  } of segs) {
    const ends: [Pt2, Pt2] =
      hh > w
        ? [
            [x + w / 2, y],
            [x + w / 2, y + hh],
          ]
        : [
            [x, y + hh / 2],
            [x + w, y + hh / 2],
          ];
    const [a, b] = dist(ends[0], prev) <= dist(ends[1], prev) ? ends : [ends[1], ends[0]];
    pts.push(a, b);
    prev = b;
  }
  if (hand) pts.push(centerOf(hand.b));
  return pts;
}
/** The point at fraction t (0…1) of the length of a polyline. */
function alongPath(pts: Pt2[], t: number): Pt2 {
  const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  let rest = t * lens.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lens.length; i++) {
    if (rest <= lens[i] || i === lens.length - 1) {
      const f = lens[i] ? Math.min(1, rest / lens[i]) : 0;
      return [
        pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f,
        pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f,
      ];
    }
    rest -= lens[i];
  }
  return pts[pts.length - 1];
}
/** Muscle arm thickness (radius in art pixels) along the arm: shoulder, biceps, elbow, forearm, wrist. */
const MUSCLE: Pt2[] = [
  [0, 6.2],
  [0.14, 5.2],
  [0.3, 6],
  [0.48, 3.4],
  [0.56, 3.4],
  [0.74, 4.8],
  [0.9, 3.4],
  [1, 3],
];
const muscleAt = (t: number) => {
  for (let i = 1; i < MUSCLE.length; i++) {
    const [t1, r1] = MUSCLE[i];
    const [t0, r0] = MUSCLE[i - 1];
    if (t <= t1) return r0 + ((r1 - r0) * (t - t0)) / (t1 - t0);
  }
  return MUSCLE[MUSCLE.length - 1][1];
};
/** A filled disk of art pixels. */
const diskOn = (r: Rect, cx: number, cy: number, rad: number, c: string) => {
  for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++) {
    const dy = y + 0.5 - cy;
    if (Math.abs(dy) > rad) continue;
    const half = Math.sqrt(rad * rad - dy * dy);
    const x0 = Math.round(cx - half);
    const x1 = Math.round(cx + half);
    if (x1 > x0) r(x0, y, x1 - x0, 1, c);
  }
};

function paintAvatar(
  canvas: HTMLCanvasElement,
  {
    color = '#ff4f9a',
    pose = 'idle',
    k = K,
    head = 'face',
    build = 'normal',
    facing = 'front',
    glassesY = 0,
  }: PaintOptions,
  faceImg: Img | null,
  gear: Gear = {},
) {
  canvas.width = AVATAR_W * k;
  canvas.height = AVATAR_H * k;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // the body is painted on its own layer and shaded as a whole
  const layer = document.createElement('canvas');
  layer.width = canvas.width;
  layer.height = canvas.height;
  const bctx = layer.getContext('2d')!;
  bctx.imageSmoothingEnabled = false;
  const s = k / 2;
  const P = POSES[pose] || POSES.idle;
  const rectOn =
    (c2: CanvasRenderingContext2D): Rect =>
    (x, y, w, hh, c) => {
      c2.fillStyle = c;
      c2.fillRect((x + FOX) * s, (y + FOY) * s, w * s, hh * s);
    };
  const r = rectOn(bctx);
  const B = BUILD[build] || BUILD.normal;
  const leftSide = (x: number, w: number) => x + w / 2 < FW / 2;
  // arms move out (fat) or in (slim) with the torso, legs get wider or thinner
  const back = facing === 'back';
  // (from behind left and right swap – only the arms differ between the sides, see placeX below)
  const rLeg: Rect = (x, y, w, hh, c) =>
    leftSide(x, w) ? r(x - B.leg, y, w + B.leg, hh, c) : r(x, y, w + B.leg, hh, c);
  const put = (c2: CanvasRenderingContext2D, img: Img, x: number, y: number, flip = false) => {
    const w = img.width;
    const hh = img.height;
    if (!flip) {
      c2.drawImage(img, (x + FOX) * s, (y + FOY) * s, w * s, hh * s);
      return;
    }
    c2.save();
    c2.translate((x + FOX + w) * s, (y + FOY) * s);
    c2.scale(-1, 1);
    c2.drawImage(img, 0, 0, w * s, hh * s);
    c2.restore();
  };
  const [hx, hy] = P.head;
  const [tx0, ty] = P.torso;
  const tw = 24 + 2 * B.side;
  const tx = tx0 - B.side;
  const outfit = gear.outfit?.item;
  const cape = () => {
    const img = frameOf(gear.cape);
    if (!img || !gear.cape) return;
    const { item } = gear.cape;
    put(ctx, img, tx + Math.floor((tw - img.width) / 2), ty + (item.y ?? -2));
  };
  // the cape hangs behind the body – seen from behind it covers it
  if (!back) cape();
  const dark = shade(color, -0.35);
  const hand = outfit?.arms ? shade(color, 0.45) : shade(color, 0.3);
  const now = Date.now();
  /** a fresh layer the size of the avatar (limbs are painted on their own, for patterns) */
  const newLayer = () => {
    const c = document.createElement('canvas');
    c.width = canvas.width;
    c.height = canvas.height;
    const x = c.getContext('2d')!;
    x.imageSmoothingEnabled = false;
    return x;
  };
  const tilePattern = (lctx: CanvasRenderingContext2D, art: NonNullable<ArmSpec['pattern']>) => {
    const pat = patternOf(lctx, art, s, color);
    if (!pat) return;
    lctx.save();
    lctx.globalCompositeOperation = 'source-atop';
    lctx.fillStyle = pat;
    lctx.fillRect(0, 0, canvas.width, canvas.height);
    lctx.restore();
  };
  // --- legs (trousers: color, shorts, stripes, pattern)
  const pants = gear.pants?.item;
  const pspec = pants?.pants;
  if (pspec) {
    const lctx = newLayer();
    const rl = rectOn(lctx);
    const leg: Rect = (x, y, w, hh, c) =>
      leftSide(x, w) ? rl(x - B.leg, y, w + B.leg, hh, c) : rl(x, y, w + B.leg, hh, c);
    P.legs(leg, pspec.legs);
    if (pspec.pattern) tilePattern(lctx, pspec.pattern);
    const cut = pspec.shorts ? ty + 28 + pspec.shorts : 999;
    if (pspec.stripe) {
      P.legs((x, y, w, hh) => {
        const y1 = Math.min(y + hh, cut);
        if (y1 <= y) return;
        const outer = leftSide(x, w) ? x - B.leg : x + w + B.leg - 3;
        rl(outer, y, 1, y1 - y, pspec.stripe!);
        rl(outer + 2, y, 1, y1 - y, pspec.stripe!);
      }, '');
    }
    // bare legs below shorts
    if (pspec.shorts)
      P.legs((x, y, w, hh) => {
        const y0 = Math.max(y, cut);
        if (y0 < y + hh) leg(x, y0, w, y + hh - y0, pspec.skin || hand);
      }, '');
    bctx.drawImage(lctx.canvas, 0, 0);
  } else P.legs(rLeg, outfit?.legs || dark);
  // plain shoes (boots are drawn over the shaded body)
  if (!gear.boots?.img) {
    const shoe = shade(color, -0.62);
    const [[lx, ly], [rx, ry]] = P.feet;
    r(lx - B.leg - 1, ly - 4, 9 + B.leg, 4, shoe);
    r(rx, ry - 4, 9 + B.leg, 4, shoe);
  }
  // the torso with rounded shoulders
  r(tx + 2, ty, tw - 4, 1, color);
  r(tx + 1, ty + 1, tw - 2, 1, color);
  r(tx, ty + 2, tw, 26, color);
  const torsoArt = outfit && (back ? outfit.back : outfit.art)?.torso;
  if (outfit) {
    if (torsoArt) {
      // built-in outfit: generated for this torso width (+ wrap columns when it replaces the arms)
      const wrap = outfit.wrap || 0;
      const img = artCanvas(outfit as Item, color, tw + 2 * wrap, facing);
      if (img) put(bctx, img, tx - wrap, ty);
    } else if (gear.outfit?.img)
      put(bctx, gear.outfit.img, tx + Math.floor((tw - gear.outfit.img.width) / 2), ty);
  } else if (back) {
    // the spine
    r(tx + Math.floor(tw / 2), ty + 6, 1, 18, shade(color, -0.12));
  } else {
    // shadow under the chin, a belly highlight and a belt line
    r(tx + 5, ty, tw - 10, 2, shade(color, -0.25));
    r(tx + 3, ty + 4, 5, 2, shade(color, 0.28));
    r(tx + 3, ty + 6, 2, 9, shade(color, 0.2));
    r(tx + 1, ty + 22, tw - 2, 2, shade(color, -0.18));
  }
  // trousers: waistband & co. over the bottom of the torso (over the shirt, like suspenders)
  if (pants) {
    const py = ty + (pants.y ?? 20);
    if ((back ? pants.back : pants.art)?.torso) {
      const img = artCanvas(pants as Item, color, tw, facing);
      if (img) put(bctx, img, tx, py);
    } else if (gear.pants?.img)
      put(bctx, gear.pants.img, tx + Math.floor((tw - gear.pants.img.width) / 2), py);
  }
  // --- arms: the pose's arms, or (gadget) one arm holds something and only the other one acts
  const spec: ArmSpec = gear.arms?.item.arm || {};
  const hold = spec.place === 'gadget' ? HOLD[spec.hold || 'low'] : null;
  const dy = ty - 40;
  const keep = (x: number, w: number) => !hold || leftSide(x, w);
  /** pose coordinates → avatar coordinates (build, mirrored from behind) */
  const placeX = (x: number, w: number) => {
    const mx = back ? mirror(x, w) : x;
    return mx + (leftSide(mx, w) ? -B.side : B.side);
  };
  const place = ([x, y, w, hh]: Box): Box => [placeX(x, w), y, w, hh];
  const segs: Limb[] = [];
  const hands: HandBox[] = [];
  if (!outfit?.noArms) {
    P.arms((x, y, w, hh) => {
      if (keep(x, w)) segs.push({ b: place([x, y, w, hh]), left: leftSide(x, w) });
    }, '');
    for (const b of P.hands)
      if (keep(b[0], b[2])) hands.push({ b: place(b), left: leftSide(b[0], b[2]), over: false });
    if (!back)
      for (const b of P.handsOver || [])
        if (keep(b[0], b[2])) hands.push({ b: place(b), left: leftSide(b[0], b[2]), over: true });
    if (hold) {
      for (const [x, y, w, hh] of hold.segs)
        segs.push({ b: place([x, y + dy, w, hh]), left: false });
      const [x, y, w, hh] = hold.hand;
      hands.push({ b: place([x, y + dy, w, hh]), left: false, over: false, gadget: true });
    }
  }
  if (spec.stretch && segs.length) stretchArms(segs, hands, spec.stretch);
  /** muscle arms: where the biceps of each side is (tattoos go there) */
  const biceps: { left: boolean; at: Pt2 }[] = [];
  const sleeve = spec.sleeve || outfit?.arms || shade(color, -0.12);
  const handColor = spec.hand || hand;
  const armImg = frameOf(gear.arms, now);
  const glove = spec.place === 'hand' && !!armImg;
  if (segs.length) {
    const actx = newLayer();
    const ra = rectOn(actx);
    for (const {
      b: [x, y, w, hh],
    } of segs) {
      const p = Math.max(spec.puff || 0, (2 - w) / 2);
      ra(x - p, y, w + 2 * p, hh, sleeve);
    }
    if (spec.muscle) {
      // a tube along each arm, thick at the shoulder, biceps and forearm; a shine on the bulges
      const sheen = shade(sleeve, 0.32);
      for (const left of [true, false]) {
        const mine = sideSegs(segs, left);
        if (!mine.length) continue;
        const path = armPath(
          mine,
          hands.find((x) => x.left === left),
          [tx + tw / 2, ty],
        );
        for (let t = 0; t <= 1; t += 0.01) {
          const [px, py] = alongPath(path, t);
          diskOn(ra, px, py, muscleAt(t) * spec.muscle, sleeve);
        }
        for (const [t, k] of [
          [0.02, 0.4],
          [0.3, 0.42],
          [0.74, 0.34],
        ]) {
          const [px, py] = alongPath(path, t);
          const rad = muscleAt(t) * spec.muscle;
          diskOn(ra, px - rad * 0.35, py - rad * 0.4, rad * k, sheen);
        }
        biceps.push({ left, at: alongPath(path, 0.3) });
      }
    }
    for (const {
      b: [x, y, w, hh],
      over,
    } of hands)
      if (!over && !glove) ra(x, y, w, hh, handColor);
    if (spec.pattern) tilePattern(actx, spec.pattern);
    bctx.drawImage(actx.canvas, 0, 0);
  }
  bevel(bctx, layer.width, layer.height, Math.max(1, Math.round(s)));
  ctx.drawImage(layer, 0, 0);
  const bootsImg = frameOf(gear.boots, now);
  if (bootsImg && gear.boots) {
    const { item } = gear.boots;
    // boots are drawn for an 8 wide leg: as wide as the leg of this build (slim 6, fat 10), so
    // the trousers don't stick out beside them and slim feet don't run into each other
    const f = (8 + B.leg) / 8;
    const boots =
      f === 1 ? bootsImg : scaledWidth(bootsImg, Math.max(1, Math.round(bootsImg.width * f)));
    const dx =
      item.dx != null ? Math.round(item.dx * f) : -Math.floor((boots.width - 8 - B.leg) / 2);
    const [[lx, ly], [rx]] = P.feet;
    put(ctx, boots, lx - B.leg + dx, ly - boots.height);
    put(ctx, boots, rx + 8 + B.leg - boots.width - dx, ly - boots.height, true);
  }
  if (back) cape();
  ctx.drawImage(
    drawHead(color, back ? null : faceImg, k, head, pose, facing),
    (hx + FOX) * s,
    (hy + FOY) * s,
  );
  const rc = rectOn(ctx);
  for (const {
    b: [x, y, w, hh],
    over,
  } of hands)
    if (over && !glove) rc(x, y, w, hh, handColor);
  // hair: over the head, under glasses and hats (not on the mystery head)
  const hairImg = frameOf(gear.hair, now);
  if (hairImg && gear.hair && head !== 'mystery')
    put(
      ctx,
      hairImg,
      hx + Math.floor((40 - hairImg.width) / 2),
      hy - hairImg.height + (gear.hair.item.sink ?? 12),
    );
  const glasses = frameOf(gear.glasses, now);
  if (glasses && gear.glasses && head !== 'mystery')
    put(
      ctx,
      glasses,
      hx + Math.floor((40 - glasses.width) / 2),
      hy + (gear.glasses.item.y ?? 14) + glassesY,
    );
  // arm skins: watches, gloves, water wings, the thing in the hand
  if (armImg && segs.length) {
    const centerX = (b: Box) => b[0] + b[2] / 2;
    const at = (x: number, y: number, flip = false) =>
      put(ctx, armImg, Math.round(x), Math.round(y), flip);
    if (spec.place === 'gadget') {
      const hb = hands.find((x) => x.gadget);
      if (hb) {
        const [gx, gy] = spec.grip || [Math.floor(armImg.width / 2), Math.floor(armImg.height / 2)];
        const [x, y, w, hh] = hb.b;
        // seen from behind the gadget is mirrored, like the arm
        const ax = back ? armImg.width - 1 - gx : gx;
        at(x + w / 2 - ax - 0.5, y + hh / 2 - gy - 0.5, back);
        if (!spec.over) rc(x, y, w, hh, handColor);
      }
    } else if (spec.place === 'upper' && biceps.length) {
      // muscle arms: the art (a tattoo) on the biceps, mirrored on the right arm
      for (const {
        left,
        at: [bx, by],
      } of biceps)
        at(bx - armImg.width / 2, by - armImg.height / 2, !left);
    } else if (spec.place === 'upper') {
      for (const left of [true, false]) {
        const seg = segs.find((x) => x.left === left);
        if (seg) at(centerX(seg.b) - armImg.width / 2, seg.b[1] + 1);
      }
    } else {
      const list = spec.sides === 'one' ? hands.filter((x) => x.left).slice(0, 1) : hands;
      for (const { b } of list) {
        if (spec.place === 'hand')
          at(centerX(b) - armImg.width / 2, b[1] + b[3] / 2 - armImg.height / 2);
        else {
          // wrist: above the hand – or below it when the arm is raised
          const raised = b[1] < ty;
          at(centerX(b) - armImg.width / 2, raised ? b[1] + b[3] - 1 : b[1] - armImg.height + 2);
        }
      }
    }
  }
  const hat = frameOf(gear.hat, now);
  if (hat && gear.hat)
    put(
      ctx,
      hat,
      hx + Math.floor((40 - hat.width) / 2),
      hy - hat.height + (gear.hat.item.sink ?? 4),
    );
  // a 1-art-pixel outline
  for (let i = 0; i < Math.max(1, k / 2); i++) outline(ctx, canvas.width, canvas.height);
}

/** The selfie for a pose: the emotion's own picture, else the normal one (else null → pixel face). */
export function faceFor(player: Look | null | undefined, pose: Pose = 'idle'): string | null {
  const emo = FACE_OF_POSE[pose] || pose;
  return (
    (emo !== 'idle' && emo !== 'disappointed' ? player?.faces?.[emo] : null) ||
    player?.avatar ||
    null
  );
}

// ------------------------------------------------------------ animated items

/** Avatars wearing animated items: repainted by one shared ticker while they are on screen. */
const animated = new Map<
  HTMLCanvasElement,
  { gear: Gear; paint: () => void; key: string; misses: number }
>();
let ticker = 0;
/** Which frame every animated piece shows right now. */
const frameKey = (g: Gear, now: number) =>
  SLOTS.map((s) => {
    const p = g[s];
    return p?.frames?.length ? Math.floor(now / (p.item.frameMs || 200)) % p.frames.length : '';
  }).join();
function tick() {
  if (document.hidden) return;
  const now = Date.now();
  for (const [c, a] of animated) {
    // avatars that left the page are forgotten after a while (they might just be moving)
    if (!c.isConnected) {
      if (++a.misses > 100) animated.delete(c);
      continue;
    }
    a.misses = 0;
    const key = frameKey(a.gear, now);
    if (key !== a.key) {
      a.key = key;
      a.paint();
    }
  }
  if (!animated.size) {
    clearInterval(ticker);
    ticker = 0;
  }
}
function animate(canvas: HTMLCanvasElement, gear: Gear, paint: () => void) {
  animated.set(canvas, { gear, paint, key: frameKey(gear, Date.now()), misses: 0 });
  if (!ticker) ticker = window.setInterval(tick, 40);
}

export interface AvatarOptions {
  pose?: Pose;
  /** CSS pixels per logical pixel */
  scale?: number;
  /** show the name (and title) */
  name?: boolean;
  cls?: string;
  /** extra resolution for photo heads */
  hd?: number;
  head?: HeadKind;
  gear?: boolean;
  /** acts out emote emotions */
  react?: boolean;
  /** 'back': the avatar seen from behind */
  facing?: Facing;
}

/** Returns an element with the full-body pixel avatar. */
export function avatarEl(
  player: Look | null | undefined,
  {
    pose = 'idle',
    scale = 4,
    name = false,
    cls = '',
    hd = 1,
    head = 'face',
    gear = true,
    react = true,
    facing = 'front',
  }: AvatarOptions = {},
): LiveEl {
  const canvas = h('canvas.px');
  canvas.style.width = `${AVATAR_W * scale}px`;
  canvas.style.height = `${AVATAR_H * scale}px`;
  const k = Math.max(K, hd);
  let current = pose;
  /** (re)paints the avatar in a pose – the pixel body first, then selfie & items when loaded */
  const draw = (p: Pose) => {
    current = p;
    const opts: PaintOptions = {
      color: player?.color || '#ff4f9a',
      pose: p,
      k,
      head: headOf(player, head),
      build: player?.build,
      facing,
      glassesY: player?.glassesY || 0,
    };
    // from behind there is no face to show
    const src = head === 'mystery' || facing === 'back' ? null : faceFor(player, p);
    paintAvatar(canvas, opts, null);
    if (src || (gear && hasGear(player))) {
      Promise.all([loadImg(src), gear ? gearOf(player, facing) : ({} as Gear)]).then(([img, g]) => {
        if (current !== p) return;
        paintAvatar(canvas, opts, img, g);
        // animated items: repaint whenever one of them shows its next frame
        if (gear && animatedGear(player))
          animate(canvas, g, () => current === p && paintAvatar(canvas, opts, img, g));
        else animated.delete(canvas);
      });
    } else animated.delete(canvas);
  };
  draw(pose);
  const el: LiveEl = h(
    `div.avatar.pose-${pose}${cls ? `.${cls}` : ''}`,
    { style: { '--s': `${scale}px` } },
    h('div.avatar-body', canvas),
  );
  if (pose === 'sad') {
    const P = POSES.sad;
    for (const [dx, delay] of [
      [5, 0],
      [14, 0.5],
    ]) {
      el.append(
        h('div.tear', {
          style: {
            left: `${(P.head[0] / 2 + OX + dx) * scale}px`,
            top: `${(P.head[1] / 2 + PAD + TOP + 12) * scale}px`,
            animationDelay: `${delay}s`,
          },
        }),
      );
    }
  }
  if (name) {
    el.append(h('div.avatar-name', player?.name || '?'));
    // always present (empty without a title) so avatars line up at the same height
    el.append(h('div.avatar-title', player?.title?.text || ''));
  }
  // live updates when the player changes their look (gear, selfies …), see refreshPlayer
  if (player?.id && head !== 'mystery') {
    el.dataset.look = player.id;
    el.ppSetPlayer = (p) => {
      player = { ...player, ...p };
      draw(current);
      const nameEl = el.querySelector('.avatar-name');
      if (nameEl) {
        nameEl.textContent = player?.name || '?';
        const titleEl = el.querySelector('.avatar-title');
        if (titleEl) titleEl.textContent = player?.title?.text || '';
      }
    };
  }
  // emote reactions (see reactAvatars): only real players, and only if the caller allows it
  if (player?.id && react && head !== 'mystery') {
    el.dataset.pid = player.id;
    el.ppPose = (p) => {
      el.classList.remove(`pose-${current}`);
      draw(p || pose);
      el.classList.add(`pose-${current}`);
    };
  }
  return el;
}

/** Just the pixelated head (for profile icons, lists). */
export function faceEl(
  player: Look | null | undefined,
  size = 40,
  cls = '',
  pose: Pose = 'idle',
  { react = true } = {},
): HTMLCanvasElement & LiveEl {
  const canvas: HTMLCanvasElement & LiveEl = h(`canvas.px.face${cls ? `.${cls}` : ''}`);
  canvas.width = 22 * K;
  canvas.height = 22 * K;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  let current = pose;
  const paint = (img: Img | null, p: Pose) => {
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(drawHead(player?.color || '#ff4f9a', img, K, headOf(player, 'face'), p), K, K);
    outline(ctx, canvas.width, canvas.height);
  };
  const draw = (p: Pose) => {
    current = p;
    paint(null, p);
    const src = faceFor(player, p);
    if (src) loadImg(src).then((img) => img && current === p && paint(img, p));
  };
  draw(pose);
  if (player?.id) {
    canvas.dataset.look = player.id;
    canvas.ppSetPlayer = (p) => {
      player = { ...player, ...p };
      draw(current);
    };
  }
  if (player?.id && react) {
    canvas.dataset.pid = player.id;
    canvas.ppPose = (p) => draw(p || pose);
  }
  canvas.ppBase = (p) => {
    if (p === pose) return;
    pose = p;
    if (!canvas.dataset.reacting) draw(p);
  };
  return canvas;
}

/** Everything that changes how a player looks. */
export const looksOf = (p: Look | null | undefined) =>
  JSON.stringify([
    p?.name,
    p?.avatar,
    p?.color,
    p?.build,
    p?.faces,
    p?.equip,
    p?.title,
    p?.glassesY,
  ]);

/** Repaints every avatar and face of a player that is on screen (after a profile change). */
export function refreshPlayer(player: Look & { id: string }, root: ParentNode = document) {
  for (const el of root.querySelectorAll<LiveEl>(`[data-look="${CSS.escape(player.id)}"]`))
    el.ppSetPlayer?.(player);
}

/** Room update: repaints the players whose look changed since `prev` (Map id → player). */
export function refreshChangedPlayers(prev: Map<string, Look>, players: (Look & { id: string })[]) {
  for (const p of players) {
    const old = prev.get(p.id);
    if (old && looksOf(old) !== looksOf(p)) refreshPlayer(p);
  }
}

// ------------------------------------------------------------ emote reactions

/** How long an avatar acts out an emote's emotion. */
export const REACT_MS = 2600;

/**
 * Lets every visible avatar/face of a player act out an emotion for REACT_MS, then return to its
 * pose. While an avatar is still reacting it ignores further emotes – no queue: spamming 😂 then
 * 😡 only shows the laugh. Returns the number of avatars that reacted.
 */
export function reactAvatars(
  pid: string | null | undefined,
  emotion: string | null | undefined,
  root: ParentNode = document,
): number {
  if (!pid || !emotion || !(emotion in POSES)) return 0;
  let n = 0;
  for (const el of root.querySelectorAll<LiveEl>(`[data-pid="${CSS.escape(pid)}"]`)) {
    const setPose = el.ppPose;
    if (!setPose || el.dataset.reacting || !el.isConnected || el.offsetParent === null) continue;
    el.dataset.reacting = emotion;
    el.classList.add('reacting');
    setPose(emotion as Pose);
    n++;
    setTimeout(() => {
      if (el.isConnected) setPose(null);
      delete el.dataset.reacting;
      el.classList.remove('reacting');
    }, REACT_MS);
  }
  return n;
}

// ------------------------------------------------------------------ crown

const CROWN = [
  'o.....o.....o',
  'y.....y.....y',
  'yy...yyy...yy',
  'yyy.yyyyy.yyy',
  'yyyyyyyyyyyyy',
  'ydrdydbdydgdy',
  'yyyyyyyyyyyyy',
  'ddddddddddddd',
];
const CROWN_COLORS: Record<string, string> = {
  o: '#fff6b0',
  y: '#ffd23f',
  d: '#c8861a',
  r: '#ff3355',
  b: '#3ea0ff',
  g: '#45d06a',
};

/** A small piece of pixel art with a 1-pixel outline, `scale` CSS pixels per pixel. */
function artEl(
  rows: string[],
  colors: Record<string, string>,
  cls: string,
  scale: number,
): HTMLCanvasElement {
  const c = h(`canvas.px.${cls}`);
  const w = rows[0].length + 2;
  const hh = rows.length + 2;
  c.width = w;
  c.height = hh;
  const ctx = c.getContext('2d')!;
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      ctx.fillStyle = colors[ch];
      ctx.fillRect(x + 1, y + 1, 1, 1);
    }),
  );
  outline(ctx, w, hh);
  c.style.width = `${w * scale}px`;
  c.style.height = `${hh * scale}px`;
  return c;
}

export function crownEl(scale = 6): HTMLCanvasElement {
  return artEl(CROWN, CROWN_COLORS, 'crown', scale);
}

// ------------------------------------------------------------------ clown hat

/** The loser's hat (e.g. the Dummkopf): a dotted cone with a pom-pom and a ruff. */
const CLOWN_HAT = [
  '......www......',
  '.....wwwww.....',
  '......www......',
  '.......r.......',
  '......rrr......',
  '......ryr......',
  '.....rryrr.....',
  '.....rrrrr.....',
  '....rbbrrrr....',
  '....rbbrrrr....',
  '...rrrrrrggr...',
  '...rrrrrrggr...',
  '..ryyrrrrrrrr..',
  '..ryyrrrrrrrr..',
  '.wwpwwpwwpwwpw.',
  'wpwwpwwpwwpwwpw',
];
const CLOWN_COLORS: Record<string, string> = {
  w: '#fbf8ff',
  r: '#e8323c',
  y: '#ffd23f',
  b: '#3ea0ff',
  g: '#45d06a',
  p: '#ff4f9a',
};
/** Height of the clown hat incl. outline (pixels). */
export const CLOWN_HAT_H = CLOWN_HAT.length + 2;

export function clownHatEl(scale = 6): HTMLCanvasElement {
  return artEl(CLOWN_HAT, CLOWN_COLORS, 'clown-hat', scale);
}

/** Puts the clown hat on a full-body avatar (avatarEl) drawn at `scale`. */
export function wearClownHat(av: HTMLElement, scale: number): HTMLCanvasElement {
  const hat = clownHatEl(scale);
  // the ruff overlaps the top of the head by 4 pixels
  hat.style.top = `${(HEAD_Y - CLOWN_HAT_H + 4) * scale}px`;
  (av.querySelector('.avatar-body') || av).append(hat);
  return hat;
}

// ------------------------------------------------------------------ emoji

const emojiCache = new Map<string, string>();
/** Renders an emoji into a tiny canvas so it looks like pixel art; returns a data URL. */
export function pixelEmoji(emoji: string, px = 18): string {
  const key = `${emoji}|${px}`;
  if (emojiCache.has(key)) return emojiCache.get(key)!;
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  const ctx = c.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${px - 2}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif`;
  ctx.fillText(emoji, px / 2, px / 2 + 1);
  // harden alpha so it looks crisp
  const img = ctx.getImageData(0, 0, px, px);
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = img.data[i] > 100 ? 255 : 0;
  ctx.putImageData(img, 0, 0);
  const url = c.toDataURL();
  emojiCache.set(key, url);
  return url;
}

/** A UI icon's image: public/img/icons/<name>.svg (made by scripts/ui-icons.ts). */
export const uiIconUrl = (name: string) => `/img/icons/${name}.svg`;

/** An emoji of the interface: its pixel-art UI icon (shared/ui-icons.ts), or the pixelated emoji if it has none. */
export function emojiImg(emoji: string, size = 32, cls = ''): HTMLImageElement {
  const icon = uiIconFor(emoji);
  return h(`img.px.emoji${icon ? '.ui-icon' : ''}${cls ? `.${cls}` : ''}`, {
    src: icon ? uiIconUrl(icon) : pixelEmoji(emoji),
    alt: emoji,
    width: size,
    height: size,
    draggable: 'false',
  });
}

/** A UI icon by name – for icons that have no emoji (shared/ui-icons.ts lists them with `[]`). */
export function iconImg(name: UiIcon, size = 32, cls = ''): HTMLImageElement {
  return h(`img.px.emoji.ui-icon${cls ? `.${cls}` : ''}`, {
    src: uiIconUrl(name),
    alt: '',
    width: size,
    height: size,
    draggable: 'false',
  });
}

/** Always the emoji itself, never a UI icon – for content: emotes, memory cards. */
export function rawEmojiImg(emoji: string, size = 32, cls = ''): HTMLImageElement {
  return h(`img.px.emoji${cls ? `.${cls}` : ''}`, {
    src: pixelEmoji(emoji),
    alt: emoji,
    width: size,
    height: size,
    draggable: 'false',
  });
}

/** Text with its UI-icon emoji as inline icons ("🏆 Final" → [icon, " Final"]); other emoji stay text. */
export function iconText(text: string): (string | HTMLImageElement)[] {
  return splitIcons(String(text)).map((p) =>
    typeof p === 'string' ? p : emojiImg(p.emoji, 16, 'inline'),
  );
}

/** A game's pixel-art icon: public/img/games/<id>.svg (made by scripts/game-icons.ts).
 *  `fallback`: an emoji to show instead if there is no icon file for this game. */
export function gameIcon(id: string, size = 32, fallback = '🎮'): HTMLImageElement {
  const img = h('img.px.emoji.game-icon', {
    src: `/img/games/${encodeURIComponent(id)}.svg`,
    alt: '',
    width: size,
    height: size,
    draggable: 'false',
  }) as HTMLImageElement;
  img.onerror = () => {
    img.onerror = null;
    const icon = uiIconFor(fallback);
    img.src = icon ? uiIconUrl(icon) : pixelEmoji(fallback);
  };
  return img;
}

/** Emote: {type:'emoji', value} or {type:'img', url} */
/** An emote as an image. `tv`: at the resolution of its size – M and L have 2× / 4× the pixels of
 *  S, so every emote's pixels are equally big on the TV. Otherwise (emote bars) at S resolution;
 *  big pictures (they come with more pixels) are shrunk smoothly instead of losing pixels. */
export function emoteImg(
  emote: Emote | null | undefined,
  size = 32,
  cls = '',
  tv = false,
): HTMLElement {
  if (!emote) return h('span');
  const scale = EMOTE_SCALE[emote.size ?? 'S'];
  if (emote.type === 'img') {
    const shrunk = size * (globalThis.devicePixelRatio || 1) < 32 * scale * 0.9;
    return h(`img${shrunk ? '' : '.px'}.emoji${cls ? `.${cls}` : ''}`, {
      src: emote.url,
      alt: emote.name || '',
      width: size,
      height: size,
      draggable: 'false',
    });
  }
  if (tv && scale > 1)
    return h(`img.px.emoji${cls ? `.${cls}` : ''}`, {
      src: pixelEmoji(emote.value || '', 18 * scale),
      alt: emote.value || '',
      width: size,
      height: size,
      draggable: 'false',
    });
  return rawEmojiImg(emote.value || '', size, cls);
}

// ------------------------------------------------------------------ chips

/** Chip values in units, with their colors (main, stripe). */
const CHIP_DENOMS: { v: number; main: string; stripe: string }[] = [
  { v: 1, main: '#e8e4f0', stripe: '#3a7ae0' },
  { v: 5, main: '#e0303a', stripe: '#ffffff' },
  { v: 25, main: '#2aa84a', stripe: '#ffffff' },
  { v: 100, main: '#2a2634', stripe: '#ffd23f' },
  { v: 500, main: '#8a3fd0', stripe: '#ffe0ff' },
  { v: 2500, main: '#f0b820', stripe: '#7a3a10' },
  { v: 10000, main: '#ff7a2a', stripe: '#ffffff' },
  { v: 50000, main: '#2f6fe0', stripe: '#ffd23f' },
];
/** chip size in art pixels: top ellipse radii (seen from 45° above) and edge thickness */
const CHIP_RX = 8;
const CHIP_RY = 4.6;
const CHIP_TH = 3;
const MAX_PER_STACK = 8;
/** more piles are not drawn (the amount is printed next to them anyway) */
const MAX_PILES = 12;

/**
 * How many chips of each value show an amount (in units) – exactly. From the smallest value up,
 * every value gets up to a pile or two of chips before the rest goes to the next bigger one:
 * more money means more, and more colorful, piles.
 */
function chipCounts(units: number): number[] {
  const counts = CHIP_DENOMS.map(() => 0);
  const per = Math.max(3, Math.min(MAX_PER_STACK * 2, Math.round(2 * Math.sqrt(units))));
  let rest = units;
  for (let i = 0; i < CHIP_DENOMS.length - 1 && rest > 0; i++) {
    const d = CHIP_DENOMS[i].v;
    const r = CHIP_DENOMS[i + 1].v / d;
    // what the bigger chips can't show, plus whole groups of r while the pile allows it
    let c = (rest / d) % r;
    while (c + r <= per && (c + r) * d <= rest) c += r;
    counts[i] = c;
    rest -= c * d;
  }
  counts[CHIP_DENOMS.length - 1] = rest / CHIP_DENOMS[CHIP_DENOMS.length - 1].v;
  return counts;
}

/** Paints one chip with the centre of its top at (cx, cy). */
function paintChip(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  main: string,
  stripe: string,
) {
  const px = (x: number, y: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, 1, 1);
  };
  const side = shade(main, -0.3);
  const sideStripe = shade(stripe, -0.2);
  const inner = shade(main, 0.18);
  for (let y = Math.floor(cy - CHIP_RY - 1); y <= cy + CHIP_RY + CHIP_TH + 1; y++) {
    for (let x = Math.floor(cx - CHIP_RX - 1); x <= cx + CHIP_RX + 1; x++) {
      const nx = (x + 0.5 - cx) / CHIP_RX;
      const ny = (y + 0.5 - cy) / CHIP_RY;
      const d = Math.sqrt(nx * nx + ny * ny);
      if (d <= 1) {
        const a = Math.atan2(ny, nx);
        if (d > 0.88 && ny < -0.2) px(x, y, shade(main, 0.35));
        else if (d > 0.62) px(x, y, Math.floor(((a + Math.PI) / Math.PI) * 4) % 2 ? main : stripe);
        else if (d > 0.5) px(x, y, side);
        else px(x, y, inner);
        continue;
      }
      // the edge below the top: inside the ellipse moved down by 1…CHIP_TH
      let dy = 0;
      for (let k = 1; k <= CHIP_TH; k++)
        if (nx * nx + ((y + 0.5 - cy - k) / CHIP_RY) ** 2 <= 1) {
          dy = k;
          break;
        }
      if (!dy || y + 0.5 < cy) continue;
      const a = Math.acos(Math.max(-1, Math.min(1, nx)));
      const isBottom = nx * nx + ((y + 1.5 - cy - CHIP_TH) / CHIP_RY) ** 2 > 1;
      px(
        x,
        y,
        isBottom ? shade(main, -0.55) : a % (Math.PI / 3) < Math.PI / 10 ? sideStripe : side,
      );
    }
  }
}

/**
 * Poker chips seen from 45° above: an amount is broken down into chips of several values, stacked
 * in several piles (more money, more piles). `unit` = value of the smallest chip; `scale` = CSS px
 * per logical pixel (one art pixel is half of that).
 */
export function chipStack(amount: number, scale = 3, unit = 50): HTMLCanvasElement {
  const units = amount <= 0 ? 0 : Math.max(1, Math.round(amount / Math.max(1, unit)));
  const counts = chipCounts(units);
  const piles: number[][] = [];
  for (let i = CHIP_DENOMS.length - 1; i >= 0; i--) {
    for (let n = counts[i]; n > 0 && piles.length < MAX_PILES; n -= MAX_PER_STACK)
      piles.push(Array(Math.min(MAX_PER_STACK, n)).fill(i));
  }
  // piles in rows of up to 4, the back rows a bit higher and shifted (drawn first)
  const perRow =
    piles.length <= 4
      ? Math.max(1, piles.length)
      : piles.length <= 6
        ? 3
        : piles.length <= 10
          ? Math.ceil(piles.length / 2)
          : 6;
  const rows = Math.ceil(piles.length / perRow) || 1;
  const stepX = CHIP_RX * 2 + 2;
  const rowDy = 11;
  const w = perRow * stepX + (rows > 1 ? stepX / 2 : 0) + 4;
  const tallest = Math.max(1, ...piles.map((p) => p.length));
  const hh = Math.ceil(CHIP_RY * 2 + CHIP_TH + (tallest - 1) * CHIP_TH + (rows - 1) * rowDy + 4);
  const c = document.createElement('canvas');
  c.className = 'px chips';
  c.width = w;
  c.height = hh;
  const ctx = c.getContext('2d')!;
  for (let row = rows - 1; row >= 0; row--) {
    const inRow = piles.slice(row * perRow, row * perRow + perRow);
    inRow.forEach((pile, col) => {
      const cx =
        2 +
        CHIP_RX +
        col * stepX +
        (row % 2 ? stepX / 2 : 0) +
        ((perRow - inRow.length) * stepX) / 2;
      const base = hh - 2 - CHIP_TH - CHIP_RY - (rows - 1 - row) * rowDy;
      pile.forEach((d, k) =>
        paintChip(ctx, cx, base - k * CHIP_TH, CHIP_DENOMS[d].main, CHIP_DENOMS[d].stripe),
      );
    });
  }
  outline(ctx, w, hh);
  c.style.width = `${(w * scale) / 2}px`;
  c.style.height = `${(hh * scale) / 2}px`;
  return c;
}
