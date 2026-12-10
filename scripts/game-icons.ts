// Pixel-art game icons: 16×16 grids in the UI palette (public/css/pixel.css), compiled to crisp, scalable SVGs.
// Every character is one art pixel ('.' = transparent); opaque pixels get the same 1px dark outline as the
// avatars (client/js/common/pixel.ts). Characters in NO_OUTLINE (sound waves, sparkles) stay unoutlined.
//
// New games draw their icon in scripts/game-icons/<id>.ts (file name = game id), a default export
// `(kit: IconKit) => Grid` – picked up on its own, so parallel game branches don't edit this file.
// The older icons are still in ICONS below.
//
//   node scripts/game-icons.ts            writes public/img/games/<id>.svg
//   node scripts/game-icons.ts --check    fails if a committed SVG is out of date
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public/img/games');
const N = 16;

/** One character per colour. Lower case = base, upper case = its shadow. */
export const PALETTE: Record<string, string> = {
  k: '#140c1c', // outline
  w: '#f4f0ff',
  m: '#c9bfe8',
  M: '#8a7cc0',
  d: '#3e2d72',
  D: '#2a1d4f',
  p: '#ff4f9a',
  P: '#c2306f',
  y: '#ffd23f',
  Y: '#d9a21b',
  c: '#3ee0d0',
  C: '#1fa39a',
  g: '#6fdc4a',
  G: '#3f9e2c',
  r: '#ff4057',
  R: '#b8263a',
  o: '#ff9a3c',
  O: '#c96a1c',
  b: '#4a8cff',
  B: '#2a5bc0',
  u: '#b36bff',
  U: '#7b3fc4',
  n: '#a0663a',
  N: '#6b3f22',
  s: '#ffc7a0',
  S: '#e8966e',
  l: '#bdeef0',
  '~': '#3ee0d0',
  '^': '#ffd23f',
  '*': '#f4f0ff',
};
export const NO_OUTLINE = '~^*';

export type Grid = string[][];
const blank = (): Grid => Array.from({ length: N }, () => Array<string>(N).fill('.'));
const put = (g: Grid, x: number, y: number, ch: string) => {
  if (x >= 0 && y >= 0 && x < N && y < N) g[y][x] = ch;
};
const rect = (g: Grid, x: number, y: number, w: number, h: number, ch: string) => {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) put(g, xx, yy, ch);
};
/** Pastes ASCII rows at (x, y); '.' leaves what is below. */
const paste = (g: Grid, x: number, y: number, rows: string[]) =>
  rows.forEach((r, j) =>
    [...r].forEach((ch, i) => {
      if (ch !== '.') put(g, x + i, y + j, ch);
    }),
  );
/** Pixel centres inside a circle. */
const inDisk = (cx: number, cy: number, r: number) => (x: number, y: number) =>
  (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r;
/** Paints the pixels of `mask` with `paint(x, y)` and rings them with an outline first, so a shape
 *  drawn over another stays separated from it. */
function stamp(
  g: Grid,
  mask: (x: number, y: number) => boolean,
  paint: (x: number, y: number) => string,
) {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < N && y < N && mask(x, y);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (inside(x, y)) continue;
      if (inside(x - 1, y) || inside(x + 1, y) || inside(x, y - 1) || inside(x, y + 1))
        put(g, x, y, 'k');
    }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) if (inside(x, y)) put(g, x, y, paint(x, y));
}
const fromRows = (rows: string[]): Grid => {
  if (rows.length !== N || rows.some((r) => [...r].length !== N))
    throw new Error(`bad grid:\n${rows.join('\n')}`);
  return rows.map((r) => [...r]);
};

/** 1px outline around everything opaque (4-neighbourhood, like the avatars). */
export function outline(g: Grid): Grid {
  const solid = (x: number, y: number) => {
    const ch = g[y]?.[x] ?? '.';
    return ch !== '.' && !NO_OUTLINE.includes(ch);
  };
  const out = g.map((r) => [...r]);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (g[y][x] !== '.') continue;
      if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) out[y][x] = 'k';
    }
  return out;
}

/** The drawing helpers, for the icons in scripts/game-icons/<id>.ts. */
export const ICON_KIT = { N, blank, put, rect, paste, inDisk, stamp, fromRows };
export type IconKit = typeof ICON_KIT;

// ---------------------------------------------------------------- the icons

const ICONS: Record<string, () => Grid> = {
  /** Guesstimator: a colour scale from way off (red) to spot on (green), pointers on the middle. */
  quiz: () =>
    fromRows([
      '................',
      '................',
      '.....rrrrrR.....',
      '.....rrrrrR.....',
      '.....rrrrrR.....',
      '.w...ooooOO...w.',
      '.ww..ooooOO..mw.',
      '.www.ooooOO.mmw.',
      '.wwm.yyyyyY.mmm.',
      '.wm..yyyyyY..mm.',
      '.m...yyyyyY...m.',
      '.....ggggGG.....',
      '.....ggggGG.....',
      '.....ggggGG.....',
      '................',
      '................',
    ]),

  /** Quiz Poker: a poker chip with a question mark. */
  poker: () =>
    fromRows([
      '................',
      '.....rrwwrr.....',
      '...wrrrwwrrrw...',
      '..wwrrrrrrrrww..',
      '..rrrrwwwwrrrr..',
      '.RrrrwwRRwwrrrR.',
      '.RrrwwRwwRwwrrR.',
      '.wrrwwwwwRwwrrw.',
      '.wrrwwwwRwwwrrw.',
      '.RrrwwwwwwwwrrR.',
      '.RrrrwwwRwwrrrR.',
      '..RrrrwwwwrrrR..',
      '..wwRrrrrrrRww..',
      '...wRRRwwRRRw...',
      '.....RRwwRR.....',
      '................',
    ]),

  /** Song Quiz: a vinyl record. */
  songs: () =>
    fromRows([
      '................',
      '.....dddddd.....',
      '...dmmddddddd...',
      '..dmddMMMMdddd..',
      '..mdMMddddMMdd..',
      '.ddMddppppddMdd.',
      '.ddMdpwyyypdMdd.',
      '.ddMdpykkypdMdd.',
      '.ddMdpykkypdMdd.',
      '.ddMdppyyppdMdd.',
      '.ddMddppppddMdd.',
      '..ddMMddddMMDd..',
      '..ddddMMMMdDDD..',
      '...ddddddDDDD...',
      '.....dDDDDD.....',
      '................',
    ]),

  /** Who Am I?: a mystery silhouette. */
  whoami: () =>
    fromRows([
      '................',
      '......UUUU......',
      '.....UUyyUU.....',
      '....uUyUUyUU....',
      '....uUUUUyUU....',
      '....uUUUyUUU....',
      '....UUUUUUUU....',
      '.....UUUyUU.....',
      '......UUUU......',
      '......UUUU......',
      '...uUUUUUUUU....',
      '..uuUUUUUUUUUU..',
      '.uuUUUUUUUUUUUU.',
      '.uUUUUUUUUUUUUU.',
      '.uUUUUUUUUUUUUU.',
      '................',
    ]),

  /** Baron of Lies: top hat, monocle, curly moustache. */
  bluff: () =>
    fromRows([
      '................',
      '.....dddddd.....',
      '.....dmdddd.....',
      '.....dmdddd.....',
      '.....dmdddd.....',
      '.....rrrrrr.....',
      '..dddddddddddd..',
      '....ssssyyys....',
      '....ssksykys....',
      '....ssssyyys....',
      '....sssSSsss....',
      '..n.snnnnnns.n..',
      '..nnnnssssnnnn..',
      '.....ssssss.....',
      '....wwwrrwww....',
      '................',
    ]),

  /** Price Fever: a price tag. */
  price: () =>
    fromRows([
      '................',
      '................',
      '................',
      '.....yyyyyyyyy..',
      '....yyyyyOyyyY..',
      '...yyyyyOOOOyY..',
      '..yyyyyOyOyyyY..',
      '.yykyyyyOOOyyY..',
      '.yykyyyyyOyOyY..',
      '..yyyyyOOOOyyY..',
      '...yyyyyyOyyyY..',
      '....yyyyyyyyyY..',
      '.....YYYYYYYYY..',
      '................',
      '................',
      '................',
    ]),

  /** Doodle: a fat pencil, diagonal. Across the pencil x + y is constant per stripe, along it x − y. */
  draw: () => {
    const g = blank();
    for (let y = 1; y <= 14; y++)
      for (let x = 1; x <= 14; x++) {
        const t = x + y - 14; // −2…2 across, 0 = centre line
        const u = x - y; //      along: +12 = top right, −12 = bottom left
        if (Math.abs(t) > 2 || u > 12 || u < -12) continue;
        const shade = t >= 2;
        if (u >= 8)
          put(g, x, y, shade ? 'P' : 'p'); //          eraser
        else if (u >= 5)
          put(g, x, y, shade ? 'M' : t <= -2 ? 'w' : 'm'); // metal band
        else if (u >= -4)
          put(g, x, y, shade ? 'Y' : t <= -2 ? 'w' : 'y'); // body
        else {
          if (Math.abs(t) > (u + 12) / 3.5) continue; //       sharpened cone
          put(g, x, y, u <= -9 ? 'd' : shade || t >= 1 ? 'S' : 's');
        }
      }
    return g;
  },

  /** Forbidden Words: a speech bubble with a red X badge. */
  taboo: () => {
    const g = fromRows([
      '................',
      '..wwwwwwwwww....',
      '.wwwwwwwwwwww...',
      '.wwwwwwwwwwww...',
      '.wwMMMMMMMMww...',
      '.wwwwwwwwwwww...',
      '.wwMMMMwwwwww...',
      '.wwwwwwwwwwww...',
      '..wwwwwwwwww....',
      '...ww...........',
      '...w............',
      '................',
      '................',
      '................',
      '................',
      '................',
    ]);
    // a red badge with a white X
    stamp(g, inDisk(10.5, 10.5, 4.6), (x, y) => (x + y >= 23 ? 'R' : 'r'));
    paste(g, 8, 8, ['w...w', 'ww.ww', '.www.', 'ww.ww', 'w...w']);
    return g;
  },

  /** Map Guess: a pin on a folded map. */
  geo: () =>
    fromRows([
      '................',
      '......rrrr......',
      '.....rrrrrR.....',
      '.....rrwwrR.....',
      '.....rrwwrR.....',
      '.....rrrrRR.....',
      '......rrRR......',
      '.......rR.......',
      '.......rR.......',
      '.ggggg.R...gggg.',
      '.gggggGGGGGgggg.',
      '.bbbggGGGGGgggg.',
      '.gggbbbbGGGgggg.',
      '.gggggGGbbbbbbb.',
      '......GGGGG.....',
      '................',
    ]),

  /** Durak: the fool's cap. */
  durak: () =>
    fromRows([
      '................',
      '.......yy.......',
      '.......yY.......',
      '.yy....cC....yy.',
      '.yY...ccCC...yY.',
      '...p..ccCC..P...',
      '...pP.ccCC.pP...',
      '...pPPccCCpPP...',
      '..ppPPccCCpPPP..',
      '..ppPPccCCpPPP..',
      '..ppPPccCCpPPP..',
      '..yyyyyyyyyyyy..',
      '..yOyyOyyOyyOY..',
      '..YYYYYYYYYYYY..',
      '................',
      '................',
    ]),

  /** Punchline Duel: setup bubble, punchline bubble. */
  quip: () =>
    fromRows([
      '................',
      '..ppppppp.......',
      '.ppppppppp......',
      '.ppwpwpwpP......',
      '.pppppppPP......',
      '..PPPPPPP.......',
      '..pP............',
      '..p...cccccccc..',
      '.....cwcwccwcccC',
      '.....cwcwcwcwccC',
      '.....cwwwcwwwccC',
      '.....cwcwcwcwccC',
      '.....cwcwcwcwccC',
      '......CCCCCCCC..',
      '............CC..',
      '................',
    ]),

  /** Deine Mutter Battle: a mother with permed hair, earrings, lipstick and pearls. */
  mutter: () =>
    fromRows([
      '.....nnnnnn.....',
      '...nnnnnnnnnn...',
      '..nnnNNNNNNnnn..',
      '..nnNssssssNnn..',
      '..nnsssssssSnn..',
      '..nnswksswkSnn..',
      '..nnssssssssnn..',
      '..nyssssSsssyn..',
      '..n.ssrrrrsS.n..',
      '..n..SssssS..n..',
      '......SssS......',
      '....pwpwpwpw....',
      '...pppppppppp...',
      '..pppppppppppp..',
      '..pPPPPPPPPPPP..',
      '................',
    ]),

  /** Karaoke: a microphone with sound waves. */
  karaoke: () =>
    fromRows([
      '................',
      '......mMmM......',
      '..~..mwmMmM..~..',
      '.~...wMmMmM...~.',
      '.~...MmMmMm...~.',
      '.~...mMmMmM...~.',
      '..~...mMmM...~..',
      '.....yyyyyY.....',
      '......pppP......',
      '......pppP......',
      '......pppP......',
      '.......pP.......',
      '.......pP.......',
      '.......pP.......',
      '.......dd.......',
      '................',
    ]),

  /** Nine Men's Morris: the board with white and black pieces. */
  muehle: () => {
    const g = blank();
    rect(g, 2, 2, 13, 13, 'N'); // board edge, seen from the side
    rect(g, 1, 1, 13, 13, 'o');
    const line = 'N';
    for (const [a, b] of [
      [2, 12],
      [4, 10],
      [6, 8],
    ]) {
      for (let i = a; i <= b; i++) {
        put(g, i, a, line);
        put(g, i, b, line);
        put(g, a, i, line);
        put(g, b, i, line);
      }
    }
    for (let i = 2; i <= 6; i++) {
      put(g, 7, i, line);
      put(g, i, 7, line);
      put(g, 7, 14 - i, line);
      put(g, 14 - i, 7, line);
    }
    // round pieces on the corners of the middle ring, shaded bottom right
    const piece = (x: number, y: number, c: string, s: string) =>
      stamp(
        g,
        (px, py) => Math.abs(px - x) + Math.abs(py - y) <= 1,
        (px, py) => (px > x || py > y ? s : c),
      );
    piece(4, 4, 'w', 'm');
    piece(10, 10, 'w', 'm');
    piece(10, 4, 'd', 'D');
    piece(4, 10, 'd', 'D');
    return g;
  },

  /** Pair Hunt: one card face down, one turned over. */
  memory: () => {
    const g = blank();
    stamp(
      g,
      (x, y) => x >= 1 && x <= 7 && y >= 1 && y <= 10,
      (x, y) => (x === 1 || y === 1 || x === 7 || y === 10 ? 'b' : (x + y) % 2 ? 'B' : 'b'),
    );
    stamp(
      g,
      (x, y) => x >= 7 && x <= 13 && y >= 5 && y <= 14,
      (x, y) => (x === 13 || y === 14 ? 'm' : 'w'),
    );
    paste(g, 8, 8, ['rr.rr', 'rrrrR', '.rrR.', '..R..']);
    put(g, 9, 8, 'w');
    return g;
  },

  /** Bowling: a pin and the ball. */
  bowling: () => {
    const g = fromRows([
      '................',
      '..........ww....',
      '.........wwwm...',
      '.........wwwm...',
      '.........wwwm...',
      '..........rR....',
      '..........rR....',
      '.........wwwm...',
      '........wwwwmm..',
      '........wwwwmm..',
      '........wwwwmm..',
      '........wwwwmm..',
      '........wwwwmm..',
      '.........wwmm...',
      '.........wwmm...',
      '................',
    ]);
    stamp(g, inDisk(5, 10.5, 4.3), (x, y) => {
      if ((x === 4 && y === 8) || (x === 6 && y === 8) || (x === 5 && y === 10)) return 'D';
      if ((x === 3 && y === 8) || (x === 2 && y === 9)) return 'm';
      return x + y >= 17 ? 'B' : 'b';
    });
    return g;
  },

  /** Snapshot Spectacle: a camera. */
  snapshot: () => {
    const g = blank();
    rect(g, 1, 4, 14, 10, 'M');
    rect(g, 1, 4, 14, 1, 'm');
    rect(g, 1, 12, 14, 2, 'd');
    rect(g, 4, 2, 5, 2, 'M');
    rect(g, 11, 3, 3, 1, 'r');
    rect(g, 2, 5, 2, 1, 'y');
    stamp(g, inDisk(8.5, 8.5, 3.6), (x, y) => {
      const d = Math.hypot(x + 0.5 - 8.5, y + 0.5 - 8.5);
      if (d > 2.6) return 'D';
      if (x === 7 && y === 7) return 'w';
      return d > 1.4 ? 'b' : 'B';
    });
    return g;
  },

  /** Word Salad: a bowl of leaves with letter tiles. */
  salad: () => {
    const g = fromRows([
      '................',
      '................',
      '................',
      '................',
      '.....gGg........',
      '...gggGgGg..g...',
      '..gGgrrgggGgGg..',
      '.gggGrrRgGgrrgg.',
      '.GgggGgGggGrRGg.',
      '.oooooooooooooo.',
      '.ooooooooooooOO.',
      '..oooooooooooO..',
      '...ooooooooOO...',
      '....OOOOOOOO....',
      '................',
      '................',
    ]);
    const tile = (x: number, y: number, glyph: string[]) => {
      stamp(
        g,
        (px, py) => px >= x && px <= x + 4 && py >= y && py <= y + 4,
        (px, py) => (px === x + 4 || py === y + 4 ? 'm' : 'w'),
      );
      paste(g, x + 1, y + 1, glyph);
    };
    tile(2, 1, ['.d.', 'ddd', 'd.d']);
    tile(9, 1, ['dd.', 'd.d', 'dd.']);
    return g;
  },

  /** Rhyme Battle: a boombox. */
  rap: () => {
    const g = blank();
    rect(g, 4, 2, 8, 1, 'M');
    put(g, 4, 3, 'M');
    put(g, 11, 3, 'M');
    rect(g, 1, 4, 14, 10, 'r');
    rect(g, 1, 4, 14, 1, 'p');
    rect(g, 1, 13, 14, 1, 'R');
    rect(g, 14, 5, 1, 8, 'R');
    rect(g, 6, 5, 4, 2, 'd');
    rect(g, 7, 5, 2, 1, 'c');
    put(g, 2, 5, 'y');
    put(g, 4, 5, 'g');
    put(g, 11, 5, 'y');
    put(g, 13, 5, 'g');
    for (const cx of [4.5, 11.5]) {
      stamp(g, inDisk(cx, 10, 2.9), (x, y) => {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - 10);
        return d < 1.1 ? 'm' : d < 2 ? 'D' : 'd';
      });
    }
    return g;
  },

  /** Bombenstimmung: a round bomb with a burning fuse. */
  blast: () => {
    const g = fromRows([
      '..............^.',
      '.............*^^',
      '...........nn.^.',
      '..........n.....',
      '.........n......',
      '.......MMM......',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
    ]);
    stamp(g, inDisk(6.5, 10, 5.4), (x, y) => {
      if ((x === 4 && y === 7) || (x === 3 && y === 8)) return 'w';
      if ((x === 5 && y === 7) || (x === 4 && y === 8) || (x === 3 && y === 9)) return 'm';
      return x + y >= 18 ? 'D' : 'd';
    });
    paste(g, 5, 5, ['MMM']);
    paste(g, 5, 4, ['.mM']);
    return g;
  },
};

// ---------------------------------------------------------------- SVG

/** Horizontal runs of one colour → one <rect> each, grouped by colour. */
export function toSvg(g: Grid, title: string): string {
  const byColor = new Map<string, string[]>();
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; ) {
      const ch = g[y][x];
      let w = 1;
      while (x + w < N && g[y][x + w] === ch) w++;
      if (ch !== '.') {
        const fill = PALETTE[ch];
        if (!fill) throw new Error(`${title}: unknown colour '${ch}'`);
        if (!byColor.has(fill)) byColor.set(fill, []);
        byColor.get(fill)!.push(`<rect x="${x}" y="${y}" width="${w}" height="1"/>`);
      }
      x += w;
    }
  }
  const groups = [...byColor]
    .map(([fill, rects]) => `<g fill="${fill}">${rects.join('')}</g>`)
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N} ${N}" width="${N * 4}" height="${N * 4}" shape-rendering="crispEdges">\n<title>${title}</title>\n${groups}\n</svg>\n`;
}

/** scripts/game-icons/<id>.ts – one file per game, the file name is the game id. */
const ICON_DIR = path.join(ROOT, 'scripts/game-icons');
for (const file of fs.existsSync(ICON_DIR)
  ? fs
      .readdirSync(ICON_DIR)
      .filter((f) => f.endsWith('.ts'))
      .sort()
  : []) {
  const id = file.slice(0, -3);
  if (ICONS[id])
    throw new Error(`game icon "${id}" is both in ICONS and in scripts/game-icons/${file}`);
  const draw: ((kit: IconKit) => Grid) | undefined = (await import(path.join(ICON_DIR, file)))
    .default;
  if (typeof draw !== 'function')
    throw new Error(`scripts/game-icons/${file}: default export must be (kit) => Grid`);
  ICONS[id] = () => draw(ICON_KIT);
}

export const GAME_ICONS = Object.fromEntries(
  Object.entries(ICONS).map(([id, draw]) => [id, outline(draw())]),
);

if (import.meta.main) {
  const check = process.argv.includes('--check');
  fs.mkdirSync(OUT, { recursive: true });
  let stale = 0;
  for (const [id, g] of Object.entries(GAME_ICONS)) {
    const file = path.join(OUT, `${id}.svg`);
    const svg = toSvg(g, id);
    if (check) {
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== svg) {
        console.error(`stale: ${file}`);
        stale++;
      }
    } else fs.writeFileSync(file, svg);
  }
  if (stale) process.exit(1);
  if (!check)
    console.log(`wrote ${Object.keys(GAME_ICONS).length} icons to ${path.relative(ROOT, OUT)}/`);
}
