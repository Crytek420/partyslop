/**
 * Hordenalarm (game id `horde`): a co-op top-down shooter. Everybody plays on one arena on the TV
 * (seen from a slanted top-down view), the zombies come in waves through the gates, and every
 * fifth wave brings a boss. Kills give XP: levels give more health, more damage and new weapons.
 * The phones are twin-stick pads (left: walk, right: aim and shoot, a button switches weapons).
 *
 * This file is the world and the contract – shared by the server, the TV, the phones and the bots.
 *
 * Coordinates are in tiles: tile (x, y) covers [x, x + 1) × [y, y + 1), its centre is
 * (x + 0.5, y + 0.5); index = y × w + x.
 */

// ------------------------------------------------------------------ constants

/** one simulation step (30 per second) */
export const TICK_MS = 33;
/** the phones get every n-th tick (their HUD and the bots) */
export const PHONE_EVERY = 3;
/** the countdown before the first wave */
export const COUNTDOWN_MS = 3000;
/** the pause between two waves */
export const BREAK_MS = 7000;
/** all players down: this long until the game is over */
export const WIPE_MS = 2500;
/** standing next to a downed teammate this long brings them back */
export const REVIVE_MS = 2500;
export const REVIVE_RANGE = 1.2;
/** the health a revived player comes back with (share of the maximum) */
export const REVIVE_HP = 0.4;
/** pickups lying around vanish after this long */
export const PICKUP_MS = 15_000;
export const PLAYER_SPEED = 4;
export const PLAYER_R = 0.3;
export const BASE_HP = 100;
export const HP_PER_LEVEL = 10;
/** more damage per level (+6 % each) */
export const DMG_PER_LEVEL = 0.06;
export const MAX_LEVEL = 10;
/** the most zombies at the same time */
export const MAX_ZOMBIES = 45;
/** the aim stick has to be pushed this far to shoot */
export const FIRE_DEAD = 0.5;
/** the move stick dead zone */
export const MOVE_DEAD = 0.15;
/** aim assist: a zombie within this angle (radians) of the stick is aimed at */
export const AIM_ASSIST = 0.18;

/** XP from `level` to the next one */
export const xpFor = (level: number) => 8 + 6 * level;
export const maxHpOf = (level: number) => BASE_HP + HP_PER_LEVEL * (level - 1);

// ------------------------------------------------------------------ weapons

export const WEAPONS = ['pistol', 'smg', 'shotgun', 'rifle', 'launcher'] as const;
export type WeaponId = (typeof WEAPONS)[number];

export interface Weapon {
  /** the level that unlocks it */
  level: number;
  /** ms between two shots */
  cd: number;
  dmg: number;
  /** bullets per shot */
  pellets: number;
  /** total spread of a shot (radians) */
  spread: number;
  /** tiles per second */
  speed: number;
  /** tiles */
  range: number;
  /** how many zombies a bullet goes through (1 = stops at the first) */
  pierce: number;
  /** splash radius (tiles) when it bursts – the launcher */
  splash: number;
  /** ammo: the most you can carry; 0 = endless */
  ammo: number;
}

export const WEAPON: Record<WeaponId, Weapon> = {
  pistol: {
    level: 1,
    cd: 300,
    dmg: 12,
    pellets: 1,
    spread: 0.04,
    speed: 20,
    range: 11,
    pierce: 1,
    splash: 0,
    ammo: 0,
  },
  smg: {
    level: 2,
    cd: 90,
    dmg: 8,
    pellets: 1,
    spread: 0.16,
    speed: 22,
    range: 10,
    pierce: 1,
    splash: 0,
    ammo: 240,
  },
  shotgun: {
    level: 3,
    cd: 750,
    dmg: 9,
    pellets: 7,
    spread: 0.5,
    speed: 18,
    range: 5.5,
    pierce: 1,
    splash: 0,
    ammo: 40,
  },
  rifle: {
    level: 5,
    cd: 850,
    dmg: 60,
    pellets: 1,
    spread: 0,
    speed: 34,
    range: 16,
    pierce: 5,
    splash: 0,
    ammo: 30,
  },
  launcher: {
    level: 7,
    cd: 1100,
    dmg: 70,
    pellets: 1,
    spread: 0,
    speed: 10,
    range: 8,
    pierce: 1,
    splash: 1.8,
    ammo: 12,
  },
};

/** the weapons a level has unlocked */
export const weaponsAt = (level: number): WeaponId[] =>
  WEAPONS.filter((w) => WEAPON[w].level <= level);

// ------------------------------------------------------------------ zombies

export const ZOMBIES = ['walker', 'runner', 'brute', 'boss'] as const;
export type ZombieKind = (typeof ZOMBIES)[number];

export interface ZombieDef {
  hp: number;
  speed: number;
  r: number;
  dmg: number;
  /** ms between two bites */
  cd: number;
  xp: number;
  pts: number;
}

export const ZOMBIE: Record<ZombieKind, ZombieDef> = {
  walker: { hp: 30, speed: 1.5, r: 0.32, dmg: 10, cd: 900, xp: 2, pts: 10 },
  runner: { hp: 18, speed: 3, r: 0.28, dmg: 7, cd: 700, xp: 3, pts: 15 },
  brute: { hp: 160, speed: 1.05, r: 0.45, dmg: 22, cd: 1200, xp: 8, pts: 40 },
  boss: { hp: 1000, speed: 1.25, r: 0.75, dmg: 30, cd: 1000, xp: 40, pts: 300 },
};

/** the boss: telegraphs a charge (windup), then rushes in a straight line */
export const BOSS_CHARGE_EVERY = 5000;
export const BOSS_WINDUP_MS = 900;
export const BOSS_CHARGE_MS = 800;
export const BOSS_CHARGE_SPEED = 7;
/** … and calls walkers */
export const BOSS_SUMMON_EVERY = 8000;
export const BOSS_SUMMON_N = 4;
export const BOSS_EVERY = 5;

export type Difficulty = 'easy' | 'normal' | 'hard';
export const DIFFICULTY: Record<Difficulty, { hp: number; dmg: number; count: number }> = {
  easy: { hp: 0.75, dmg: 0.6, count: 0.8 },
  normal: { hp: 1, dmg: 1, count: 1 },
  hard: { hp: 1.3, dmg: 1.4, count: 1.25 },
};

export interface WavePlan {
  /** zombies to spawn (without the boss) */
  count: number;
  boss: boolean;
  /** health multiplier */
  hp: number;
  /** share of runners and brutes */
  runners: number;
  brutes: number;
  /** seconds between two spawns */
  every: number;
}

/** What wave `n` brings for `players` players. */
export function wavePlan(n: number, players: number, diff: Difficulty): WavePlan {
  const d = DIFFICULTY[diff];
  const pf = 0.7 + 0.3 * Math.max(1, players);
  const boss = n % BOSS_EVERY === 0;
  const count = Math.round((4 + 3 * n) * pf * d.count * (boss ? 0.6 : 1));
  return {
    count,
    boss,
    hp: (1 + 0.1 * (n - 1)) * d.hp,
    runners: n >= 2 ? Math.min(0.35, 0.08 * n) : 0,
    brutes: n >= 4 ? Math.min(0.15, 0.025 * n) : 0,
    every: Math.max(0.25, 1.4 - 0.08 * n) / pf,
  };
}

// ------------------------------------------------------------------ maps

export const FLOOR = 0;
/** a tall block (walls) */
export const WALL = 1;
/** a low block (crates): blocks like a wall, drawn lower */
export const CRATE = 2;
/** a gate: floor where the zombies come in */
export const GATE = 3;

export const solid = (code: number) => code === WALL || code === CRATE;

/**
 * The maps are bigger than the screen (the TV camera follows the players). Each one is symmetric:
 * it is written as its top-left quarter (QUARTER_W × QUARTER_H) and mirrored to the right and down.
 */
export const QUARTER_W = 22;
export const QUARTER_H = 13;
export const MAP_W = QUARTER_W * 2;
export const MAP_H = QUARTER_H * 2;

/** '#' wall, 'o' crate, '.' floor, 'Z' gate, 'P' player spawn (floor) – the top-left quarter */
const MAP_QUARTERS = {
  halle: [
    '##########ZZ##########',
    '#.....................',
    '#..oooo...............',
    '#..o.........#####....',
    '#............#........',
    '#.....oo.....#........',
    'Z.....................',
    'Z.....................',
    '#.......####..........',
    '#.......#.............',
    '#..oo...#.......oo....',
    '#.....................',
    '#....................P',
  ],
  kreuzung: [
    '######ZZ##############',
    '#.....................',
    '#..##....##...........',
    '#..##....##...........',
    '#.....................',
    '#.....o........###....',
    '#..............#......',
    'Z.....................',
    'Z.....................',
    '#..###......oo........',
    '#.....................',
    '#........#............',
    '#........#...........P',
  ],
  labor: [
    '######################',
    'Z.......#.............',
    '#.......#.............',
    '#..oo...#...oooo......',
    '#.....................',
    '####..#####......#####',
    '#.....................',
    '#....o................',
    '#....o.........##.....',
    'Z.....................',
    '#.....................',
    '####..#####...........',
    '#....................P',
  ],
} as const;

/** The full rows of a map: the quarter mirrored to the right, then the whole half mirrored down. */
export function mapRows(id: MapId): string[] {
  const top = MAP_QUARTERS[id].map((r) => r + [...r].reverse().join(''));
  return [...top, ...[...top].reverse()];
}
export type MapId = keyof typeof MAP_QUARTERS;
export const MAPS = Object.keys(MAP_QUARTERS) as MapId[];

export interface HordeMap {
  id: MapId;
  w: number;
  h: number;
  tiles: Uint8Array;
  /** player spawn tiles */
  spawns: [number, number][];
  /** gate tiles */
  gates: [number, number][];
}

/** Builds a map from its rows (throws on a broken map – the tests build every one). */
export function buildMap(id: MapId): HordeMap {
  const q = MAP_QUARTERS[id];
  if (q.length !== QUARTER_H || q.some((r) => r.length !== QUARTER_W))
    throw new Error(`horde: map ${id}: the quarter is not ${QUARTER_W} × ${QUARTER_H}`);
  const rows = mapRows(id);
  if (rows.length !== MAP_H || rows.some((r) => r.length !== MAP_W))
    throw new Error(`horde: map ${id} is not ${MAP_W} × ${MAP_H}`);
  const tiles = new Uint8Array(MAP_W * MAP_H);
  const spawns: [number, number][] = [];
  const gates: [number, number][] = [];
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const i = y * MAP_W + x;
      if (ch === '#') tiles[i] = WALL;
      else if (ch === 'o') tiles[i] = CRATE;
      else if (ch === 'Z') {
        tiles[i] = GATE;
        gates.push([x, y]);
      } else {
        tiles[i] = FLOOR;
        if (ch === 'P') spawns.push([x, y]);
      }
    }),
  );
  return { id, w: MAP_W, h: MAP_H, tiles, spawns, gates };
}

/** tiles ⇄ string (one character per tile) */
export const encodeTiles = (t: ArrayLike<number>) =>
  String.fromCharCode(...Array.from(t, (c) => 48 + c));
export const decodeTiles = (s: string) => Uint8Array.from(s, (ch) => ch.charCodeAt(0) - 48);

/** Is the tile at (tx, ty) solid? Outside the map counts as solid. */
export function solidAt(
  tiles: ArrayLike<number>,
  w: number,
  h: number,
  tx: number,
  ty: number,
): boolean {
  if (tx < 0 || ty < 0 || tx >= w || ty >= h) return true;
  return solid(tiles[ty * w + tx]);
}

/**
 * Distances (in steps) from the given tiles to every tile, 4 neighbours, through floor and gates.
 * Unreachable: -1. The zombies walk down this field; the tests use it for the maps.
 */
export function distanceField(
  tiles: ArrayLike<number>,
  w: number,
  h: number,
  from: number[],
  out?: Int16Array,
): Int16Array {
  const d = out ?? new Int16Array(w * h);
  d.fill(-1);
  const q = new Int32Array(w * h);
  let head = 0,
    tail = 0;
  for (const i of from) {
    if (i < 0 || i >= w * h || d[i] >= 0 || solid(tiles[i])) continue;
    d[i] = 0;
    q[tail++] = i;
  }
  while (head < tail) {
    const i = q[head++];
    const x = i % w,
      y = (i - x) / w;
    const nd = d[i] + 1;
    if (x > 0 && d[i - 1] < 0 && !solid(tiles[i - 1])) {
      d[i - 1] = nd;
      q[tail++] = i - 1;
    }
    if (x < w - 1 && d[i + 1] < 0 && !solid(tiles[i + 1])) {
      d[i + 1] = nd;
      q[tail++] = i + 1;
    }
    if (y > 0 && d[i - w] < 0 && !solid(tiles[i - w])) {
      d[i - w] = nd;
      q[tail++] = i - w;
    }
    if (y < h - 1 && d[i + w] < 0 && !solid(tiles[i + w])) {
      d[i + w] = nd;
      q[tail++] = i + w;
    }
  }
  return d;
}

/** Is the straight line from a to b free of solid tiles? (sampled every 0.25 tiles) */
export function lineFree(
  tiles: ArrayLike<number>,
  w: number,
  h: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): boolean {
  const len = Math.hypot(bx - ax, by - ay);
  const n = Math.max(1, Math.ceil(len / 0.25));
  for (let k = 1; k < n; k++) {
    const x = ax + ((bx - ax) * k) / n,
      y = ay + ((by - ay) * k) / n;
    if (solidAt(tiles, w, h, Math.floor(x), Math.floor(y))) return false;
  }
  return true;
}

/** angle (radians) ⇄ 0…63 on the wire */
export const packAngle = (a: number) => ((Math.round((a / (Math.PI * 2)) * 64) % 64) + 64) % 64;
export const unpackAngle = (n: number) => (n / 64) * Math.PI * 2;

// ------------------------------------------------------------------ the wire

/** [x×100, y×100, aim 0…63, flags, hp, maxHp, weapon index, revive progress 0…100] per player, in `order` */
export type PlayerRow = [number, number, number, number, number, number, number, number];
export const P_ALIVE = 1;
export const P_DOWN = 2;
export const P_MOVING = 4;
/** fired during the last tick */
export const P_SHOT = 8;
/** hurt during the last few ticks */
export const P_HURT = 16;
/** not in the arena yet (joined late) */
export const P_WAITING = 32;

/** [id, x×100, y×100, kind index, flags, hp 0…100 %] */
export type ZombieRow = [number, number, number, number, number, number];
export const Z_MOVING = 1;
export const Z_HURT = 2;
export const Z_BITE = 4;
/** the boss is about to charge */
export const Z_WINDUP = 8;
export const Z_CHARGE = 16;

/** [id, x×100, y×100, angle 0…63, weapon index] */
export type BulletRow = [number, number, number, number, number];

export const PICKUPS = ['med', 'ammo'] as const;
export type PickupKind = (typeof PICKUPS)[number];
/** [id, x×100, y×100, kind index] */
export type PickupRow = [number, number, number, number];

export interface HordeTick {
  p: PlayerRow[];
  z: ZombieRow[];
  b: BulletRow[];
  k: PickupRow[];
}

/** the own numbers on the phone: [hp, maxHp, weapon index, ammo (-1 endless), level, xp, xp to the next level] */
export type MeRow = [number, number, number, number, number, number, number];

export interface HordeSettings {
  /** waves to win; 0 = endless */
  waves: number;
  map: MapId | 'random';
  difficulty: Difficulty;
}

export type Phase = 'countdown' | 'fight' | 'break' | 'over';

export interface Hero {
  pid: string;
  level: number;
  xp: number;
  kills: number;
  score: number;
  weapons: WeaponId[];
}

export type HordeHostView =
  | {
      screen: 'intro';
      key: string;
      endsAt: number;
      waves: number;
      map: MapId;
      difficulty: Difficulty;
    }
  | {
      screen: 'play';
      key: string;
      map: MapId;
      w: number;
      h: number;
      tiles: string;
      /** the players: the order of the tick rows */
      order: string[];
      heroes: Hero[];
      wave: number;
      waves: number;
      phase: Phase;
      /** the countdown / the break ends */
      phaseEndsAt: number;
      /** zombies of this wave still to beat */
      left: number;
      boss: boolean;
      /** set once the game is decided */
      result: 'won' | 'lost' | null;
    };

export type HordePlayerView =
  | { screen: 'intro'; key: string }
  | {
      screen: 'play';
      key: string;
      me: string;
      map: MapId;
      w: number;
      h: number;
      tiles: string;
      order: string[];
      wave: number;
      waves: number;
      phase: Phase;
      phaseEndsAt: number;
      alive: boolean;
      down: boolean;
      level: number;
      weapons: WeaponId[];
      weapon: WeaponId;
      result: 'won' | 'lost' | null;
    };

/** what the phone sends: the two sticks, and the weapon switch */
export type HordeMsg =
  | { a: 'in'; mx: number; my: number; ax: number; ay: number }
  | { a: 'weapon'; d: number };

export type HordeHostEvent =
  | ({ e: 'tick' } & HordeTick)
  | { e: 'shot'; pid: string; w: WeaponId }
  | { e: 'boom'; x: number; y: number; r: number }
  | { e: 'kill'; pid: string | null; kind: ZombieKind; x: number; y: number; pts: number }
  | { e: 'hit'; pid: string }
  | { e: 'level'; pid: string; level: number; unlock: WeaponId | null }
  | { e: 'down'; pid: string }
  | { e: 'revive'; pid: string; by: string | null }
  | { e: 'pickup'; pid: string; kind: PickupKind; x: number; y: number }
  | { e: 'wave'; n: number; boss: boolean }
  | { e: 'clear'; n: number }
  | { e: 'summon'; x: number; y: number };

export type HordePlayerEvent =
  | ({ e: 'tick'; me: MeRow } & HordeTick)
  | { e: 'hit' }
  | { e: 'down' }
  | { e: 'revive' }
  | { e: 'level'; level: number; unlock: WeaponId | null }
  | { e: 'pickup'; kind: PickupKind };

export type HordeTypes = {
  host: HordeHostView;
  player: HordePlayerView;
  hostEvent: HordeHostEvent;
  playerEvent: HordePlayerEvent;
  playerMsg: HordeMsg;
};
