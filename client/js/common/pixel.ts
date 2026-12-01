import { h } from './dom.js';
import { SLOTS, SLOT_DEFAULTS, BUILTIN_BY_ID, isCustomItem, slotOfCustom, FACE_EMOTIONS, type Build, type FaceEmotion, type Facing, type Item, type ItemAnchors, type Pose, type Slot } from '/shared/items.js';
import type { Emote, Title } from '/shared/protocol.js';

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
}

/** An avatar or face element that repaints itself (see refreshPlayer and reactAvatars). */
export type LiveEl = HTMLElement & {
  ppSetPlayer?: (p: Look) => void;
  ppPose?: (p: Pose | null) => void;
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
    imgCache.set(src, new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    }));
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
  const a = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[(y * w + x) * 4 + 3]);
  const marks: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (a(x, y) > 40) continue;
      if (a(x - 1, y) > 40 || a(x + 1, y) > 40 || a(x, y - 1) > 40 || a(x, y + 1) > 40) marks.push((y * w + x) * 4);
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

const W = 28;
const H = 44;
const PAD = 1;
/** Room above the head for hats */
const TOP = 7;
/** Internal resolution: every logical avatar pixel is K×K canvas pixels (faces & outlines use the finer grid). */
const K = 2;
/** Extra room left/right for wide builds and arms */
const SIDE = 2;
/** x of the body's logical column 0 in the canvas */
const OX = PAD + SIDE;
export const AVATAR_W = W + OX * 2;
export const AVATAR_H = H + PAD * 2 + TOP;
/** y of the head's top edge (logical pixels) in the avatar canvas, for things placed on the head */
export const HEAD_Y = PAD + TOP;

const mirror = (x: number, w: number) => W - x - w;
const both = (r: Rect, x: number, y: number, w: number, hh: number, c: string) => {
  r(x, y, w, hh, c);
  r(mirror(x, w), y, w, hh, c);
};

/**
 * Poses (= emotions) for the pixel body. Head is 20x20, torso 12x14, legs 4 wide.
 * Each pose defines head/torso offsets, how arms & legs are drawn and where the feet are
 * (left edge x, bottom y – for boots).
 */
interface PoseDef {
  /** head and torso offsets (logical pixels) */
  head: [number, number];
  torso: [number, number];
  arms(r: Rect, c: string): void;
  legs(r: Rect, c: string): void;
  /** left edge x, bottom y of each foot (for boots) */
  feet: [number, number][];
}

const POSES: Record<Pose, PoseDef> = {
  idle: {
    head: [4, 0],
    torso: [8, 20],
    arms: (r, c) => both(r, 4, 21, 3, 11, c),
    legs: (r, c) => both(r, 9, 34, 4, 10, c),
    feet: [[9, 44], [15, 44]],
  },
  happy: {
    head: [4, 0],
    torso: [8, 20],
    arms: (r, c) => {
      both(r, 4, 20, 3, 3, c);
      both(r, 2, 16, 3, 5, c);
      both(r, 0, 10, 3, 7, c);
    },
    legs: (r, c) => {
      both(r, 8, 34, 4, 7, c);
      both(r, 6, 40, 5, 3, c);
    },
    feet: [[6, 43], [17, 43]],
  },
  proud: {
    head: [4, 0],
    torso: [8, 20],
    arms: (r, c) => {
      both(r, 4, 21, 3, 3, c);
      both(r, 2, 23, 3, 5, c);
      both(r, 3, 28, 3, 2, c);
      both(r, 5, 29, 3, 2, c);
    },
    legs: (r, c) => both(r, 8, 34, 4, 10, c),
    feet: [[8, 44], [16, 44]],
  },
  laughing: {
    head: [4, 1],
    torso: [8, 21],
    // holding the belly
    arms: (r, c) => {
      both(r, 4, 22, 3, 6, c);
      both(r, 6, 27, 4, 3, c);
    },
    legs: (r, c) => both(r, 9, 35, 4, 9, c),
    feet: [[9, 44], [15, 44]],
  },
  thinking: {
    head: [4, 0],
    torso: [8, 20],
    // one hand on the chin, the other one hangs down
    arms: (r, c) => {
      r(4, 21, 3, 6, c);
      r(6, 18, 3, 4, c);
      r(mirror(4, 3), 21, 3, 11, c);
    },
    legs: (r, c) => both(r, 9, 34, 4, 10, c),
    feet: [[9, 44], [15, 44]],
  },
  surprised: {
    head: [4, 0],
    torso: [8, 20],
    arms: (r, c) => {
      both(r, 3, 20, 4, 3, c);
      both(r, 1, 14, 3, 7, c);
    },
    legs: (r, c) => both(r, 10, 34, 4, 10, c),
    feet: [[10, 44], [14, 44]],
  },
  angry: {
    head: [4, 1],
    torso: [8, 21],
    // fists out, wide stance
    arms: (r, c) => {
      both(r, 3, 22, 4, 5, c);
      both(r, 1, 26, 4, 4, c);
    },
    legs: (r, c) => {
      both(r, 8, 35, 4, 5, c);
      both(r, 6, 39, 4, 5, c);
    },
    feet: [[6, 44], [18, 44]],
  },
  disappointed: {
    head: [5, 2],
    torso: [8, 21],
    arms: (r, c) => both(r, 4, 23, 3, 11, c),
    legs: (r, c) => both(r, 9, 35, 4, 9, c),
    feet: [[9, 44], [15, 44]],
  },
  sad: {
    head: [4, 4],
    torso: [8, 23],
    arms: (r, c) => both(r, 4, 25, 3, 10, c),
    legs: (r, c) => both(r, 9, 36, 3, 8, c),
    feet: [[9, 44], [16, 44]],
  },
};
export const POSE_NAMES = Object.keys(POSES) as Pose[];
/** Emotions a player can upload an own selfie for (idle = the normal profile picture). */
export { FACE_EMOTIONS };
const FACE_OF_POSE: Partial<Record<Pose, FaceEmotion>> = { disappointed: 'sad' };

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
 * Pixel faces per emotion, drawn on a 40×40 grid (twice the head's logical resolution).
 * f(x, y, w, h, color) fills fine pixels.
 */
type FaceArt = (f: Rect, ink: string, cheek: string, mouth: string, white: string) => void;
const FACES: Record<Pose, FaceArt> = {
  idle(f, ink, cheek) {
    f(12, 16, 4, 6, ink); f(24, 16, 4, 6, ink);
    f(6, 24, 4, 2, cheek); f(30, 24, 4, 2, cheek);
  },
  happy(f, ink, cheek) {
    // ^ ^ eyes and a smile
    for (const x of [11, 23]) { f(x, 18, 2, 2, ink); f(x + 2, 16, 2, 2, ink); f(x + 4, 18, 2, 2, ink); }
    f(14, 26, 2, 2, ink); f(16, 28, 8, 2, ink); f(24, 26, 2, 2, ink);
    f(6, 24, 4, 2, cheek); f(30, 24, 4, 2, cheek);
  },
  laughing(f, ink, cheek, mouth) {
    // > < eyes, wide open mouth
    f(11, 15, 2, 2, ink); f(13, 17, 2, 2, ink); f(11, 19, 2, 2, ink);
    f(27, 15, 2, 2, ink); f(25, 17, 2, 2, ink); f(27, 19, 2, 2, ink);
    f(14, 24, 12, 8, ink); f(16, 28, 8, 4, mouth);
    f(6, 22, 4, 2, cheek); f(30, 22, 4, 2, cheek);
  },
  proud(f, ink, cheek) {
    // half closed eyes, smirk
    f(11, 18, 6, 2, ink); f(23, 18, 6, 2, ink);
    f(11, 16, 6, 1, ink); f(23, 16, 6, 1, ink);
    f(18, 28, 8, 2, ink); f(26, 26, 2, 2, ink);
    f(6, 24, 4, 2, cheek); f(30, 24, 4, 2, cheek);
  },
  thinking(f, ink) {
    // eyes looking up, one brow raised, small mouth to the side
    f(13, 13, 4, 5, ink); f(25, 13, 4, 5, ink);
    f(22, 9, 7, 2, ink); f(11, 11, 6, 2, ink);
    f(21, 28, 6, 2, ink);
  },
  surprised(f, ink, cheek, mouth, white) {
    f(11, 13, 6, 8, ink); f(23, 13, 6, 8, ink);
    f(12, 14, 2, 2, white); f(24, 14, 2, 2, white);
    f(17, 25, 6, 7, ink); f(18, 26, 4, 5, mouth);
  },
  angry(f, ink, cheek) {
    // slanted brows, frown, red cheeks
    f(10, 11, 3, 2, ink); f(13, 13, 3, 2, ink);
    f(27, 11, 3, 2, ink); f(24, 13, 3, 2, ink);
    f(12, 17, 4, 4, ink); f(24, 17, 4, 4, ink);
    f(16, 28, 8, 2, ink); f(14, 30, 2, 2, ink); f(24, 30, 2, 2, ink);
    f(5, 23, 5, 3, '#ff4057'); f(30, 23, 5, 3, '#ff4057');
  },
  disappointed(f, ink) {
    f(12, 18, 4, 3, ink); f(24, 18, 4, 3, ink);
    f(11, 16, 6, 1, ink); f(23, 16, 6, 1, ink);
    f(16, 28, 8, 2, ink);
  },
  sad(f, ink) {
    f(10, 13, 3, 2, ink); f(13, 11, 3, 2, ink);
    f(27, 13, 3, 2, ink); f(24, 11, 3, 2, ink);
    f(12, 17, 4, 5, ink); f(24, 17, 4, 5, ink);
    f(16, 28, 8, 2, ink); f(14, 30, 2, 2, ink); f(24, 30, 2, 2, ink);
  },
};

/**
 * Draws a 20x20 rounded head onto a new canvas (k = canvas pixels per logical pixel).
 * head: 'face' (selfie or pixel face for the emotion) | 'mystery' (question mark).
 * k > 2 pixelates a photo on a 10*k grid (used for the "Wer bin ich?" faces).
 */
export type HeadKind = 'face' | 'mystery';

function drawHead(color: string, faceImg: Img | null, k = K, head: HeadKind = 'face', emotion: Pose = 'idle', facing: Facing = 'front'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 20 * k;
  c.height = 20 * k;
  const ctx = c.getContext('2d')!;
  const px = (x: number, y: number, w: number, hh: number) => ctx.fillRect(x * k, y * k, w * k, hh * k);
  // a custom face image is shown as-is (its own shape/transparency), without the square head
  const custom = facing === 'front' && !!faceImg && head !== 'mystery';
  if (facing === 'back') {
    // the back of the head: no face, no selfie – a little shade at the neck and the ears
    ctx.fillStyle = shade(color, 0.55);
    px(0, 0, 20, 20);
    ctx.fillStyle = shade(color, 0.4);
    px(2, 17, 16, 3);
    px(0, 8, 1, 4);
    px(19, 8, 1, 4);
  } else {
    if (!custom) {
      ctx.fillStyle = shade(color, 0.55);
      px(0, 0, 20, 20);
    }
    if (head === 'mystery') {
      ctx.fillStyle = shade(color, -0.2);
      px(0, 0, 20, 20);
      ctx.fillStyle = '#ffd23f';
      QMARK.forEach((row, y) => [...row].forEach((ch, x) => ch === 'X' && px(6 + x, 4 + y, 1, 1)));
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
      // pixel face on the fine 40×40 grid
      const s = k / 2;
      const f: Rect = (x, y, w, hh, col) => {
        ctx.fillStyle = col;
        ctx.fillRect(Math.round(x * s), Math.round(y * s), Math.max(1, Math.round(w * s)), Math.max(1, Math.round(hh * s)));
      };
      (FACES[emotion] || FACES.idle)(f, shade(color, -0.75), shade(color, 0.2), '#ff7aa8', '#ffffff');
    }
  }
  if (custom) return c;
  // rounded corners
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [19, 0], [18, 0], [19, 1], [0, 19], [1, 19], [0, 18], [19, 19], [18, 19], [19, 18]]) ctx.clearRect(x * k, y * k, k, k);
  return c;
}

// -------------------------------------------------------------- accessories

/**
 * Body builds: `side` widens/narrows the torso on each side (arms move along), `leg` the legs.
 * normal = torso 12 wide, slim = 8, fat = 18.
 */
const BUILD: Record<Build, { side: number; leg: number }> = { slim: { side: -2, leg: -1 }, normal: { side: 0, leg: 0 }, fat: { side: 3, leg: 1 } };

const artCache = new Map<string, HTMLCanvasElement>();
/** Renders item pixel art (1 canvas pixel per logical pixel), with the player color for 'C'/'D'. */
function artCanvas(item: Item, color: string, width: number | null = null, facing: Facing = 'front'): HTMLCanvasElement | null {
  const key = `${item.id}|${color}|${width}|${facing}`;
  if (artCache.has(key)) return artCache.get(key)!;
  // seen from behind: the item's back art (null: not visible from behind)
  const art = facing === 'back' ? item.back : item.art;
  if (!art) return null;
  // outfits are generated for the torso width of the body build
  const rows = (width && art.torso ? art.torso(width) : art.rows) || [];
  const c = document.createElement('canvas');
  c.width = Math.max(...rows.map((r) => r.length));
  c.height = rows.length;
  const ctx = c.getContext('2d')!;
  const resolve = (v: string | undefined) => (v === 'C' ? color : v === 'D' ? shade(color, -0.35) : v);
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    const col = ch === 'C' || ch === 'D' ? resolve(ch) : resolve(art.colors[ch]);
    if (!col) return;
    ctx.fillStyle = col;
    ctx.fillRect(x, y, 1, 1);
  }));
  artCache.set(key, c);
  return c;
}

/** An equipped item and its picture (null for outfits: drawn in paintAvatar). */
type GearPiece = { item: ItemAnchors & Partial<Item>; img: Img | null };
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
      if (facing === 'back' && !item.back) continue;
      // outfits are rendered in paintAvatar (their width depends on the body build)
      const torso = (facing === 'back' ? item.back : item.art)?.torso;
      out[slot] = { item, img: torso ? null : artCanvas(item, player?.color || '#ff4f9a', null, facing) };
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

interface PaintOptions {
  color?: string;
  pose?: Pose;
  k?: number;
  head?: HeadKind;
  build?: Build;
  /** 'back': seen from behind (back of the head, back sides of the items, cape over the body) */
  facing?: Facing;
}

function paintAvatar(canvas: HTMLCanvasElement, { color = '#ff4f9a', pose = 'idle', k = K, head = 'face', build = 'normal', facing = 'front' }: PaintOptions, faceImg: Img | null, gear: Gear = {}) {
  canvas.width = AVATAR_W * k;
  canvas.height = AVATAR_H * k;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const P = POSES[pose] || POSES.idle;
  const OY = PAD + TOP;
  const r: Rect = (x, y, w, hh, c) => {
    ctx.fillStyle = c;
    ctx.fillRect((x + OX) * k, (y + OY) * k, w * k, hh * k);
  };
  const B = BUILD[build] || BUILD.normal;
  const leftSide = (x: number, w: number) => x + w / 2 < W / 2;
  // arms move out (fat) or in (slim) with the torso, legs get wider or thinner
  const back = facing === 'back';
  // from behind left and right swap (only the arms differ between the sides, e.g. "thinking")
  const rArm: Rect = (x, y, w, hh, c) => {
    const mx = back ? mirror(x, w) : x;
    r(mx + (leftSide(mx, w) ? -B.side : B.side), y, w, hh, c);
  };
  const rLeg: Rect = (x, y, w, hh, c) => (leftSide(x, w) ? r(x - B.leg, y, w + B.leg, hh, c) : r(x, y, w + B.leg, hh, c));
  const put = (img: Img, x: number, y: number, flip = false) => {
    const w = img.width;
    const hh = img.height;
    if (!flip) {
      ctx.drawImage(img, (x + OX) * k, (y + OY) * k, w * k, hh * k);
      return;
    }
    ctx.save();
    ctx.translate((x + OX + w) * k, (y + OY) * k);
    ctx.scale(-1, 1);
    ctx.drawImage(img, 0, 0, w * k, hh * k);
    ctx.restore();
  };
  const [hx, hy] = P.head;
  const [tx0, ty] = P.torso;
  const tw = 12 + 2 * B.side;
  const tx = tx0 - B.side;
  const outfit = gear.outfit?.item;
  const cape = () => {
    if (!gear.cape?.img) return;
    const { img, item } = gear.cape;
    put(img, tx + Math.floor((tw - img.width) / 2), ty + (item.y ?? -1));
  };
  // the cape hangs behind the body – seen from behind it covers it
  if (!back) cape();
  const dark = shade(color, -0.35);
  P.legs(rLeg, outfit?.legs || dark);
  if (gear.boots?.img) {
    const { img, item } = gear.boots;
    const dx = item.dx ?? -Math.floor((img.width - 4) / 2);
    const [[lx, ly], [rx]] = P.feet;
    put(img, lx - B.leg + dx, ly - img.height);
    put(img, rx + 4 + B.leg - img.width - dx, ly - img.height, true);
  }
  r(tx, ty, tw, 14, color);
  const torsoArt = outfit && (back ? outfit.back : outfit.art)?.torso;
  if (outfit) {
    if (torsoArt) {
      // built-in outfit: generated for this torso width (+ wrap columns when it replaces the arms)
      const wrap = outfit.wrap || 0;
      const img = artCanvas(outfit as Item, color, tw + 2 * wrap, facing);
      if (img) put(img, tx - wrap, ty);
    } else if (gear.outfit?.img) put(gear.outfit.img, tx + Math.floor((tw - gear.outfit.img.width) / 2), ty);
  } else if (back) {
    // the spine
    r(tx + Math.floor(tw / 2), ty + 3, 1, 9, shade(color, -0.1));
  } else {
    // little belly highlight
    r(tx + 2, ty + 2, 2, 8, shade(color, 0.25));
  }
  if (!outfit?.noArms) P.arms(rArm, outfit?.arms || shade(color, -0.12));
  if (back) cape();
  ctx.drawImage(drawHead(color, back ? null : faceImg, k, head, pose, facing), (hx + OX) * k, (hy + OY) * k);
  // hair: over the head, under glasses and hats (not on the mystery head)
  if (gear.hair?.img && head !== 'mystery') {
    const { img, item } = gear.hair;
    put(img, hx + Math.floor((20 - img.width) / 2), hy - img.height + (item.sink ?? 6));
  }
  if (gear.glasses?.img && head !== 'mystery') {
    const { img, item } = gear.glasses;
    put(img, hx + Math.floor((20 - img.width) / 2), hy + (item.y ?? 7));
  }
  if (gear.hat?.img) {
    const { img, item } = gear.hat;
    put(img, hx + Math.floor((20 - img.width) / 2), hy - img.height + (item.sink ?? 2));
  }
  // a 1-canvas-pixel outline (finer than the logical pixels), thicker for big hd heads
  for (let i = 0; i < Math.max(1, k / 2); i++) outline(ctx, canvas.width, canvas.height);
}

/** The selfie for a pose: the emotion's own picture, else the normal one (else null → pixel face). */
export function faceFor(player: Look | null | undefined, pose: Pose = 'idle'): string | null {
  const emo = FACE_OF_POSE[pose] || pose;
  return (emo !== 'idle' && emo !== 'disappointed' ? player?.faces?.[emo] : null) || player?.avatar || null;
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
export function avatarEl(player: Look | null | undefined, { pose = 'idle', scale = 4, name = false, cls = '', hd = 1, head = 'face', gear = true, react = true, facing = 'front' }: AvatarOptions = {}): LiveEl {
  const canvas = h('canvas.px');
  canvas.style.width = `${AVATAR_W * scale}px`;
  canvas.style.height = `${AVATAR_H * scale}px`;
  const k = Math.max(K, hd);
  let current = pose;
  /** (re)paints the avatar in a pose – the pixel body first, then selfie & items when loaded */
  const draw = (p: Pose) => {
    current = p;
    const opts: PaintOptions = { color: player?.color || '#ff4f9a', pose: p, k, head, build: player?.build, facing };
    // from behind there is no face to show
    const src = head === 'mystery' || facing === 'back' ? null : faceFor(player, p);
    paintAvatar(canvas, opts, null);
    if (src || (gear && hasGear(player))) {
      Promise.all([loadImg(src), gear ? gearOf(player, facing) : ({} as Gear)]).then(([img, g]) => {
        if (current === p) paintAvatar(canvas, opts, img, g);
      });
    }
  };
  draw(pose);
  const el: LiveEl = h(`div.avatar.pose-${pose}${cls ? `.${cls}` : ''}`, { style: { '--s': `${scale}px` } }, h('div.avatar-body', canvas));
  if (pose === 'sad') {
    const P = POSES.sad;
    for (const [dx, delay] of [[5, 0], [14, 0.5]]) {
      el.append(h('div.tear', { style: { left: `${(P.head[0] + OX + dx) * scale}px`, top: `${(P.head[1] + PAD + TOP + 12) * scale}px`, animationDelay: `${delay}s` } }));
    }
  }
  if (name) {
    el.append(h('div.avatar-name', player?.name || '?'));
    if (player?.title) el.append(h('div.avatar-title', player.title.text));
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
        el.querySelector('.avatar-title')?.remove();
        if (player?.title) el.append(h('div.avatar-title', player.title.text));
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
export function faceEl(player: Look | null | undefined, size = 40, cls = '', pose: Pose = 'idle', { react = true } = {}): HTMLCanvasElement & LiveEl {
  const canvas: HTMLCanvasElement & LiveEl = h(`canvas.px.face${cls ? `.${cls}` : ''}`);
  canvas.width = 22 * K;
  canvas.height = 22 * K;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  let current = pose;
  const paint = (img: Img | null, p: Pose) => {
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(drawHead(player?.color || '#ff4f9a', img, K, 'face', p), K, K);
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
  return canvas;
}

/** Everything that changes how a player looks. */
export const looksOf = (p: Look | null | undefined) => JSON.stringify([p?.name, p?.avatar, p?.color, p?.build, p?.faces, p?.equip, p?.title]);

/** Repaints every avatar and face of a player that is on screen (after a profile change). */
export function refreshPlayer(player: Look & { id: string }, root: ParentNode = document) {
  for (const el of root.querySelectorAll<LiveEl>(`[data-look="${CSS.escape(player.id)}"]`)) el.ppSetPlayer?.(player);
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
export function reactAvatars(pid: string | null | undefined, emotion: string | null | undefined, root: ParentNode = document): number {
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
const CROWN_COLORS: Record<string, string> = { o: '#fff6b0', y: '#ffd23f', d: '#c8861a', r: '#ff3355', b: '#3ea0ff', g: '#45d06a' };

export function crownEl(scale = 6): HTMLCanvasElement {
  const c = h('canvas.px.crown');
  const w = CROWN[0].length + 2;
  const hh = CROWN.length + 2;
  c.width = w;
  c.height = hh;
  const ctx = c.getContext('2d')!;
  CROWN.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    ctx.fillStyle = CROWN_COLORS[ch];
    ctx.fillRect(x + 1, y + 1, 1, 1);
  }));
  outline(ctx, w, hh);
  c.style.width = `${w * scale}px`;
  c.style.height = `${hh * scale}px`;
  return c;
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

export function emojiImg(emoji: string, size = 32, cls = ''): HTMLImageElement {
  return h(`img.px.emoji${cls ? `.${cls}` : ''}`, { src: pixelEmoji(emoji), alt: emoji, width: size, height: size, draggable: 'false' });
}

/** Emote: {type:'emoji', value} or {type:'img', url} */
export function emoteImg(emote: Emote | null | undefined, size = 32, cls = ''): HTMLElement {
  if (!emote) return h('span');
  if (emote.type === 'img') return h(`img.px.emoji${cls ? `.${cls}` : ''}`, { src: emote.url, alt: emote.name || '', width: size, height: size, draggable: 'false' });
  return emojiImg(emote.value || '', size, cls);
}

// ------------------------------------------------------------------ chips

const CHIP_COLORS: [string, string][] = [
  ['#e8323c', '#ffd0d0'], ['#2f6fe0', '#cfe0ff'], ['#2aa84a', '#d4f5dc'], ['#26222e', '#e8e8e8'], ['#9b3fd6', '#f0d8ff'],
];

/** A pixel stack of poker chips; the stack grows with the amount (log scale). */
export function chipStack(amount: number, scale = 3, unit = 50): HTMLCanvasElement {
  const n = amount <= 0 ? 0 : Math.max(1, Math.min(9, Math.round(Math.log2(amount / unit + 1) * 1.6)));
  const c = document.createElement('canvas');
  c.className = 'px chips';
  const w = 12;
  const hh = 4 + n * 2;
  c.width = w;
  c.height = hh;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < n; i++) {
    const [main, stripe] = CHIP_COLORS[i % CHIP_COLORS.length];
    const y = hh - 4 - i * 2;
    ctx.fillStyle = main;
    ctx.fillRect(2, y, 8, 3);
    ctx.fillRect(1, y + 1, 10, 1);
    ctx.fillStyle = stripe;
    ctx.fillRect(3, y + 1, 1, 1);
    ctx.fillRect(6, y + 1, 1, 1);
    ctx.fillRect(9, y + 1, 1, 1);
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.fillRect(2, y + 2, 8, 1);
  }
  outline(ctx, w, hh);
  c.style.width = `${w * scale}px`;
  c.style.height = `${hh * scale}px`;
  return c;
}
