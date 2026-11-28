/**
 * Accessories for the pixel avatars – shared by the phone (shop), the TV (rendering) and the
 * server (validation, shop listing). No DOM in here.
 *
 * An item: { id, slot, name, art: { rows, colors }, …slot specific anchor, price, unlock }
 *   rows    pixel rows, one character per logical avatar pixel ('.' = transparent)
 *   colors  character → color; 'C' is always the player's color, 'D' a darker shade of it
 *   price   gold (0 = free) – there is no gold yet, everything costs 0
 *   unlock  null, or a rule like { achievement: 'quiz:streak' } (see canUse in server/shop.js)
 *
 * Anchors (logical pixels; the head is 20×20, the torso 12×14):
 *   hat      centred above the head, `sink` rows overlap the head
 *   glasses  centred on the head, top row at head + `y`
 *   cape     centred behind the torso, top row at torso + `y`
 *   boots    one boot per foot (drawn for the left foot, mirrored for the right one); `dx` moves
 *            the left boot relative to the foot so the toe can stick out
 * Custom items (PNG files in <content>/shop/<slot folder>/) use the same anchors with defaults.
 */
export const SLOTS = ['hat', 'glasses', 'cape', 'boots'];
/** Emotions a player can upload an own selfie for (idle = the normal profile picture). */
export const FACE_EMOTIONS = ['happy', 'laughing', 'proud', 'thinking', 'surprised', 'angry', 'sad'];
/** Emotions an emote can trigger on the sender's avatar (every pose except idle). */
export const EMOTE_EMOTIONS = [...FACE_EMOTIONS, 'disappointed'];
/** Folder names of custom items (in CONTENT_DIR/shop/) */
export const SLOT_FOLDERS = { hat: 'hut', glasses: 'brille', cape: 'umhang', boots: 'schuhe' };
/** Max size (logical pixels) of custom item images per slot */
export const SLOT_MAX = { hat: [24, 10], glasses: [18, 6], cape: [26, 24], boots: [9, 6] };
export const SLOT_DEFAULTS = { hat: { sink: 2 }, glasses: { y: 7 }, cape: { y: -1 }, boots: { dx: null } };

/** A cape that widens towards the bottom, with fold lines. */
function capeRows(w, h, fold = 'f', trim = null) {
  const rows = [];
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

const ITEMS = [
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
    id: 'hat-propeller', slot: 'hat', name: 'Propellermütze', sink: 2,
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

for (const it of ITEMS) {
  it.price ??= 0;
  it.unlock ??= null;
}

export const BUILTIN_ITEMS = ITEMS;
export const BUILTIN_BY_ID = new Map(ITEMS.map((it) => [it.id, it]));

/** Custom item ids look like "c-<slot>-<name>" and are served as /media/items/<id>.png */
export const customItemId = (slot, name) => `c-${slot}-${name}`;
export const isCustomItem = (id) => typeof id === 'string' && /^c-(hat|glasses|cape|boots)-[\w-]+$/.test(id);
export const slotOfCustom = (id) => id.split('-')[1];
