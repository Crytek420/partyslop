/**
 * Bombenstimmung (game id `blast`): a grid arena where everybody drops bombs, blows up crates and
 * each other, and picks up power-ups. Up to 8 players per arena, with 9–16 players two arenas run
 * side by side on the TV. This file is the world and the contract – shared by the server, the TV,
 * the phones and the bots.
 *
 * Coordinates are in tiles: tile (x, y) has its centre at (x, y); index = y × w + x.
 */
import type { PadMsg } from '../controller.ts';
import type { TeamRef } from '../protocol.ts';

// ------------------------------------------------------------------ constants

/** one simulation step (30 per second) */
export const TICK_MS = 33;
/** the phones get every n-th tick */
export const PHONE_EVERY = 2;
/** a full copy of the tiles goes out with every n-th tick (a reconnected TV catches up) */
export const FULL_EVERY = 60;
export const FUSE_MS = 2500;
export const FLAME_MS = 500;
export const CURSE_MS = 10_000;
/** after the bubble popped: no second hit for this long */
export const GRACE_MS = 1500;
/** the walls of sudden death start this long before the end of the round … */
export const SUDDEN_MS = 60_000;
/** … and have filled the arena after this long */
export const SUDDEN_FILL_MS = 55_000;
/** the countdown before a round */
export const COUNTDOWN_MS = 3000;
/** a phone gone this long during a round: out ("fell asleep") */
export const SLEEP_MS = 10_000;
export const BASE_SPEED = 3.5;
export const SPEED_STEP = 0.5;
export const MAX_SPEED_LEVEL = 5;
export const KICK_SPEED = 8;
export const GHOST_SPEED = 4;
export const MAX_BOMBS = 8;
export const MAX_RANGE = 8;
export const DROP_CHANCE = 0.3;
/** the stick has to be pushed this far to walk */
export const DEADZONE = 0.35;
/** pad buttons */
export const BTN_A = 1;
export const BTN_B = 2;

/** round points by place (1st, 2nd, …) */
export const PLACE_PTS = [5, 3, 2, 1];
/** players per arena */
export const ARENA_MAX = 8;
/** from this many players `auto` plays in two arenas */
export const TWO_FROM = 9;

// ------------------------------------------------------------------ tiles and items

export const FLOOR = 0;
export const PILLAR = 1;
export const CRATE = 2;
/** tile codes from here on are items lying on the floor: ITEM0 + index in ITEMS */
export const ITEM0 = 3;

export const ITEMS = [
  'bomb',
  'range',
  'speed',
  'boots',
  'fuse',
  'pierce',
  'bubble',
  'mystery',
] as const;
export type ItemKind = (typeof ITEMS)[number];
/** how often each item comes out of a crate (relative) */
export const ITEM_WEIGHT: Record<ItemKind, number> = {
  bomb: 6,
  range: 6,
  speed: 4,
  boots: 2,
  fuse: 2,
  pierce: 1.5,
  bubble: 1.5,
  mystery: 2,
};

export const CURSES = ['reverse', 'short', 'leaky', 'turbo', 'slow'] as const;
export type Curse = (typeof CURSES)[number];

export const itemCode = (k: ItemKind) => ITEM0 + ITEMS.indexOf(k);
export const itemOf = (code: number): ItemKind | null =>
  code >= ITEM0 ? (ITEMS[code - ITEM0] ?? null) : null;
export const isItem = (code: number) => code >= ITEM0;
/** a player may stand there (floor or an item) */
export const walkable = (code: number) => code === FLOOR || code >= ITEM0;

/** tiles ⇄ string (one character per tile) */
export const encodeTiles = (t: ArrayLike<number>) =>
  String.fromCharCode(...Array.from(t, (c) => 48 + c));
export const decodeTiles = (s: string) => Uint8Array.from(s, (ch) => ch.charCodeAt(0) - 48);

// ------------------------------------------------------------------ layouts

export type Layout = 'small' | 'wide' | 'square';
export const LAYOUTS: Record<Layout, { w: number; h: number }> = {
  /** one arena with up to 4 players */
  small: { w: 19, h: 13 },
  /** one arena with 5–8 players: fills the 16:9 TV */
  wide: { w: 31, h: 19 },
  /** two arenas side by side */
  square: { w: 19, h: 19 },
};

/** directions: 0 down, 1 left, 2 up, 3 right */
export const DIRS: [number, number][] = [
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 0],
];
export const dirOf = (dx: number, dy: number) => (dy > 0 ? 0 : dx < 0 ? 1 : dy < 0 ? 2 : 3);

/** The 8 spawn tiles, in the order they are given out (the first two are far apart). */
export function spawns(layout: Layout): [number, number][] {
  const { w, h } = LAYOUTS[layout];
  const mx = Math.floor(w / 2),
    my = Math.floor(h / 2);
  return [
    [1, 1],
    [w - 2, h - 2],
    [w - 2, 1],
    [1, h - 2],
    [mx, 1],
    [mx, h - 2],
    [1, my],
    [w - 2, my],
  ];
}

/** mulberry32: a small seeded random (integer maths only, the same everywhere) */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ArenaMap {
  layout: Layout;
  w: number;
  h: number;
  tiles: Uint8Array;
  spawns: [number, number][];
}

/** pillars on the border and on every tile with both coordinates even */
export const isPillarSpot = (x: number, y: number, w: number, h: number) =>
  x === 0 || y === 0 || x === w - 1 || y === h - 1 || (x % 2 === 0 && y % 2 === 0);

/** Builds an arena from a seed: pillars, ~70 % crates, free room around every spawn. */
export function buildArena(seed: number, layout: Layout, density = 0.7): ArenaMap {
  const { w, h } = LAYOUTS[layout];
  const tiles = new Uint8Array(w * h);
  const sp = spawns(layout);
  const keep = new Set<number>();
  for (const [sx, sy] of sp) {
    keep.add(sy * w + sx);
    for (const [dx, dy] of DIRS) {
      for (let k = 1; k <= 2; k++) {
        const x = sx + dx * k,
          y = sy + dy * k;
        if (isPillarSpot(x, y, w, h)) break;
        keep.add(y * w + x);
      }
    }
  }
  const r = rng(seed);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (isPillarSpot(x, y, w, h)) tiles[i] = PILLAR;
      else if (!keep.has(i) && r() < density) tiles[i] = CRATE;
    }
  }
  return { layout, w, h, tiles, spawns: sp };
}

/**
 * The tiles of sudden death, in the order the walls fall: a spiral from the border inwards
 * (pillars that stand already are left out).
 */
export function spiral(w: number, h: number): number[] {
  const out: number[] = [];
  let x0 = 1,
    y0 = 1,
    x1 = w - 2,
    y1 = h - 2;
  const add = (x: number, y: number) => {
    if (!isPillarSpot(x, y, w, h)) out.push(y * w + x);
  };
  while (x0 <= x1 && y0 <= y1) {
    for (let x = x0; x <= x1; x++) add(x, y0);
    for (let y = y0 + 1; y <= y1; y++) add(x1, y);
    if (y0 < y1) for (let x = x1 - 1; x >= x0; x--) add(x, y1);
    if (x0 < x1) for (let y = y1 - 1; y > y0; y--) add(x0, y);
    x0++;
    y0++;
    x1--;
    y1--;
  }
  return out;
}

/** What a flame does on a tile: go on, burn it and stop (crate, item, bomb), or stop before it (pillar). */
export type FlameStop = 'pass' | 'hit' | 'stop';

/**
 * The tiles a bomb at (x, y) with `range` sets on fire: [index, shape] with shape 4 = centre,
 * 1 = horizontal arm, 2 = vertical arm. `stop(i)` says what the flame does on tile i.
 */
export function cross(
  w: number,
  h: number,
  x: number,
  y: number,
  range: number,
  stop: (i: number) => FlameStop,
): [number, number][] {
  const out: [number, number][] = [[y * w + x, 4]];
  for (const [dx, dy] of DIRS) {
    for (let k = 1; k <= range; k++) {
      const tx = x + dx * k,
        ty = y + dy * k;
      if (tx < 0 || ty < 0 || tx >= w || ty >= h) break;
      const i = ty * w + tx;
      const s = stop(i);
      if (s === 'stop') break;
      out.push([i, dx ? 1 : 2]);
      if (s === 'hit') break;
    }
  }
  return out;
}

// ------------------------------------------------------------------ the wire

/** [x×100, y×100, dir, flags] per player, in the arena's `order` */
export type PlayerRow = [number, number, number, number];
export const F_ALIVE = 1;
export const F_MOVING = 2;
export const F_BUBBLE = 4;
export const F_GHOST = 8;
export const F_CURSE = 16;
/** a ghost that still has its gift */
export const F_GIFT = 32;
/** blinking after the bubble popped */
export const F_GRACE = 64;

/** [id, x×100, y×100, range, ms left ÷ 100] */
export type BombRow = [number, number, number, number, number];
/** [tile index, shape bits (1 horizontal, 2 vertical, 4 centre)] */
export type FlameRow = [number, number];

export interface ArenaTick {
  /** arena index (0 = A, 1 = B) */
  a: number;
  p: PlayerRow[];
  b: BombRow[];
  f: FlameRow[];
  /** changed tiles since the last tick: [index, code] */
  d: [number, number][];
  /** every FULL_EVERY ticks: all tiles (encodeTiles) */
  full?: string;
}

export interface Kit {
  bombs: number;
  range: number;
  speed: number;
  boots: boolean;
  fuse: boolean;
  pierce: boolean;
  bubble: boolean;
}

export const BASIC_KIT: Kit = {
  bombs: 1,
  range: 2,
  speed: 0,
  boots: false,
  fuse: false,
  pierce: false,
  bubble: false,
};
export const LOADED_KIT: Kit = {
  bombs: 3,
  range: 3,
  speed: 1,
  boots: true,
  fuse: false,
  pierce: false,
  bubble: false,
};

export type Mix = 'ladder' | 'shuffle' | 'fixed';
export type ArenaMode = 'auto' | 'one' | 'two';

export interface BlastSettings {
  rounds: number;
  /** seconds per round (sudden death in the last 60) */
  roundTime: number;
  arenas: ArenaMode;
  mix: Mix;
  /** two arenas: the last round is a grand final of the best 4 of each arena */
  final: boolean;
  items: ItemKind[];
  startKit: 'basic' | 'loaded';
  ghosts: boolean;
}

export const ARENA_NAMES = ['A', 'B'];

export interface ArenaInfo {
  id: number;
  name: string;
  layout: Layout;
  w: number;
  h: number;
  /** all tiles as the server has them now (encodeTiles) */
  tiles: string;
  /** the players of this arena: the order of the tick rows */
  order: string[];
  /** pid → place, for everybody who is out or decided */
  places: Record<string, number>;
  over: boolean;
  /** the winners once over (several: a team, or a draw) */
  winners: string[];
  suddenOn: boolean;
}

export interface TeamInfo extends TeamRef {
  members: string[];
  score: number;
}

export interface RoundResult {
  pid: string;
  arena: number;
  place: number;
  pts: number;
  kills: number;
}

export type BlastHostView =
  | {
      screen: 'intro';
      key: string;
      endsAt: number;
      rounds: number;
      arenas: number;
      items: ItemKind[];
      teams: boolean;
      mix: Mix;
      final: boolean;
      ghosts: boolean;
    }
  | {
      screen: 'play';
      key: string;
      round: number;
      rounds: number;
      /** this is the grand final */
      final: boolean;
      arenas: ArenaInfo[];
      goAt: number;
      endsAt: number;
      suddenAt: number;
      scores: Record<string, number>;
      teams: TeamInfo[];
      /** players not in this round (late joiners, not in the final) */
      watching: string[];
    }
  | {
      screen: 'break';
      key: string;
      round: number;
      rounds: number;
      endsAt: number;
      results: RoundResult[];
      totals: Record<string, number>;
      /** two arenas with the ladder: who goes up to A / down to B */
      up: string[];
      down: string[];
      next: 'round' | 'final' | 'end';
      finalists: string[];
      teams: TeamInfo[];
      arenas: number;
    };

export type BlastPlayerView =
  | { screen: 'intro'; key: string; ghosts: boolean }
  | {
      screen: 'play';
      key: string;
      me: string;
      arena: number;
      arenaName: string;
      arenas: number;
      round: number;
      rounds: number;
      final: boolean;
      layout: Layout;
      w: number;
      h: number;
      tiles: string;
      order: string[];
      goAt: number;
      endsAt: number;
      suddenAt: number;
      alive: boolean;
      ghost: boolean;
      gift: boolean;
      kit: Kit;
      curse: Curse | null;
      curseUntil: number;
      team: TeamRef | null;
      over: boolean;
      place: number | null;
      /** who got me (null: the walls, sleep or myself) */
      by: string | null;
    }
  | { screen: 'watch'; key: string; round: number; rounds: number; reason: 'late' | 'final' }
  | {
      screen: 'break';
      key: string;
      place: number | null;
      pts: number;
      total: number;
      rank: number;
      move: 'up' | 'down' | null;
      next: 'round' | 'final' | 'end';
      finalist: boolean;
    };

export type BlastMsg = PadMsg;

export type OutHow = 'flame' | 'wall' | 'sleep';

export type BlastHostEvent =
  | { e: 'tick'; t: ArenaTick[] }
  | { e: 'boom'; a: number; x: number; y: number; n: number }
  | { e: 'out'; a: number; pid: string; by: string | null; how: OutHow }
  | { e: 'pickup'; a: number; pid: string; kind: ItemKind; x: number; y: number; curse?: Curse }
  | { e: 'pop'; a: number; pid: string }
  | { e: 'gift'; a: number; pid: string; x: number; y: number }
  | { e: 'chain'; a: number; pid: string; n: number }
  | { e: 'sudden'; a: number }
  | { e: 'over'; a: number; winners: string[] };

export type BlastPlayerEvent =
  | ({ e: 'tick' } & ArenaTick)
  | { e: 'out'; by: string | null; how: OutHow }
  | { e: 'pickup'; kind: ItemKind; curse?: Curse }
  | { e: 'pop' }
  /** an explosion within 3 tiles */
  | { e: 'near' }
  | { e: 'kill'; pid: string };

export type BlastTypes = {
  host: BlastHostView;
  player: BlastPlayerView;
  hostEvent: BlastHostEvent;
  playerEvent: BlastPlayerEvent;
  playerMsg: BlastMsg;
};
