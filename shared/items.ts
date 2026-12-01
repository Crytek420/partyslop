/**
 * Accessories for the pixel avatars – shared by the phone (shop), the TV (rendering) and the
 * server (validation, shop listing). No DOM in here.
 *
 * An item: { id, slot, name, art: { rows, colors }, …slot specific anchor, price, unlock }
 *   rows    pixel rows, one character per logical avatar pixel ('.' = transparent)
 *   colors  character → color; 'C' is always the player's color, 'D' a darker shade of it
 *   price   gold to buy it (default ITEM_PRICE; 0 = free for everybody)
 *   unlock  null, or { achievement: '<game>:<id>' }: not for sale – the item is a reward for that
 *           achievement (hidden as "?" in the shop until then). See server/shop.ts.
 *
 * Anchors (logical pixels; the head is 20×20, the torso 12×14):
 *   hat      centred above the head, `sink` rows overlap the head (negative: floats above it)
 *   hair     like hats, drawn over the head and under glasses and hats
 *   glasses  centred on the head, top row at head + `y`
 *   cape     centred behind the torso, top row at torso + `y`
 *   outfit   drawn over the torso: art.torso(width) returns the rows for the torso width of the
 *            body build (slim 8, normal 12, fat 18); `arms` / `legs` recolor arms (sleeves) and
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
export const SLOTS = ['hat', 'hair', 'glasses', 'outfit', 'cape', 'boots'] as const;
export type Slot = (typeof SLOTS)[number];
/** Body builds a profile can choose. */
export const BUILDS = ['slim', 'normal', 'fat'] as const;
export type Build = (typeof BUILDS)[number];
/** Emotions a player can upload an own selfie for (idle = the normal profile picture). */
export const FACE_EMOTIONS = ['happy', 'laughing', 'proud', 'thinking', 'surprised', 'angry', 'sad'] as const;
export type FaceEmotion = (typeof FACE_EMOTIONS)[number];
/** Emotions an emote can trigger on the sender's avatar (every pose except idle). */
export const EMOTE_EMOTIONS = [...FACE_EMOTIONS, 'disappointed'] as const;
export type Emotion = (typeof EMOTE_EMOTIONS)[number];
/** Every avatar pose: the emotions plus the neutral one. */
export type Pose = Emotion | 'idle';

/** Type guards for untrusted strings (request bodies, URLs, websocket messages). */
const oneOf = <T extends string>(list: readonly T[]) => (x: unknown): x is T => list.includes(x as T);
export const isSlot = oneOf(SLOTS);
export const isBuild = oneOf(BUILDS);
export const isFaceEmotion = oneOf(FACE_EMOTIONS);
export const isEmotion = oneOf(EMOTE_EMOTIONS);

/** Pixel art: rows of characters, each mapped to a color ('.' = transparent, 'C'/'D' = player color). */
export interface PixelArt {
  rows?: string[];
  /** outfits: the rows for a torso of width w (depends on the body build) */
  torso?: (w: number) => string[];
  colors: Record<string, string>;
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
}

/** Folder names of custom items (in CONTENT_DIR/shop/) */
export const SLOT_FOLDERS: Record<Slot, string> = { hat: 'hut', hair: 'frisur', glasses: 'brille', outfit: 'kleidung', cape: 'umhang', boots: 'schuhe' };
/** Max size (logical pixels) of custom item images per slot */
export const SLOT_MAX: Record<Slot, [number, number]> = { hat: [24, 10], hair: [28, 22], glasses: [18, 6], outfit: [18, 15], cape: [26, 24], boots: [9, 6] };
export const SLOT_DEFAULTS: Record<Slot, ItemAnchors> = { hat: { sink: 2 }, hair: { sink: 6 }, glasses: { y: 7 }, outfit: {}, cape: { y: -1 }, boots: { dx: null } };

/** Which way an avatar looks: at the viewer, or away from it (seen from behind). */
export const FACINGS = ['front', 'back'] as const;
export type Facing = (typeof FACINGS)[number];

/** Pixel rows mirrored left ↔ right (a front view seen from behind). */
export const mirrorRows = (rows: string[]): string[] => rows.map((r) => [...r].reverse().join(''));

/** A cape that widens towards the bottom, with fold lines. */
function capeRows(w: number, h: number, fold = 'f', trim: string | null = null): string[] {
  const rows: string[] = [];
  for (let y = 0; y < h; y++) {
    const width = Math.min(w, 12 + Math.round((y / (h - 1)) * (w - 12)) + (y < 2 ? 0 : 2));
    const pad = Math.floor((w - width) / 2);
    let row = '';
    for (let x = 0; x < w; x++) {
      if (x < pad || x >= pad + width) row += '.';
      else if (trim && y === h - 1) row += trim;
      else if ((x - pad) % 5 === 2 && y > 2) row += fold;
      else row += 'm';
    }
    rows.push(row);
  }
  return rows;
}

// ------------------------------------------------------------ outfit art
// generated for any torso width w (14 rows); '.' = transparent
type Grid = string[][];
const grid = (w: number, h: number, ch: string): Grid => Array.from({ length: h }, () => Array<string>(w).fill(ch));
const put = (g: Grid, x: number, y: number, ch: string) => { if (g[y] && x >= 0 && x < g[y].length) g[y][x] = ch; };
const hline = (g: Grid, x0: number, x1: number, y: number, ch: string) => { for (let x = x0; x <= x1; x++) put(g, x, y, ch); };
const vline = (g: Grid, x: number, y0: number, y1: number, ch: string) => { for (let y = y0; y <= y1; y++) put(g, x, y, ch); };
const toRows = (g: Grid) => g.map((r) => r.join(''));
const TH = 14;

const sixPack = (w: number) => {
  const g = grid(w, TH, 's');
  const c = Math.floor(w / 2);
  hline(g, 1, c - 2, 3, 'd'); hline(g, c + 1, w - 2, 3, 'd'); // pecs
  vline(g, c - 1, 5, 11, 'd');
  for (const y of [6, 8, 10]) { hline(g, c - 3, c - 2, y, 'd'); hline(g, c, c + 1, y, 'd'); }
  put(g, c - 1, 12, 'd'); // belly button
  return toRows(g);
};
const knight = (w: number) => {
  const g = grid(w, TH, 'w');
  vline(g, 0, 0, TH - 1, 'm'); vline(g, w - 1, 0, TH - 1, 'm');
  const c = Math.floor(w / 2);
  vline(g, c - 1, 2, 10, 'k'); vline(g, c, 2, 10, 'k');
  hline(g, c - 4, c + 3, 5, 'k'); hline(g, c - 4, c + 3, 6, 'k');
  hline(g, 0, w - 1, 12, 'b'); put(g, c, 12, 'y');
  return toRows(g);
};
const fastFood = (w: number) => {
  const g = grid(w, TH, 'r');
  const c = Math.floor(w / 2);
  hline(g, 0, w - 1, 0, 'y'); hline(g, c - 2, c + 1, 1, 'y'); hline(g, c - 1, c, 2, 'y'); // collar
  hline(g, 1, 4, 4, 'w'); hline(g, 1, 4, 5, 'w'); hline(g, 2, 3, 5, 'k'); // name tag
  hline(g, 0, w - 1, 11, 'y'); // apron string
  return toRows(g);
};
const pastor = (w: number) => {
  const g = grid(w, TH, 'k');
  const c = Math.floor(w / 2);
  hline(g, c - 1, c, 0, 'w'); hline(g, c - 1, c, 1, 'w'); // clerical collar
  vline(g, c - 1, 5, 9, 'y'); hline(g, c - 2, c, 6, 'y'); // little cross
  hline(g, 0, w - 1, 11, 'g');
  return toRows(g);
};
/** Straitjacket: w includes the 3 wrap columns on each side (arms bound to the body). */
const straitjacket = (w: number) => {
  const g = grid(w, TH, 'c');
  for (const [x, y] of [[0, 0], [1, 0], [w - 1, 0], [w - 2, 0], [0, TH - 1], [w - 1, TH - 1]]) put(g, x, y, '.');
  // crossed sleeves over the chest
  for (let i = 0; i < w - 6; i++) { put(g, 3 + i, 5 + Math.floor((i * 4) / (w - 6)), 'a'); put(g, w - 4 - i, 5 + Math.floor((i * 4) / (w - 6)), 'a'); }
  vline(g, 2, 2, 11, 'a'); vline(g, w - 3, 2, 11, 'a');
  for (const y of [3, 10]) { hline(g, 0, w - 1, y, 'b'); put(g, Math.floor(w / 2), y, 'y'); }
  return toRows(g);
};

// back sides of the outfits (seen from behind: spine, apron bow, straps …)
const sixPackBack = (w: number) => {
  const g = grid(w, TH, 's');
  const c = Math.floor(w / 2);
  vline(g, c - 1, 2, 12, 'd'); // spine
  hline(g, 1, Math.max(1, c - 3), 3, 'd'); hline(g, Math.min(w - 2, c + 2), w - 2, 3, 'd'); // shoulder blades
  put(g, 1, 4, 'd'); put(g, w - 2, 4, 'd');
  return toRows(g);
};
const knightBack = (w: number) => {
  const g = grid(w, TH, 'w');
  vline(g, 0, 0, TH - 1, 'm'); vline(g, w - 1, 0, TH - 1, 'm');
  const c = Math.floor(w / 2);
  // the cross of the order is on the back as well, the belt without buckle
  vline(g, c - 1, 2, 10, 'k'); vline(g, c, 2, 10, 'k');
  hline(g, c - 4, c + 3, 5, 'k'); hline(g, c - 4, c + 3, 6, 'k');
  hline(g, 0, w - 1, 12, 'b');
  return toRows(g);
};
const fastFoodBack = (w: number) => {
  const g = grid(w, TH, 'r');
  const c = Math.floor(w / 2);
  hline(g, 0, w - 1, 0, 'y'); // collar
  hline(g, 0, w - 1, 11, 'y'); // apron string with a bow
  hline(g, c - 2, c + 1, 10, 'y'); hline(g, c - 2, c + 1, 12, 'y'); put(g, c - 1, 13, 'y'); put(g, c, 13, 'y');
  return toRows(g);
};
const pastorBack = (w: number) => {
  const g = grid(w, TH, 'k');
  const c = Math.floor(w / 2);
  hline(g, c - 2, c + 1, 0, 'w'); // the collar goes round
  hline(g, 0, w - 1, 11, 'g');
  return toRows(g);
};
/** The straitjacket is buckled up on the back. */
const straitjacketBack = (w: number) => {
  const g = grid(w, TH, 'c');
  for (const [x, y] of [[0, 0], [1, 0], [w - 1, 0], [w - 2, 0], [0, TH - 1], [w - 1, TH - 1]]) put(g, x, y, '.');
  vline(g, 2, 2, 11, 'a'); vline(g, w - 3, 2, 11, 'a');
  const c = Math.floor(w / 2);
  vline(g, c - 1, 1, 12, 'a');
  for (const y of [3, 6, 10]) { hline(g, 0, w - 1, y, 'b'); put(g, c, y, 'y'); }
  return toRows(g);
};

/** The back of a cape: the same cut, plus what is painted on the back. */
const capeBack = (rows: string[], paint: (g: Grid) => void): string[] => {
  const g = rows.map((r) => [...r]);
  paint(g);
  return toRows(g);
};

/** The pot helm from behind: no visor slit, no breathing holes – rivets and a seam. */
const KNIGHT_HELM_BACK = Array.from({ length: 21 }, (_, y) => {
  if (y === 0 || y === 20) return '.ssssssssssssssssss.';
  if (y === 7) return 'sLsLsLsLsLsLsLsLsLss';
  return y > 1 && y < 19 ? 'ssssssssssLsssssssLs' : 'ssssssssssssssssssss';
});

// ------------------------------------------------------------- hairstyle art
// Hair is drawn over the head (under glasses and hats). A hair grid is `w` wide and centred on
// the 20 px head; `above` rows stick out above the head, the rest covers the head from its top
// row on. The face (eyes from head row 6) stays free – only fringes and the sides cover the head.

/** Fills an ellipse. */
const ellipse = (g: Grid, cx: number, cy: number, rx: number, ry: number, ch: string) => {
  for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++) {
    if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) put(g, x, y, ch);
  }
};
/** Clears the face: head rows `from`…`to`, `inset` pixels in from the head's sides. */
const clearFace = (g: Grid, above: number, from: number, inset = 2, to = 99) => {
  const h0 = (g[0].length - 20) / 2;
  for (let y = above + from; y < Math.min(g.length, above + to + 1); y++) hline(g, h0 + inset, h0 + 19 - inset, y, '.');
};
/** A pointed spike with its tip at (x, y) and the given height. */
const spike = (g: Grid, x: number, y: number, hgt: number, ch: string) => {
  for (let i = 0; i <= hgt; i++) hline(g, x - Math.floor(i / 2.5), x + Math.floor(i / 2.5), y + i, ch);
};
/**
 * Hair item art: rows from a painter on a w × (above + rows) grid; sink = rows over the head.
 * The painter runs twice: front (`back` false, the face stays free) and back (`back` true: the
 * hair covers the back of the head). The back grid is mirrored afterwards, so the painter draws
 * both as if seen from the front.
 */
const hair = (w: number, above: number, rows: number, paint: (g: Grid, back: boolean) => void) => {
  const front = grid(w, above + rows, '.');
  paint(front, false);
  const back = grid(w, above + rows, '.');
  paint(back, true);
  return { rows: toRows(front), back: mirrorRows(toRows(back)), sink: rows };
};
/** Covers the back of the head: head rows `from`…`to` (the hair grid is centred on the head). */
const coverHead = (g: Grid, above: number, ch: string, from = 0, to = 99, inset = 0) => {
  const h0 = (g[0].length - 20) / 2;
  for (let y = above + from; y < Math.min(g.length, above + to + 1); y++) hline(g, h0 + inset, h0 + 19 - inset, y, ch);
};

const AFRO = hair(26, 6, 12, (g, back) => {
  ellipse(g, 13, 8, 13, 9.5, 'a');
  if (!back) clearFace(g, 6, 3, 2);
  for (const [x, y] of [[6, 3], [11, 1], [17, 2], [21, 6], [4, 8], [9, 5], [15, 4]]) put(g, x, y, 'b');
  if (back) for (const [x, y] of [[8, 11], [13, 13], [18, 10], [11, 16], [16, 15]]) put(g, x, y, 'b');
});
const SPIKES = hair(28, 7, 6, (g, back) => {
  hline(g, 3, 24, 7, 'y'); hline(g, 3, 24, 8, 'y'); hline(g, 4, 23, 9, 'y');
  for (const [x, top] of [[4, 2], [7, 0], [11, 1], [14, 0], [17, 1], [21, 0], [24, 2]]) spike(g, x, top, 7 - top, 'y');
  for (const [x, top] of [[1, 6], [26, 6]]) spike(g, x, top, 4, 'y');
  // fringe: two strands over the forehead – from behind the hair covers the head
  if (back) coverHead(g, 7, 'y', 0, 5);
  else for (const x of [8, 12, 15, 19]) spike(g, x, 9, 3, 'y');
  for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++) if (g[y][x] === 'y' && (g[y][x - 1] ?? '.') === '.') g[y][x] = 'o';
  if (back) for (const x of [6, 10, 14, 18, 22]) put(g, x, 12, 'o');
});
const MOHAWK = hair(24, 7, 4, (g, back) => {
  for (let y = 0; y < 10; y++) hline(g, y < 2 ? 10 : 9, y < 2 ? 13 : 14, y, 'k');
  hline(g, 10, 13, 0, 'g');
  for (let y = 7; y < 11; y++) { put(g, 2, y, 's'); put(g, 21, y, 's'); }
  // stubble on the back of the head
  if (back) for (let x = 4; x < 20; x += 2) if (x < 9 || x > 14) put(g, x, 10, 's');
});
const SIDE_PART = hair(22, 2, 7, (g, back) => {
  ellipse(g, 11, 5, 11, 6, 'k');
  if (back) {
    coverHead(g, 2, 'k', 0, 6);
    vline(g, 7, 1, 3, 'p');
    for (const x of [5, 10, 15]) put(g, x, 8, 'p');
    return;
  }
  clearFace(g, 2, 4, 1);
  // the part on the left, the hair combed over to the right
  vline(g, 7, 1, 3, 'p');
  hline(g, 8, 18, 5, 'k'); hline(g, 12, 18, 6, 'k');
});
const LONG = hair(24, 2, 22, (g, back) => {
  ellipse(g, 12, 5, 12, 6, 'b');
  for (let y = 5; y < 24; y++) { hline(g, 0, 3, y, 'b'); hline(g, 20, 23, y, 'b'); }
  if (back) {
    // the mane hangs down over the back of the head and the neck
    coverHead(g, 2, 'b', 0, 21);
    for (let x = 2; x < 23; x += 4) for (let y = 8; y < 24; y += 2) put(g, x, y, 'l');
  } else {
    clearFace(g, 2, 4, 2);
    for (let y = 8; y < 24; y += 3) { put(g, 1, y, 'l'); put(g, 22, y, 'l'); }
  }
  put(g, 0, 23, '.'); put(g, 23, 23, '.');
});
const BUN = hair(22, 6, 6, (g, back) => {
  ellipse(g, 11, 3, 4.5, 3.2, 'k');
  ellipse(g, 11, 9, 11, 5, 'k');
  hline(g, 8, 13, 5, 'r');
  if (back) coverHead(g, 6, 'k', 0, 5);
  else clearFace(g, 6, 3, 1);
});
const HAIR_RING = hair(24, 0, 12, (g, back) => {
  for (let y = 4; y < 11; y++) { hline(g, 1, 3, y, 'g'); hline(g, 20, 22, y, 'g'); }
  // the wreath goes round the back of the head, the top stays bald
  if (back) for (let y = 6; y < 11; y++) hline(g, 3, 20, y, 'g');
  else for (const x of [8, 11, 14]) { put(g, x, 0, 'g'); put(g, x + 1, 1, 'g'); }
});
const BOWL = hair(24, 2, 10, (g, back) => {
  ellipse(g, 12, 6, 12, 8, 'k');
  if (back) for (let y = 8; y < 12; y++) hline(g, 0, 23, y, 'k');
  else for (let y = 0; y < g.length; y++) if (y > 2 + 5) hline(g, 4, 19, y, '.');
  for (let y = 8; y < 12; y++) { hline(g, 0, 3, y, 'k'); hline(g, 20, 23, y, 'k'); }
  for (let x = 3; x < 21; x += 3) put(g, x, back ? 11 : 7, 'h');
});
const QUIFF = hair(22, 7, 8, (g, back) => {
  ellipse(g, 13, 4, 9, 4.5, 'k');
  ellipse(g, 11, 9, 11, 4, 'k');
  for (let y = 9; y < 15; y++) { hline(g, 1, 2, y, 'k'); hline(g, 19, 20, y, 'k'); }
  if (back) {
    coverHead(g, 7, 'k', 0, 7);
    // a duck tail at the neck
    for (const x of [6, 10, 14]) put(g, x, 14, 'h');
    return;
  }
  clearFace(g, 7, 3, 3);
  hline(g, 9, 16, 2, 'h'); hline(g, 8, 12, 3, 'h');
});
const CURLS = hair(24, 4, 9, (g, back) => {
  for (const [x, y] of [[4, 4], [8, 2], [12, 1.5], [16, 2], [20, 4], [2, 8], [22, 8], [2, 11], [22, 11], [12, 5]]) ellipse(g, x, y, 3.2, 3, 'r');
  if (back) for (const [x, y] of [[7, 7], [12, 8], [17, 7], [5, 11], [10, 11], [14, 11], [19, 11]]) ellipse(g, x, y, 3.2, 3, 'r');
  else clearFace(g, 4, 3, 2);
  for (const [x, y] of [[4, 4], [12, 2], [20, 4], [8, 2], [16, 2]]) put(g, x, y, 'o');
  if (back) for (const [x, y] of [[7, 7], [17, 7], [12, 11]]) put(g, x, y, 'o');
});
const PIGTAILS = hair(30, 2, 14, (g, back) => {
  ellipse(g, 15, 5, 11, 6, 'b');
  if (back) {
    coverHead(g, 2, 'b', 0, 13);
    vline(g, 15, 1, 15, 'd'); // the parting
  } else {
    clearFace(g, 2, 4, 2);
    hline(g, 11, 19, 5, 'b');
  }
  for (const side of [0, 1]) {
    const x0 = side ? 25 : 0;
    for (let y = 8; y < 16; y++) hline(g, x0 + (y % 2), x0 + 4 - (y % 2 ? 0 : 1), y, 'b');
    hline(g, x0 + 1, x0 + 3, 8, 'r');
  }
});
const LIBERTY = hair(24, 7, 4, (g, back) => {
  ellipse(g, 12, 9, 10, 3, 'g');
  for (const x of [4, 8, 12, 16, 20]) spike(g, x, 0, 7, 'g');
  for (const x of [4, 8, 12, 16, 20]) put(g, x, 0, 'l');
  if (back) coverHead(g, 7, 'g', 0, 3, 1);
  else clearFace(g, 7, 3, 2);
});
const DREADS = hair(24, 3, 20, (g, back) => {
  ellipse(g, 12, 5, 12, 6, 'k');
  if (back) {
    // dreadlocks all round
    for (let x = 0; x < 24; x += 2) for (let y = 6; y < 23; y++) put(g, x, y, y % 4 === x % 4 ? 'm' : 'k');
    for (let x = 1; x < 24; x += 2) for (let y = 6; y < 22; y++) put(g, x, y, 'k');
    for (const x of [4, 10, 16, 22]) put(g, x, 17 + (x % 3), 'y');
  } else clearFace(g, 3, 4, 2);
  for (const x of [0, 2, 21, 23]) for (let y = 6; y < 23; y++) put(g, x, y, y % 4 === 0 ? 'm' : 'k');
  for (const x of [0, 2, 21, 23]) put(g, x, 15 + (x % 3), 'y');
});
const MULLET = hair(24, 2, 21, (g, back) => {
  ellipse(g, 12, 5, 11, 5, 'k');
  for (let y = 6; y < 23; y++) { hline(g, 0, 3, y, 'k'); hline(g, 20, 23, y, 'k'); }
  // business in the front, party in the back
  if (back) {
    for (let y = 6; y < 23; y++) hline(g, 1, 22, y, 'k');
    return;
  }
  for (let y = 6; y < 23; y++) { if (y < 9) continue; hline(g, 2, 3, y, '.'); hline(g, 20, 21, y, '.'); }
  clearFace(g, 2, 3, 2);
});

/** Built-in items; price and unlock are filled in below. */
const ITEMS: (Omit<Item, 'price' | 'unlock'> & Partial<Pick<Item, 'price' | 'unlock'>>)[] = [
  // ------------------------------------------------------------------ hats
  {
    id: 'hat-party', slot: 'hat', name: 'Partyhut', sink: 2,
    art: {
      rows: ['.....w.....', '....yyy....', '....ppp....', '...yyyyy...', '...ppppp...', '..yyyyyyy..', '..ppppppp..', '.yyyyyyyyy.', '.ppppppppp.', 'yyyyyyyyyyy'],
      colors: { w: '#ffffff', y: '#ffd23f', p: '#ff4f9a' },
    },
    back: { rows: ['.....w.....', '....yyy....', '....ppp....', '...yyyyy...', '...ppppp...', '..yyyyyyy..', '..ppppppp..', '.yyyyyyyyy.', '.ppppppppp.', 'yyyyyyyyyyy'], colors: { w: '#ffffff', y: '#ffd23f', p: '#ff4f9a' } },
  },
  {
    id: 'hat-top', slot: 'hat', name: 'Zylinder', sink: 1,
    art: {
      rows: ['..kgkkkkkkkk..', '..kgkkkkkkkk..', '..kgkkkkkkkk..', '..kgkkkkkkkk..', '..kgkkkkkkkk..', '..rrrrrrrrrr..', '..kkkkkkkkkk..', 'kkkkkkkkkkkkkk', 'kkkkkkkkkkkkkk'],
      colors: { k: '#22202e', g: '#4a4760', r: '#ff4057' },
    },
    back: { rows: mirrorRows(['..kgkkkkkkkk..', '..kgkkkkkkkk..', '..kgkkkkkkkk..', '..kgkkkkkkkk..', '..kgkkkkkkkk..', '..rrrrrrrrrr..', '..kkkkkkkkkk..', 'kkkkkkkkkkkkkk', 'kkkkkkkkkkkkkk']), colors: { k: '#22202e', g: '#4a4760', r: '#ff4057' } },
  },
  {
    id: 'hat-cowboy', slot: 'hat', name: 'Cowboyhut', sink: 2,
    art: {
      rows: ['........bbbbbbbb........', '.......bbbbbbbbbb.......', '.......bbbbbbbbbb.......', '.......dddddddddd.......', 'b.....bbbbbbbbbbbb.....b', 'bb..bbbbbbbbbbbbbbbb..bb', '.bbbbbbbbbbbbbbbbbbbbbb.', '..bbbbbbbbbbbbbbbbbbbb..'],
      colors: { b: '#a86b32', d: '#5e3a17' },
    },
    back: { rows: ['........bbbbbbbb........', '.......bbbbbbbbbb.......', '.......bbbbbbbbbb.......', '.......dddddddddd.......', 'b.....bbbbbbbbbbbb.....b', 'bb..bbbbbbbbbbbbbbbb..bb', '.bbbbbbbbbbbbbbbbbbbbbb.', '..bbbbbbbbbbbbbbbbbbbb..'], colors: { b: '#a86b32', d: '#5e3a17' } },
  },
  {
    id: 'hat-viking', slot: 'hat', name: 'Wikingerhelm', sink: 3,
    art: {
      rows: ['w......................w', 'ww....................ww', '.ww.....ssssssss.....ww.', '..ww..ssssssssssss..ww..', '...wwssssssssssssssww...', '....ssssssssssssssss....', '....gggggggggggggggg....'],
      colors: { w: '#f4f0ff', s: '#a8a8b8', g: '#d8a03a' },
    },
    back: { rows: ['w......................w', 'ww....................ww', '.ww.....ssssssss.....ww.', '..ww..ssssssssssss..ww..', '...wwssssssssssssssww...', '....ssssssssssssssss....', '....gggggggggggggggg....'], colors: { w: '#f4f0ff', s: '#a8a8b8', g: '#d8a03a' } },
  },
  {
    id: 'hat-wizard', slot: 'hat', name: 'Zauberhut', sink: 3,
    art: {
      rows: ['.........u......', '........uu......', '.......uuu......', '......uuuuu.....', '......uuyuu.....', '.....uyyyuu.....', '.....uuyuuuu....', '....uuuuuuuu....', '...uuuuuuuuuu...', 'yyyyyyyyyyyyyyyy', '.uuuuuuuuuuuuuu.'],
      colors: { u: '#4a3aa8', y: '#ffd23f' },
    },
    back: { rows: mirrorRows(['.........u......', '........uu......', '.......uuu......', '......uuuuu.....', '......uuuuu.....', '.....uuuuuu.....', '.....uuuuuuu....', '....uuuuuuuu....', '...uuuuuuuuuu...', 'yyyyyyyyyyyyyyyy', '.uuuuuuuuuuuuuu.']), colors: { u: '#4a3aa8', y: '#ffd23f' } },
  },
  {
    // the reward for the first game
    id: 'hat-propeller', slot: 'hat', name: 'Propellermütze', sink: 2, unlock: { achievement: 'core:first_game' },
    art: {
      rows: ['...kkkkkkkk...', '......kk......', '....rryybb....', '...rrryybbb...', '..rrrryybbbb..', '.rrrrryybbbbb.', 'gggggggggggggg'],
      colors: { k: '#c3c3c3', r: '#ff4057', y: '#ffd23f', b: '#4a8cff', g: '#6fdc4a' },
    },
    back: { rows: mirrorRows(['...kkkkkkkk...', '......kk......', '....rryybb....', '...rrryybbb...', '..rrrryybbbb..', '.rrrrryybbbbb.', 'gggggggggggggg']), colors: { k: '#c3c3c3', r: '#ff4057', y: '#ffd23f', b: '#4a8cff', g: '#6fdc4a' } },
  },
  {
    id: 'hat-chef', slot: 'hat', name: 'Kochmütze', sink: 2,
    art: {
      rows: ['...ww..ww.....', '..wwwwwwwwww..', '.wwwwwwwwwwww.', '.wwwwwwwwwwww.', '..wwwwwwwwww..', '..wwwwwwwwww..', '..wwwwwwwwww..', '..ssssssssss..', '..wwwwwwwwww..'],
      colors: { w: '#ffffff', s: '#c3c3c3' },
    },
    back: { rows: ['.....ww..ww...', '..wwwwwwwwww..', '.wwwwwwwwwwww.', '.wwwwwwwwwwww.', '..wwwwwwwwww..', '..wwwwwwwwww..', '..wwwwwwwwww..', '..ssssssssss..', '..wwwwwwwwww..'], colors: { w: '#ffffff', s: '#c3c3c3' } },
  },
  {
    // pot helm of the knight – covers the whole face
    id: 'hat-knight', slot: 'hat', name: 'Topfhelm', sink: 20,
    art: {
      rows: [
        '.ssssssssssssssssss.', 'ssssssssssssssssssss', 'sLssssssssssssssssss', 'sLssssssssssssssssss', 'sLssssssssssssssssss',
        'sLssssssssssssssssss', 'sLssssssssssssssssss', 'kkkkkkkkkkkkkkkkkkkk', 'sLssssssskkssssssssss'.slice(0, 20), 'sLssssssskksssssssss',
        'sLssssssskksssssssss', 'sLskkkkkkkkkkkkkksss', 'sLssssssskksssssssss', 'sLssksksskksksksssss', 'sLssssssskksssssssss',
        'sLssksksskksksksssss', 'sLssssssskksssssssss', 'sLssssssssssssssssss', 'sLssssssssssssssssss', 'ssssssssssssssssssss',
        '.ssssssssssssssssss.',
      ],
      colors: { s: '#a8a8b8', L: '#d8d8e4', k: '#151320' },
    },
    back: { rows: KNIGHT_HELM_BACK, colors: { s: '#a8a8b8', L: '#d8d8e4' } },
  },
  {
    id: 'hat-fastfood', slot: 'hat', name: 'Burgerbuden-Kappe', sink: 4,
    art: {
      rows: ['....rrrrrrrrrrrr....', '...rrrrrrrrrrrrrr...', '..rrrryyyyyyyyrrrr..', '..rrrrrrrrrrrrrrrr..', '..rrrrrrrrrrrrrrrr..', 'rrrrrrrrrrrrrrrrrrrr', 'yyyyyyyy............'],
      colors: { r: '#d8232a', y: '#ffc72c' },
    },
    back: { rows: ['....rrrrrrrrrrrr....', '...rrrrrrrrrrrrrr...', '..rrrrrrrrrrrrrrrr..', '..rrrrrrrrrrrrrrrr..', '..rrrrrr....rrrrrr..', 'rrrrrrryyyyyyrrrrrrr', '....................'], colors: { r: '#d8232a', y: '#ffc72c' } },
  },
  {
    id: 'hat-santa', slot: 'hat', name: 'Weihnachtsmütze', sink: 2,
    art: {
      rows: ['............ww..', '..........rrww..', '........rrrr....', '......rrrrrr....', '....rrrrrrrr....', '...rrrrrrrrrr...', '..rrrrrrrrrrrr..', 'wwwwwwwwwwwwwwww', 'wwwwwwwwwwwwwwww'],
      colors: { r: '#e8323c', w: '#ffffff' },
    },
    back: { rows: mirrorRows(['............ww..', '..........rrww..', '........rrrr....', '......rrrrrr....', '....rrrrrrrr....', '...rrrrrrrrrr...', '..rrrrrrrrrrrr..', 'wwwwwwwwwwwwwwww', 'wwwwwwwwwwwwwwww']), colors: { r: '#e8323c', w: '#ffffff' } },
  },
  // --------------------------------------------------------------- glasses
  {
    id: 'glasses-sun', slot: 'glasses', name: 'Sonnenbrille', y: 7,
    art: { rows: ['.kkkkkk.kkkkkk', 'kkgkkkkkkgkkkk', '.kkkkkk.kkkkkk', '..kkkk...kkkk.'], colors: { k: '#151320', g: '#6a6a8a' } },
    back: null,
  },
  {
    id: 'glasses-nerd', slot: 'glasses', name: 'Hornbrille', y: 7,
    art: { rows: ['.kkkkkk.kkkkkk', 'kk....kkk....k', '.k....k.k....k', '.kkkkkk.kkkkkk'], colors: { k: '#3a2410' } },
    back: null,
  },
  {
    id: 'glasses-heart', slot: 'glasses', name: 'Herzbrille', y: 7,
    art: { rows: ['.pp.pp..pp.pp.', '.pppppkkppppp.', '..ppp....ppp..', '...p......p...'], colors: { p: '#ff4f9a', k: '#7a1d48' } },
    back: null,
  },
  {
    id: 'glasses-monocle', slot: 'glasses', name: 'Monokel', y: 7,
    art: { rows: ['........yyyy..', '.......y....y.', '.......y....y.', '........yyyy..', '.........y....'], colors: { y: '#ffd23f' } },
    back: null,
  },
  {
    id: 'glasses-3d', slot: 'glasses', name: '3D-Brille', y: 7,
    art: { rows: ['wwwwwwwwwwwwww', 'wrrrrrwwbbbbbw', 'wrrrrrwwbbbbbw', 'wwwwwwwwwwwwww'], colors: { w: '#f4f0ff', r: '#ff4057', b: '#3ee0d0' } },
    back: null,
  },
  {
    // night-vision goggles: two dark housings on a head strap, glowing green lenses
    id: 'glasses-nightvision', slot: 'glasses', name: 'Nachtsichtbrille', y: 7,
    art: {
      rows: ['..mmmmmm..mmmmmm..', 'ssmgGWgmkkmgGWgmss', 'ssmgGGgmkkmgGGgmss', '..mmmmmm..mmmmmm..'],
      colors: { s: '#26262c', m: '#3c4148', k: '#1a1c20', g: '#2f8f3a', G: '#7dff6a', W: '#e6ffe0' },
    },
    back: { rows: ['..................', 'ssssssssssssssssss', 'ssssssssssssssssss', '..................'], colors: { s: '#26262c' } },
  },
  // ------------------------------------------------------------- hairstyles
  { id: 'hair-afro', slot: 'hair', name: 'Afro', sink: AFRO.sink, art: { rows: AFRO.rows, colors: { a: '#3b2416', b: '#5a3a24' } }, back: { rows: AFRO.back, colors: { a: '#3b2416', b: '#5a3a24' } } },
  { id: 'hair-spikes', slot: 'hair', name: 'Goldene Stachelfrisur', sink: SPIKES.sink, art: { rows: SPIKES.rows, colors: { y: '#ffe14a', o: '#e8a915' } }, back: { rows: SPIKES.back, colors: { y: '#ffe14a', o: '#e8a915' } } },
  { id: 'hair-mohawk', slot: 'hair', name: 'Irokese', sink: MOHAWK.sink, art: { rows: MOHAWK.rows, colors: { k: '#1d1720', g: '#4a3f52', s: '#5c5160' } }, back: { rows: MOHAWK.back, colors: { k: '#1d1720', g: '#4a3f52', s: '#5c5160' } } },
  { id: 'hair-sidepart', slot: 'hair', name: 'Seitenscheitel', sink: SIDE_PART.sink, art: { rows: SIDE_PART.rows, colors: { k: '#2b1d14', p: '#5a3a24' } }, back: { rows: SIDE_PART.back, colors: { k: '#2b1d14', p: '#5a3a24' } } },
  { id: 'hair-long', slot: 'hair', name: 'Lange Mähne', sink: LONG.sink, art: { rows: LONG.rows, colors: { b: '#f2cf63', l: '#d8ad3c' } }, back: { rows: LONG.back, colors: { b: '#f2cf63', l: '#d8ad3c' } } },
  { id: 'hair-bun', slot: 'hair', name: 'Dutt', sink: BUN.sink, art: { rows: BUN.rows, colors: { k: '#4a2a1a', r: '#ff4f9a' } }, back: { rows: BUN.back, colors: { k: '#4a2a1a', r: '#ff4f9a' } } },
  { id: 'hair-ring', slot: 'hair', name: 'Haarkranz', sink: HAIR_RING.sink, art: { rows: HAIR_RING.rows, colors: { g: '#b8b4bf' } }, back: { rows: HAIR_RING.back, colors: { g: '#b8b4bf' } } },
  { id: 'hair-bowl', slot: 'hair', name: 'Pilzkopf', sink: BOWL.sink, art: { rows: BOWL.rows, colors: { k: '#3a2a20', h: '#5a4434' } }, back: { rows: BOWL.back, colors: { k: '#3a2a20', h: '#5a4434' } } },
  { id: 'hair-quiff', slot: 'hair', name: 'Rock-’n’-Roll-Tolle', sink: QUIFF.sink, art: { rows: QUIFF.rows, colors: { k: '#15121c', h: '#3c3a5a' } }, back: { rows: QUIFF.back, colors: { k: '#15121c', h: '#3c3a5a' } } },
  { id: 'hair-curls', slot: 'hair', name: 'Feuerrote Locken', sink: CURLS.sink, art: { rows: CURLS.rows, colors: { r: '#e0482c', o: '#ff8a4a' } }, back: { rows: CURLS.back, colors: { r: '#e0482c', o: '#ff8a4a' } } },
  { id: 'hair-pigtails', slot: 'hair', name: 'Zöpfe', sink: PIGTAILS.sink, art: { rows: PIGTAILS.rows, colors: { b: '#c8602a', r: '#3ea0ff' } }, back: { rows: PIGTAILS.back, colors: { b: '#c8602a', r: '#3ea0ff', d: '#a04a1c' } } },
  { id: 'hair-liberty', slot: 'hair', name: 'Punk-Stacheln', sink: LIBERTY.sink, art: { rows: LIBERTY.rows, colors: { g: '#3ed05a', l: '#c6ff7a' } }, back: { rows: LIBERTY.back, colors: { g: '#3ed05a', l: '#c6ff7a' } } },
  { id: 'hair-dreads', slot: 'hair', name: 'Rastas', sink: DREADS.sink, art: { rows: DREADS.rows, colors: { k: '#3a2414', m: '#5a3a20', y: '#ffd23f' } }, back: { rows: DREADS.back, colors: { k: '#3a2414', m: '#5a3a20', y: '#ffd23f' } } },
  { id: 'hair-mullet', slot: 'hair', name: 'Vokuhila', sink: MULLET.sink, art: { rows: MULLET.rows, colors: { k: '#6a4426' } }, back: { rows: MULLET.back, colors: { k: '#6a4426' } } },
  // ------------------------------------------------------------------ more hats
  {
    // floats above the head (negative sink)
    id: 'hat-halo', slot: 'hat', name: 'Heiligenschein', sink: -2,
    art: { rows: ['...wyyyyyyw...', '.yy........yy.', '...wyyyyyyw...'], colors: { y: '#ffe866', w: '#fff8c8' } },
    back: { rows: ['...wyyyyyyw...', '.yy........yy.', '...wyyyyyyw...'], colors: { y: '#ffe866', w: '#fff8c8' } },
  },
  {
    id: 'hat-devil', slot: 'hat', name: 'Teufelshörner', sink: 2,
    art: { rows: ['r................r', 'rr..............rr', '.rr............rr.', '.rrd..........drr.', '..rrd........drr..'], colors: { r: '#e8323c', d: '#9a1520' } },
    back: { rows: ['r................r', 'rr..............rr', '.rr............rr.', '.rrd..........drr.', '..rrd........drr..'], colors: { r: '#e8323c', d: '#9a1520' } },
  },
  {
    id: 'hat-unicorn', slot: 'hat', name: 'Einhorn-Horn', sink: 1,
    art: { rows: ['...y...', '...w...', '..yw...', '..wwy..', '..yww..', '.wwyw..', '.yywww.', 'pppyppp'], colors: { y: '#ffd23f', w: '#fff6d8', p: '#ff7ac8' } },
    back: { rows: mirrorRows(['...y...', '...w...', '..yw...', '..wwy..', '..yww..', '.wwyw..', '.yywww.', 'pppyppp']), colors: { y: '#ffd23f', w: '#fff6d8', p: '#ff7ac8' } },
  },
  // ----------------------------------------------------------------- capes
  { id: 'cape-hero', slot: 'cape', name: 'Heldenumhang', y: -1, art: { rows: capeRows(26, 23), colors: { m: '#d01c3a', f: '#a3122a' } }, back: { rows: capeBack(capeRows(26, 23), (g) => { for (const [x, y] of [[13, 3], [12, 4], [13, 4], [11, 5], [12, 5], [13, 6], [14, 6], [13, 7], [12, 8]]) put(g, x, y, 'y'); }), colors: { m: '#d01c3a', f: '#a3122a', y: '#ffd23f' } } },
  { id: 'cape-royal', slot: 'cape', name: 'Königsmantel', y: -1, art: { rows: capeRows(26, 24, 'f', 'w'), colors: { m: '#7b2fbf', f: '#5a1f8f', w: '#f4f0ff' } }, back: { rows: capeBack(capeRows(26, 24, 'f', 'w'), (g) => { hline(g, 7, 18, 0, 'w'); hline(g, 7, 18, 1, 'w'); for (const x of [9, 13, 17]) put(g, x, 1, 'k'); }), colors: { m: '#7b2fbf', f: '#5a1f8f', w: '#f4f0ff', k: '#151320' } } },
  { id: 'cape-vampire', slot: 'cape', name: 'Vampirumhang', y: -2, art: { rows: capeRows(26, 24, 'r'), colors: { m: '#151320', f: '#151320', r: '#b3122a' } }, back: { rows: capeBack(capeRows(26, 24, 'r'), (g) => { hline(g, 5, 20, 0, 'r'); hline(g, 6, 19, 1, 'r'); }), colors: { m: '#151320', f: '#151320', r: '#b3122a' } } },
  { id: 'cape-team', slot: 'cape', name: 'Fanschal-Umhang', y: -1, art: { rows: capeRows(24, 22, 'D'), colors: { m: 'C' } }, back: { rows: capeBack(capeRows(24, 22, 'D'), (g) => { vline(g, 9, 5, 13, 'w'); put(g, 8, 6, 'w'); for (const y of [5, 13]) hline(g, 12, 15, y, 'w'); vline(g, 12, 5, 13, 'w'); vline(g, 15, 5, 13, 'w'); }), colors: { m: 'C', w: '#ffffff' } } },
  // ---------------------------------------------------------------- outfits
  {
    id: 'outfit-sixpack', slot: 'outfit', name: 'Fake-Sixpack', arms: '#f2c79b',
    art: { torso: sixPack, colors: { s: '#f2c79b', d: '#c08a5a' } },
    back: { torso: sixPackBack, colors: { s: '#f2c79b', d: '#c08a5a' } },
  },
  {
    id: 'outfit-knight', slot: 'outfit', name: 'Ordensritter-Rüstung', arms: '#a8a8b8', legs: '#7a7a8a',
    art: { torso: knight, colors: { w: '#f4f0ff', m: '#a8a8b8', k: '#151320', b: '#5e3a17', y: '#ffd23f' } },
    back: { torso: knightBack, colors: { w: '#f4f0ff', m: '#a8a8b8', k: '#151320', b: '#5e3a17' } },
  },
  {
    id: 'outfit-fastfood', slot: 'outfit', name: 'Burgerbuden-Uniform', arms: '#d8232a', legs: '#2a2a3a',
    art: { torso: fastFood, colors: { r: '#d8232a', y: '#ffc72c', w: '#ffffff', k: '#22202e' } },
    back: { torso: fastFoodBack, colors: { r: '#d8232a', y: '#ffc72c' } },
  },
  {
    id: 'outfit-pastor', slot: 'outfit', name: 'Pfarrer-Gewand', arms: '#151320', legs: '#151320',
    art: { torso: pastor, colors: { k: '#151320', w: '#ffffff', y: '#ffd23f', g: '#2a2738' } },
    back: { torso: pastorBack, colors: { k: '#151320', w: '#ffffff', g: '#2a2738' } },
  },
  {
    id: 'outfit-straitjacket', slot: 'outfit', name: 'Zwangsjacke', noArms: true, wrap: 3, legs: '#5a5a66',
    art: { torso: straitjacket, colors: { c: '#e8e2cf', a: '#c9c0a2', b: '#6b4a2b', y: '#c0c0c8' } },
    back: { torso: straitjacketBack, colors: { c: '#e8e2cf', a: '#c9c0a2', b: '#6b4a2b', y: '#c0c0c8' } },
  },
  // ----------------------------------------------------------------- boots
  {
    id: 'boots-sneaker', slot: 'boots', name: 'Sneaker', dx: -2,
    art: { rows: ['..rrrr', '.rrwrr', 'rrrrrr', 'wwwwww'], colors: { r: '#ff4057', w: '#ffffff' } },
    back: { rows: ['..rrrr', '..rrrr', '..rwwr', '..wwww'], colors: { r: '#ff4057', w: '#ffffff' } },
  },
  {
    id: 'boots-cowboy', slot: 'boots', name: 'Cowboystiefel', dx: -2,
    art: { rows: ['..bbbb', '..bbbb', '.bbbbb', 'bbbbbb', 'kkkk.y'], colors: { b: '#a86b32', k: '#3a2410', y: '#ffd23f' } },
    back: { rows: ['..bbbb', '..bbbb', '..bbbb', '..bbbb', '..kkyy'], colors: { b: '#a86b32', k: '#3a2410', y: '#ffd23f' } },
  },
  {
    id: 'boots-rain', slot: 'boots', name: 'Gummistiefel', dx: -1,
    art: { rows: ['.yyyy', '.yyyy', '.yyyy', 'yyyyy', 'kkkkk'], colors: { y: '#ffd23f', k: '#3a3a3a' } },
    back: { rows: ['.yyyy', '.yyyy', '.yyyy', '.yyyy', '.kkkk'], colors: { y: '#ffd23f', k: '#3a3a3a' } },
  },
  {
    id: 'boots-clown', slot: 'boots', name: 'Clownsschuhe', dx: -5,
    art: { rows: ['.....rrrr', '..rrrrrrr', 'rrrrrrrrr', 'kkkkkkkkk'], colors: { r: '#e8323c', k: '#22202e' } },
    back: { rows: ['.....rrrr', '.....rrrr', 'rrrrrrrrr', 'kkkkkkkkk'], colors: { r: '#e8323c', k: '#22202e' } },
  },
  {
    id: 'boots-gold', slot: 'boots', name: 'Goldene Treter', dx: -2,
    art: { rows: ['..yyyy', '.yywyy', 'yyyyyy', 'dddddd'], colors: { y: '#ffd23f', w: '#fff6b0', d: '#c8861a' } },
    back: { rows: ['..yyyy', '..yyyy', '..ywyy', '..dddd'], colors: { y: '#ffd23f', w: '#fff6b0', d: '#c8861a' } },
  },
];

/** What a buyable item costs (all items the same for now). One win ≈ one item (see server/gold.ts). */
export const ITEM_PRICE = 30;

/** Every item: bought with gold (price), or – with `unlock` – a reward for an achievement (never for sale). */
export const BUILTIN_ITEMS: Item[] = ITEMS.map((it) => ({ ...it, price: it.unlock ? 0 : it.price ?? ITEM_PRICE, unlock: it.unlock ?? null }));
export const BUILTIN_BY_ID = new Map(BUILTIN_ITEMS.map((it) => [it.id, it]));

/** Custom item ids look like "c-<slot>-<name>" and are served as /media/items/<id>.png */
export const customItemId = (slot: Slot, name: string) => `c-${slot}-${name}`;
export const isCustomItem = (id: unknown): id is string => typeof id === 'string' && /^c-(hat|hair|glasses|outfit|cape|boots)-[\w-]+$/.test(id);
export const slotOfCustom = (id: string) => id.split('-')[1] as Slot;
