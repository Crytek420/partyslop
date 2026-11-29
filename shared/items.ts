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
 *   hat      centred above the head, `sink` rows overlap the head
 *   glasses  centred on the head, top row at head + `y`
 *   cape     centred behind the torso, top row at torso + `y`
 *   outfit   drawn over the torso: art.torso(width) returns the rows for the torso width of the
 *            body build (slim 8, normal 12, fat 18); `arms` / `legs` recolor arms (sleeves) and
 *            legs (trousers); `noArms` hides the arms – the outfit draws them itself and is `wrap`
 *            pixels wider on each side (straitjacket)
 *   boots    one boot per foot (drawn for the left foot, mirrored for the right one); `dx` moves
 *            the left boot relative to the foot so the toe can stick out
 * Custom items (PNG files in <content>/shop/<slot folder>/) use the same anchors with defaults.
 */
export const SLOTS = ['hat', 'glasses', 'outfit', 'cape', 'boots'] as const;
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
  /** custom items: a PNG */
  url?: string;
  custom?: boolean;
  builtin?: boolean;
  price: number;
  unlock: UnlockRule | null;
}

/** Folder names of custom items (in CONTENT_DIR/shop/) */
export const SLOT_FOLDERS: Record<Slot, string> = { hat: 'hut', glasses: 'brille', outfit: 'kleidung', cape: 'umhang', boots: 'schuhe' };
/** Max size (logical pixels) of custom item images per slot */
export const SLOT_MAX: Record<Slot, [number, number]> = { hat: [24, 10], glasses: [18, 6], outfit: [18, 15], cape: [26, 24], boots: [9, 6] };
export const SLOT_DEFAULTS: Record<Slot, ItemAnchors> = { hat: { sink: 2 }, glasses: { y: 7 }, outfit: {}, cape: { y: -1 }, boots: { dx: null } };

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

/** Built-in items; price and unlock are filled in below. */
const ITEMS: (Omit<Item, 'price' | 'unlock'> & Partial<Pick<Item, 'price' | 'unlock'>>)[] = [
  // ------------------------------------------------------------------ hats
  {
    id: 'hat-party', slot: 'hat', name: 'Partyhut', sink: 2,
    art: {
      rows: ['.....w.....', '....yyy....', '....ppp....', '...yyyyy...', '...ppppp...', '..yyyyyyy..', '..ppppppp..', '.yyyyyyyyy.', '.ppppppppp.', 'yyyyyyyyyyy'],
      colors: { w: '#ffffff', y: '#ffd23f', p: '#ff4f9a' },
    },
  },
  {
    id: 'hat-top', slot: 'hat', name: 'Zylinder', sink: 1,
    art: {
      rows: ['..kgkkkkkkkk..', '..kgkkkkkkkk..', '..kgkkkkkkkk..', '..kgkkkkkkkk..', '..kgkkkkkkkk..', '..rrrrrrrrrr..', '..kkkkkkkkkk..', 'kkkkkkkkkkkkkk', 'kkkkkkkkkkkkkk'],
      colors: { k: '#22202e', g: '#4a4760', r: '#ff4057' },
    },
  },
  {
    id: 'hat-cowboy', slot: 'hat', name: 'Cowboyhut', sink: 2,
    art: {
      rows: ['........bbbbbbbb........', '.......bbbbbbbbbb.......', '.......bbbbbbbbbb.......', '.......dddddddddd.......', 'b.....bbbbbbbbbbbb.....b', 'bb..bbbbbbbbbbbbbbbb..bb', '.bbbbbbbbbbbbbbbbbbbbbb.', '..bbbbbbbbbbbbbbbbbbbb..'],
      colors: { b: '#a86b32', d: '#5e3a17' },
    },
  },
  {
    id: 'hat-viking', slot: 'hat', name: 'Wikingerhelm', sink: 3,
    art: {
      rows: ['w......................w', 'ww....................ww', '.ww.....ssssssss.....ww.', '..ww..ssssssssssss..ww..', '...wwssssssssssssssww...', '....ssssssssssssssss....', '....gggggggggggggggg....'],
      colors: { w: '#f4f0ff', s: '#a8a8b8', g: '#d8a03a' },
    },
  },
  {
    id: 'hat-wizard', slot: 'hat', name: 'Zauberhut', sink: 3,
    art: {
      rows: ['.........u......', '........uu......', '.......uuu......', '......uuuuu.....', '......uuyuu.....', '.....uyyyuu.....', '.....uuyuuuu....', '....uuuuuuuu....', '...uuuuuuuuuu...', 'yyyyyyyyyyyyyyyy', '.uuuuuuuuuuuuuu.'],
      colors: { u: '#4a3aa8', y: '#ffd23f' },
    },
  },
  {
    // the reward for the first game
    id: 'hat-propeller', slot: 'hat', name: 'Propellermütze', sink: 2, unlock: { achievement: 'core:first_game' },
    art: {
      rows: ['...kkkkkkkk...', '......kk......', '....rryybb....', '...rrryybbb...', '..rrrryybbbb..', '.rrrrryybbbbb.', 'gggggggggggggg'],
      colors: { k: '#c3c3c3', r: '#ff4057', y: '#ffd23f', b: '#4a8cff', g: '#6fdc4a' },
    },
  },
  {
    id: 'hat-chef', slot: 'hat', name: 'Kochmütze', sink: 2,
    art: {
      rows: ['...ww..ww.....', '..wwwwwwwwww..', '.wwwwwwwwwwww.', '.wwwwwwwwwwww.', '..wwwwwwwwww..', '..wwwwwwwwww..', '..wwwwwwwwww..', '..ssssssssss..', '..wwwwwwwwww..'],
      colors: { w: '#ffffff', s: '#c3c3c3' },
    },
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
  },
  {
    id: 'hat-fastfood', slot: 'hat', name: 'Burgerbuden-Kappe', sink: 4,
    art: {
      rows: ['....rrrrrrrrrrrr....', '...rrrrrrrrrrrrrr...', '..rrrryyyyyyyyrrrr..', '..rrrrrrrrrrrrrrrr..', '..rrrrrrrrrrrrrrrr..', 'rrrrrrrrrrrrrrrrrrrr', 'yyyyyyyy............'],
      colors: { r: '#d8232a', y: '#ffc72c' },
    },
  },
  {
    id: 'hat-santa', slot: 'hat', name: 'Weihnachtsmütze', sink: 2,
    art: {
      rows: ['............ww..', '..........rrww..', '........rrrr....', '......rrrrrr....', '....rrrrrrrr....', '...rrrrrrrrrr...', '..rrrrrrrrrrrr..', 'wwwwwwwwwwwwwwww', 'wwwwwwwwwwwwwwww'],
      colors: { r: '#e8323c', w: '#ffffff' },
    },
  },
  // --------------------------------------------------------------- glasses
  {
    id: 'glasses-sun', slot: 'glasses', name: 'Sonnenbrille', y: 7,
    art: { rows: ['.kkkkkk.kkkkkk', 'kkgkkkkkkgkkkk', '.kkkkkk.kkkkkk', '..kkkk...kkkk.'], colors: { k: '#151320', g: '#6a6a8a' } },
  },
  {
    id: 'glasses-nerd', slot: 'glasses', name: 'Hornbrille', y: 7,
    art: { rows: ['.kkkkkk.kkkkkk', 'kk....kkk....k', '.k....k.k....k', '.kkkkkk.kkkkkk'], colors: { k: '#3a2410' } },
  },
  {
    id: 'glasses-heart', slot: 'glasses', name: 'Herzbrille', y: 7,
    art: { rows: ['.pp.pp..pp.pp.', '.pppppkkppppp.', '..ppp....ppp..', '...p......p...'], colors: { p: '#ff4f9a', k: '#7a1d48' } },
  },
  {
    id: 'glasses-monocle', slot: 'glasses', name: 'Monokel', y: 7,
    art: { rows: ['........yyyy..', '.......y....y.', '.......y....y.', '........yyyy..', '.........y....'], colors: { y: '#ffd23f' } },
  },
  {
    id: 'glasses-3d', slot: 'glasses', name: '3D-Brille', y: 7,
    art: { rows: ['wwwwwwwwwwwwww', 'wrrrrrwwbbbbbw', 'wrrrrrwwbbbbbw', 'wwwwwwwwwwwwww'], colors: { w: '#f4f0ff', r: '#ff4057', b: '#3ee0d0' } },
  },
  // ----------------------------------------------------------------- capes
  { id: 'cape-hero', slot: 'cape', name: 'Heldenumhang', y: -1, art: { rows: capeRows(26, 23), colors: { m: '#d01c3a', f: '#a3122a' } } },
  { id: 'cape-royal', slot: 'cape', name: 'Königsmantel', y: -1, art: { rows: capeRows(26, 24, 'f', 'w'), colors: { m: '#7b2fbf', f: '#5a1f8f', w: '#f4f0ff' } } },
  { id: 'cape-vampire', slot: 'cape', name: 'Vampirumhang', y: -2, art: { rows: capeRows(26, 24, 'r'), colors: { m: '#151320', f: '#151320', r: '#b3122a' } } },
  { id: 'cape-team', slot: 'cape', name: 'Fanschal-Umhang', y: -1, art: { rows: capeRows(24, 22, 'D'), colors: { m: 'C' } } },
  // ---------------------------------------------------------------- outfits
  {
    id: 'outfit-sixpack', slot: 'outfit', name: 'Fake-Sixpack', arms: '#f2c79b',
    art: { torso: sixPack, colors: { s: '#f2c79b', d: '#c08a5a' } },
  },
  {
    id: 'outfit-knight', slot: 'outfit', name: 'Ordensritter-Rüstung', arms: '#a8a8b8', legs: '#7a7a8a',
    art: { torso: knight, colors: { w: '#f4f0ff', m: '#a8a8b8', k: '#151320', b: '#5e3a17', y: '#ffd23f' } },
  },
  {
    id: 'outfit-fastfood', slot: 'outfit', name: 'Burgerbuden-Uniform', arms: '#d8232a', legs: '#2a2a3a',
    art: { torso: fastFood, colors: { r: '#d8232a', y: '#ffc72c', w: '#ffffff', k: '#22202e' } },
  },
  {
    id: 'outfit-pastor', slot: 'outfit', name: 'Pfarrer-Gewand', arms: '#151320', legs: '#151320',
    art: { torso: pastor, colors: { k: '#151320', w: '#ffffff', y: '#ffd23f', g: '#2a2738' } },
  },
  {
    id: 'outfit-straitjacket', slot: 'outfit', name: 'Zwangsjacke', noArms: true, wrap: 3, legs: '#5a5a66',
    art: { torso: straitjacket, colors: { c: '#e8e2cf', a: '#c9c0a2', b: '#6b4a2b', y: '#c0c0c8' } },
  },
  // ----------------------------------------------------------------- boots
  {
    id: 'boots-sneaker', slot: 'boots', name: 'Sneaker', dx: -2,
    art: { rows: ['..rrrr', '.rrwrr', 'rrrrrr', 'wwwwww'], colors: { r: '#ff4057', w: '#ffffff' } },
  },
  {
    id: 'boots-cowboy', slot: 'boots', name: 'Cowboystiefel', dx: -2,
    art: { rows: ['..bbbb', '..bbbb', '.bbbbb', 'bbbbbb', 'kkkk.y'], colors: { b: '#a86b32', k: '#3a2410', y: '#ffd23f' } },
  },
  {
    id: 'boots-rain', slot: 'boots', name: 'Gummistiefel', dx: -1,
    art: { rows: ['.yyyy', '.yyyy', '.yyyy', 'yyyyy', 'kkkkk'], colors: { y: '#ffd23f', k: '#3a3a3a' } },
  },
  {
    id: 'boots-clown', slot: 'boots', name: 'Clownsschuhe', dx: -5,
    art: { rows: ['.....rrrr', '..rrrrrrr', 'rrrrrrrrr', 'kkkkkkkkk'], colors: { r: '#e8323c', k: '#22202e' } },
  },
  {
    id: 'boots-gold', slot: 'boots', name: 'Goldene Treter', dx: -2,
    art: { rows: ['..yyyy', '.yywyy', 'yyyyyy', 'dddddd'], colors: { y: '#ffd23f', w: '#fff6b0', d: '#c8861a' } },
  },
];

/** What a buyable item costs (all items the same for now). One win ≈ one item (see server/gold.ts). */
export const ITEM_PRICE = 30;

/** Every item: bought with gold (price), or – with `unlock` – a reward for an achievement (never for sale). */
export const BUILTIN_ITEMS: Item[] = ITEMS.map((it) => ({ ...it, price: it.unlock ? 0 : it.price ?? ITEM_PRICE, unlock: it.unlock ?? null }));
export const BUILTIN_BY_ID = new Map(BUILTIN_ITEMS.map((it) => [it.id, it]));

/** Custom item ids look like "c-<slot>-<name>" and are served as /media/items/<id>.png */
export const customItemId = (slot: Slot, name: string) => `c-${slot}-${name}`;
export const isCustomItem = (id: unknown): id is string => typeof id === 'string' && /^c-(hat|glasses|cape|boots)-[\w-]+$/.test(id);
export const slotOfCustom = (id: string) => id.split('-')[1] as Slot;
