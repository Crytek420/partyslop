/**
 * Schnappschuss Spektakel – everybody runs through a Black Forest at the same time and tries to
 * take photos of the others. The phone is the camera: the joystick walks (and turns the camera),
 * tilting the phone points it up or down – the forest has hills, so a player on the slope above
 * needs the camera tilted up. The shutter flashes, then the flash needs a few seconds to charge.
 *
 * This file is shared by the server (simulation, photos) and the TV (drawing): the map is built
 * from a seed with arithmetic only (no sin/exp in decisions), so both sides get the same forest.
 */
import type { PadMsg } from '../controller.ts';

// ------------------------------------------------------------------ sizes (metres, degrees, ms)

export const MAP_W = 120;
export const MAP_H = 80;
export const PLAYER_R = 0.45;
/** camera height above the ground, and the point of a player a photo must see */
export const EYE = 1.6;
export const BODY = 1.1;
/** m/s at full stick */
export const SPEED = 5.2;
/** degrees per second the camera turns towards the stick */
export const TURN = 400;
/** field of view of the camera: horizontal, vertical (full angles) and the range */
export const FOV_H = 56;
/** the photo is 16:9: the vertical field of view follows */
export const FOV_V = 32;
export const RANGE = 24;
/** zoom: holding the shutter charges it up to MAX_ZOOM in ZOOM_MS (narrower view, longer range) */
export const MAX_ZOOM = 3;
export const ZOOM_MS = 1200;
export const MAX_RANGE = 60;
export const TICK_MS = 50;
/** the stick below this only turns (aiming without walking) */
export const AIM_ONLY = 0.32;

// ------------------------------------------------------------------ pickups, items, statuses

/** Boosts take effect at once (a status), items are held (one at a time) and used with the item button. */
export const BOOSTS = ['speed', 'cloak', 'tiny'] as const;
export const ITEMS = ['grenade', 'banana', 'claymore'] as const;
export const PICKUPS = [...BOOSTS, ...ITEMS] as const;
export type Boost = (typeof BOOSTS)[number];
export type Item = (typeof ITEMS)[number];
export type PickupKind = (typeof PICKUPS)[number];
/** A player has at most one status – while it lasts no other status can start. */
export const STATUSES = ['speed', 'cloak', 'tiny', 'slip', 'trap'] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_MS: Record<Status, number> = {
  speed: 10_000,
  cloak: 10_000,
  tiny: 30_000,
  slip: 2_500,
  trap: 5_000,
};
/** walking speed factors */
export const SPEED_BOOST = 1.75;
export const TINY_SPEED = 0.6;
/** a tiny player is half the size: lower, and further away on photos */
export const TINY_SCALE = 0.5;
/** no walking, no photos */
export const STUNNED: readonly Status[] = ['slip', 'trap'];
/** being photographed dazzles: 3 s without moving or shooting (on top of a status, not one) */
export const DAZZLE_MS = 3000;
export const PICKUP_R = 1.1;
export const BANANA_R = 0.8;
export const CLAYMORE_R = 1.8;
/** a dropped banana / placed claymore is armed after this long */
export const ARM_MS = { banana: 800, claymore: 1500 } as const;
export const GRENADE_FUSE = 2600;
export const GRENADE_BLAST = 3.2;
export const GRENADE_MAX_CHARGE_MS = 1000;

/** Where pickups lie (each spot gets a new random pickup some time after it was taken). */
export const PICKUP_SPOTS: [number, number][] = [
  [60, 31],
  [60, 12],
  [60, 69],
  [8, 40],
  [112, 40],
  [30, 8],
  [82, 64],
  [26, 66],
  [96, 30],
  [24, 30],
  [40, 52],
  [76, 24],
  [90, 52],
];

/** Codes on the wire (0 = none). */
export const statusCode = (s: Status | null) => (s ? STATUSES.indexOf(s) + 1 : 0);
export const statusOf = (n: number): Status | null => STATUSES[n - 1] ?? null;
export const itemCode = (i: Item | null) => (i ? ITEMS.indexOf(i) + 1 : 0);
export const itemOf = (n: number): Item | null => ITEMS[n - 1] ?? null;
export const isBoost = (k: string): k is Boost => (BOOSTS as readonly string[]).includes(k);

// ------------------------------------------------------------------ helpers

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Wraps an angle difference to −180 … 180 degrees. */
export function wrap180(d: number): number {
  return ((((d + 180) % 360) + 360) % 360) - 180;
}

/** Deterministic random numbers (mulberry32). */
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

/** Integer hash of a lattice point → 0 … 1. */
function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise (0 … 1) with lattice size `cell`, arithmetic only. */
export function noise(x: number, y: number, cell: number, seed: number): number {
  const gx = x / cell;
  const gy = y / cell;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = smooth(gx - ix);
  const fy = smooth(gy - iy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Distance from a point to a segment. */
export function segDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

const polyDist = (x: number, y: number, pts: number[][]) => {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++)
    best = Math.min(best, segDist(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
  return best;
};

// ------------------------------------------------------------------ the map

export type RectKind = 'mansion' | 'shack' | 'hedge' | 'fence' | 'log' | 'shed';
export type CircleKind = 'tree' | 'pond' | 'rock' | 'well';

/** An axis-aligned block (x0 < x1, y0 < y1) with its height above the ground. */
export interface Rect {
  kind: RectKind;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  h: number;
}

/** A round obstacle: `r` blocks walking, `rv` blocks the view (a fir's crown is wider than its trunk). */
export interface Circle {
  kind: CircleKind;
  x: number;
  y: number;
  r: number;
  rv: number;
  h: number;
  /** look variant (trees: 0 … 2) */
  v: number;
}

/** Flat areas that are only drawn (beds, lawn, courtyard). */
export interface Patch {
  kind: 'lawn' | 'court' | 'beds' | 'veg' | 'flowers';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface SnapMap {
  seed: number;
  rects: Rect[];
  circles: Circle[];
  patches: Patch[];
  paths: number[][][];
  creek: number[][];
  spawns: [number, number][];
  /** circles by grid cell (CELL m) for quick lookups */
  grid: Circle[][];
}

export const MANSION = { x: 60, y: 40, w: 18, h: 12 };
const PLATEAU_H = 5.2;
export const CREEK: number[][] = [
  [46, -2],
  [43, 10],
  [37, 22],
  [33, 33],
  [32, 40],
];
export const POND = { x: 31, y: 44, r: 4.6 };
const CELL = 4;
const GW = Math.ceil(MAP_W / CELL);
const GH = Math.ceil(MAP_H / CELL);

/** Shacks around the mansion: position of the middle, size. */
export const SHACKS: { x: number; y: number; w: number; h: number }[] = [
  { x: 17, y: 13, w: 5.5, h: 4.5 },
  { x: 103, y: 14, w: 5.5, h: 4.5 },
  { x: 15, y: 64, w: 5, h: 4.5 },
  { x: 104, y: 65, w: 6, h: 4.5 },
  { x: 42, y: 70, w: 5, h: 4 },
  { x: 82, y: 9, w: 5, h: 4 },
];

const SPAWNS: [number, number][] = [
  [60, 4],
  [60, 76],
  [5, 40],
  [115, 40],
  [9, 6],
  [111, 74],
  [9, 74],
  [111, 6],
];

/** The hills (gaussians: x, y, radius, height). */
const HILLS: [number, number, number, number][] = [
  [16, 12, 15, 7.5],
  [100, 15, 13, 6.5],
  [100, 64, 15, 8.5],
  [60, 76, 11, 4],
  [4, 36, 11, 5],
  [116, 42, 11, 5.5],
  [82, 26, 8, 3],
  [36, 64, 9, 4.5],
  [18, 68, 10, -2.5],
  [80, 58, 7, 2.5],
];

/** Height of the ground (m) – rolling hills, a valley along the creek, the mansion on its plateau. */
export function heightAt(x: number, y: number, seed = 0): number {
  let h = 0;
  for (const [hx, hy, r, a] of HILLS) {
    const d2 = (x - hx) * (x - hx) + (y - hy) * (y - hy);
    h += a * Math.exp(-d2 / (r * r));
  }
  // some bumps that differ from game to game
  h += (noise(x, y, 11, seed) - 0.5) * 2.2;
  // the creek runs in a little valley down to the pond
  const cd = Math.min(polyDist(x, y, CREEK), Math.hypot(x - POND.x, y - POND.y) - POND.r);
  if (cd < 7) h -= 2.4 * (1 - smooth(clamp(cd / 7, 0, 1)));
  // the plateau of the mansion (an ellipse with a soft edge)
  const e = Math.hypot((x - MANSION.x) / 19, (y - MANSION.y) / 14);
  if (e < 1.7) {
    const w = 1 - smooth(clamp((e - 1) / 0.7, 0, 1));
    h = h + (PLATEAU_H - h) * w;
  }
  return h;
}

const box = (kind: RectKind, x0: number, y0: number, x1: number, y1: number, h: number): Rect => ({
  kind,
  x0: Math.min(x0, x1),
  y0: Math.min(y0, y1),
  x1: Math.max(x0, x1),
  y1: Math.max(y0, y1),
  h,
});

/** A hedge or fence around a rectangle with gaps (side → gap centre along that side, or null = closed, 'open' = no wall). */
function enclosure(
  out: Rect[],
  kind: 'hedge' | 'fence',
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  gaps: Record<'n' | 's' | 'w' | 'e', number | null | 'open'>,
  gap = 3,
) {
  const t = kind === 'hedge' ? 0.9 : 0.3;
  const h = kind === 'hedge' ? 1.35 : 1.0;
  const side = (
    g: number | null | 'open',
    a0: number,
    a1: number,
    make: (s: number, e: number) => Rect,
  ) => {
    if (g === 'open') return;
    if (g === null) return void out.push(make(a0, a1));
    if (g - gap / 2 > a0) out.push(make(a0, g - gap / 2));
    if (g + gap / 2 < a1) out.push(make(g + gap / 2, a1));
  };
  side(gaps.n, x0, x1, (s, e) => box(kind, s, y0, e, y0 + t, h));
  side(gaps.s, x0, x1, (s, e) => box(kind, s, y1 - t, e, y1, h));
  side(gaps.w, y0, y1, (s, e) => box(kind, x0, s, x0 + t, e, h));
  side(gaps.e, y0, y1, (s, e) => box(kind, x1 - t, s, x1, e, h));
}

/** Builds the whole map from a seed (the same on the server and the TV). */
export function buildMap(seed: number): SnapMap {
  const rects: Rect[] = [];
  const circles: Circle[] = [];
  const patches: Patch[] = [];
  const M = MANSION;
  const mx0 = M.x - M.w / 2,
    my0 = M.y - M.h / 2,
    mx1 = M.x + M.w / 2,
    my1 = M.y + M.h / 2;

  // the mansion: main house and two side wings
  rects.push(box('mansion', mx0, my0, mx1, my1, 10));
  rects.push(box('mansion', mx0 - 3, my0 + 2, mx0, my1 - 2, 7));
  rects.push(box('mansion', mx1, my0 + 2, mx1 + 3, my1 - 2, 7));
  patches.push({ kind: 'lawn', x0: M.x - 20, y0: M.y - 15, x1: M.x + 20, y1: M.y + 15 });
  patches.push({ kind: 'court', x0: M.x - 6, y0: my1, x1: M.x + 6, y1: my1 + 4 });
  circles.push({ kind: 'well', x: M.x, y: my1 + 6.5, r: 0.9, rv: 0.9, h: 1.0, v: 0 });

  // the gardens: rose garden in the north, kitchen garden in the south, hedge maze in the east,
  // the orchard by the pond in the west
  enclosure(rects, 'hedge', 49, 17, 71, 28.5, { n: 60, s: 'open', w: 22.5, e: 22.5 });
  patches.push({ kind: 'flowers', x0: 51, y0: 19, x1: 69, y1: 27 });
  enclosure(rects, 'fence', 50, 51.5, 70, 61, { n: 'open', s: 60, w: 56, e: 56 });
  patches.push({ kind: 'veg', x0: 51, y0: 53, x1: 69, y1: 60 });
  // the little hedge maze: outer ring and two inner walls
  enclosure(rects, 'hedge', 74, 31, 86, 49, { n: 80, s: 80, w: 40, e: 40 }, 2.6);
  rects.push(box('hedge', 77, 35, 83, 35.9, 1.35));
  rects.push(box('hedge', 77, 44.1, 83, 45, 1.35));
  rects.push(box('hedge', 79.6, 38, 80.4, 42, 1.35));
  patches.push({ kind: 'beds', x0: 36, y0: 31, x1: 46, y1: 39 });
  enclosure(rects, 'fence', 36, 31, 46, 39, { n: 41, s: 41, w: 'open', e: 35 });

  // shacks with a small fenced garden each, and a woodshed
  for (const s of SHACKS) {
    rects.push(box('shack', s.x - s.w / 2, s.y - s.h / 2, s.x + s.w / 2, s.y + s.h / 2, 3.6));
    const gx = s.x < M.x ? s.x + s.w / 2 + 0.6 : s.x - s.w / 2 - 6.6;
    enclosure(
      rects,
      'fence',
      gx,
      s.y - 2.5,
      gx + 6,
      s.y + 2.5,
      { n: null, s: gx + 3, w: s.x < M.x ? 'open' : null, e: s.x < M.x ? null : 'open' },
      2,
    );
    patches.push({ kind: 'beds', x0: gx + 0.6, y0: s.y - 1.9, x1: gx + 5.4, y1: s.y + 1.9 });
  }

  // paths from the mansion to the shacks and out of the forest
  const paths: number[][][] = [
    [
      [M.x, my1 + 4],
      [M.x, MAP_H],
    ],
    [
      [M.x, my0],
      [M.x, 28.5],
      [M.x, 17],
      [M.x, 0],
    ],
    [
      [mx0 - 3, M.y],
      [46, M.y],
      [36, 35],
      [24, 30],
      [17, 13],
    ],
    [
      [mx1 + 3, M.y],
      [74, M.y],
      [86, M.y],
      [96, 30],
      [103, 14],
    ],
    [
      [M.x, 66],
      [42, 70],
      [26, 66],
      [15, 64],
    ],
    [
      [M.x, 66],
      [80, 66],
      [104, 65],
    ],
    [
      [M.x, 10],
      [82, 9],
      [103, 14],
    ],
    [
      [0, 40],
      [24, 30],
    ],
    [
      [86, M.y],
      [MAP_W, 40],
    ],
    [
      [M.x, 10],
      [30, 8],
      [17, 13],
    ],
  ];

  // the forest: firs on a jittered grid, thinned by noise into thickets and clearings – the
  // corridors between the thickets are the maze
  const r = rng(seed);
  const keepOut = (x: number, y: number): boolean => {
    if (x < 1 || y < 1 || x > MAP_W - 1 || y > MAP_H - 1) return true;
    if (Math.hypot((x - M.x) / 22, (y - M.y) / 17) < 1) return true;
    for (const p of paths) if (polyDist(x, y, p) < 2.6) return true;
    if (polyDist(x, y, CREEK) < 1.8 || Math.hypot(x - POND.x, y - POND.y) < POND.r + 1.6)
      return true;
    for (const b of rects)
      if (x > b.x0 - 2 && x < b.x1 + 2 && y > b.y0 - 2 && y < b.y1 + 2) return true;
    // no firs in the flower beds
    for (const p of patches)
      if (p.kind !== 'lawn' && x > p.x0 - 1.5 && x < p.x1 + 1.5 && y > p.y0 - 1.5 && y < p.y1 + 1.5)
        return true;
    for (const [sx, sy] of SPAWNS) if (Math.hypot(x - sx, y - sy) < 3.5) return true;
    for (const [sx, sy] of PICKUP_SPOTS) if (Math.hypot(x - sx, y - sy) < 2.5) return true;
    return false;
  };
  const STEP = 3;
  for (let gy = 0; gy * STEP < MAP_H; gy++) {
    for (let gx = 0; gx * STEP < MAP_W; gx++) {
      const x = gx * STEP + 1.5 + (r() - 0.5) * 1.8;
      const y = gy * STEP + 1.5 + (r() - 0.5) * 1.8;
      const dense = noise(x, y, 13, seed + 1) * 0.75 + noise(x, y, 5, seed + 2) * 0.35;
      const roll = r();
      const variant = Math.floor(r() * 3);
      if (dense < 0.42 || roll > dense * 1.2 || keepOut(x, y)) continue;
      circles.push({ kind: 'tree', x, y, r: 0.35, rv: 1.0, h: 9, v: variant });
    }
  }
  // rocks and fallen trunks in the forest
  for (let i = 0; i < 26; i++) {
    const x = 4 + r() * (MAP_W - 8);
    const y = 4 + r() * (MAP_H - 8);
    const kind = r() < 0.5 ? 'rock' : 'log';
    const len = 3 + r() * 2.5;
    const across = r() < 0.5;
    if (
      keepOut(x, y) ||
      circles.some((c) => Math.hypot(c.x - x, c.y - y) < (kind === 'log' ? len / 2 + 1 : 2))
    )
      continue;
    if (kind === 'rock')
      circles.push({ kind: 'rock', x, y, r: 0.9, rv: 0.9, h: 1.2, v: Math.floor(r() * 3) });
    else
      rects.push(
        across
          ? box('log', x - len / 2, y - 0.35, x + len / 2, y + 0.35, 0.7)
          : box('log', x - 0.35, y - len / 2, x + 0.35, y + len / 2, 0.7),
      );
  }
  circles.push({ kind: 'pond', x: POND.x, y: POND.y, r: POND.r, rv: 0, h: 0, v: 0 });

  const grid: Circle[][] = Array.from({ length: GW * GH }, () => []);
  for (const c of circles) {
    const R = Math.max(c.r, c.rv);
    for (let cy = Math.floor((c.y - R) / CELL); cy <= Math.floor((c.y + R) / CELL); cy++) {
      for (let cx = Math.floor((c.x - R) / CELL); cx <= Math.floor((c.x + R) / CELL); cx++) {
        if (cx >= 0 && cy >= 0 && cx < GW && cy < GH) grid[cy * GW + cx].push(c);
      }
    }
  }
  return { seed, rects, circles, patches, paths, creek: CREEK, spawns: SPAWNS, grid };
}

/** Circles near a point (within `R` m). */
function near(map: SnapMap, x: number, y: number, R: number): Circle[] {
  const out = new Set<Circle>();
  for (let cy = Math.floor((y - R) / CELL); cy <= Math.floor((y + R) / CELL); cy++) {
    for (let cx = Math.floor((x - R) / CELL); cx <= Math.floor((x + R) / CELL); cx++) {
      if (cx >= 0 && cy >= 0 && cx < GW && cy < GH)
        for (const c of map.grid[cy * GW + cx]) out.add(c);
    }
  }
  return [...out];
}

/** In the shallow creek (slower)? */
export function inCreek(x: number, y: number): boolean {
  return polyDist(x, y, CREEK) < 0.9;
}

// ------------------------------------------------------------------ movement

export interface Mover {
  x: number;
  y: number;
  /** direction of the camera (degrees, 0 = east, 90 = south – screen coordinates) */
  yaw: number;
  /** camera pitch (degrees, + = up) */
  pitch: number;
  moving: boolean;
  /** camera zoom (1 … MAX_ZOOM) */
  zoom?: number;
}

/** Someone who can be on a photo (scale: tiny players are smaller). */
export type Target = Mover & { pid: string; scale?: number };

/** Pushes a point out of every obstacle (walls of the map too). */
export function collide(map: SnapMap, p: { x: number; y: number }) {
  for (let it = 0; it < 3; it++) {
    for (const c of near(map, p.x, p.y, 6)) {
      const R = c.r + PLAYER_R;
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      const d = Math.hypot(dx, dy);
      if (d >= R) continue;
      if (d < 1e-6) {
        p.x += R;
        continue;
      }
      p.x = c.x + (dx / d) * R;
      p.y = c.y + (dy / d) * R;
    }
    for (const b of map.rects) {
      const x0 = b.x0 - PLAYER_R,
        x1 = b.x1 + PLAYER_R,
        y0 = b.y0 - PLAYER_R,
        y1 = b.y1 + PLAYER_R;
      if (p.x <= x0 || p.x >= x1 || p.y <= y0 || p.y >= y1) continue;
      // out on the nearest side
      const out = [p.x - x0, x1 - p.x, p.y - y0, y1 - p.y];
      const m = Math.min(...out);
      if (m === out[0]) p.x = x0;
      else if (m === out[1]) p.x = x1;
      else if (m === out[2]) p.y = y0;
      else p.y = y1;
    }
    p.x = clamp(p.x, PLAYER_R, MAP_W - PLAYER_R);
    p.y = clamp(p.y, PLAYER_R, MAP_H - PLAYER_R);
  }
}

/**
 * One step of a player: the stick turns the camera towards its direction and walks (a light push
 * only turns – for aiming); uphill is slower, downhill a bit faster, the creek slows down.
 */
export function step(
  map: SnapMap,
  m: Mover,
  stick: { x: number; y: number; p: number },
  dt: number,
  speed = 1,
) {
  m.pitch = clamp(stick.p, -45, 45);
  const mag = Math.min(1, Math.hypot(stick.x, stick.y));
  m.moving = false;
  if (mag < 0.12) return;
  const want = (Math.atan2(stick.y, stick.x) * 180) / Math.PI;
  const d = wrap180(want - m.yaw);
  const turn = TURN * dt;
  m.yaw = wrap180(m.yaw + clamp(d, -turn, turn));
  if (mag < AIM_ONLY) return;
  const f = (mag - AIM_ONLY) / (1 - AIM_ONLY);
  const rad = (want * Math.PI) / 180;
  const dist = SPEED * speed * (0.35 + 0.65 * f) * dt;
  const nx = m.x + Math.cos(rad) * dist;
  const ny = m.y + Math.sin(rad) * dist;
  const grade = (heightAt(nx, ny, map.seed) - heightAt(m.x, m.y, map.seed)) / Math.max(1e-6, dist);
  let k = clamp(1 - grade * 0.7, 0.45, 1.2);
  if (inCreek(m.x, m.y)) k *= 0.6;
  const p = { x: m.x + Math.cos(rad) * dist * k, y: m.y + Math.sin(rad) * dist * k };
  collide(map, p);
  m.moving = Math.hypot(p.x - m.x, p.y - m.y) > 1e-4;
  m.x = p.x;
  m.y = p.y;
}

// ------------------------------------------------------------------ view

/**
 * Is the line from a (height za above sea level) to b (zb) free? Blocked by the ground, by tree
 * crowns, buildings and hedges that reach higher than the line where it crosses them.
 */
export function lineOfSight(
  map: SnapMap,
  ax: number,
  ay: number,
  za: number,
  bx: number,
  by: number,
  zb: number,
): boolean {
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 1e-6) return true;
  const n = Math.ceil(len / 0.5);
  // the ground in between (not right at the ends)
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const z = za + (zb - za) * t;
    if (heightAt(ax + (bx - ax) * t, ay + (by - ay) * t, map.seed) + 0.15 > z) return false;
  }
  const zAt = (t: number) => za + (zb - za) * t;
  // circles: the closest point of the line to the centre
  const cand = new Set<Circle>();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    for (const c of near(map, ax + (bx - ax) * t, ay + (by - ay) * t, 1.5)) cand.add(c);
  }
  for (const c of cand) {
    if (c.rv <= 0) continue;
    const t = clamp(((c.x - ax) * (bx - ax) + (c.y - ay) * (by - ay)) / (len * len), 0, 1);
    const px = ax + (bx - ax) * t;
    const py = ay + (by - ay) * t;
    if (Math.hypot(px - c.x, py - c.y) >= c.rv) continue;
    if (zAt(t) < heightAt(c.x, c.y, map.seed) + c.h) return false;
  }
  // blocks: slab test, compared with the height of the line inside the block
  for (const b of map.rects) {
    let t0 = 0,
      t1 = 1;
    const dx = bx - ax,
      dy = by - ay;
    const slab = (p: number, d: number, lo: number, hi: number) => {
      if (Math.abs(d) < 1e-9) return p > lo && p < hi;
      let u0 = (lo - p) / d,
        u1 = (hi - p) / d;
      if (u0 > u1) [u0, u1] = [u1, u0];
      t0 = Math.max(t0, u0);
      t1 = Math.min(t1, u1);
      return t0 < t1;
    };
    if (!slab(ax, dx, b.x0, b.x1) || !slab(ay, dy, b.y0, b.y1)) continue;
    const top = heightAt((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, map.seed) + b.h;
    if (Math.min(zAt(t0), zAt(t1)) < top) return false;
  }
  return true;
}

/** Where a target appears in the camera: −1 … 1 is inside the frame (hx: + = right, vy: + = up). */
export interface Sighting {
  pid: string;
  hx: number;
  vy: number;
  dist: number;
  /** the target looks towards the camera */
  front: boolean;
  /** nothing in between */
  clear: boolean;
}

/** The field of view (full angles, degrees) and range of a camera with this zoom. */
export function lens(zoom = 1): { fovH: number; fovV: number; range: number } {
  const z = clamp(zoom, 1, MAX_ZOOM);
  return { fovH: FOV_H / z, fovV: FOV_V / z, range: Math.min(MAX_RANGE, RANGE * z) };
}

/** Where `t` is seen from the camera of `m` (null: behind or too far). */
export function sight(map: SnapMap, m: Mover, t: Target, maxH = 1.6): Sighting | null {
  const { fovH, fovV, range } = lens(m.zoom);
  const dx = t.x - m.x;
  const dy = t.y - m.y;
  const dist = Math.hypot(dx, dy);
  if (dist > range || dist < 0.3) return null;
  const bearing = (Math.atan2(dy, dx) * 180) / Math.PI;
  const hx = wrap180(bearing - m.yaw) / (fovH / 2);
  if (Math.abs(hx) > maxH) return null;
  const za = heightAt(m.x, m.y, map.seed) + EYE;
  const zb = heightAt(t.x, t.y, map.seed) + BODY * (t.scale ?? 1);
  const vert = (Math.atan2(zb - za, dist) * 180) / Math.PI;
  const vy = (vert - m.pitch) / (fovV / 2);
  // the target faces the camera when it looks back along the line (within 70°)
  const front = Math.abs(wrap180(t.yaw - (bearing + 180))) < 70;
  return { pid: t.pid, hx, vy, dist, front, clear: lineOfSight(map, m.x, m.y, za, t.x, t.y, zb) };
}

/** Points per player on a photo: a fixed part, plus 2 per level of distance and of aim (1 … 5 each). */
export const POINTS = { base: 10, level: 2 } as const;

/** Apparent distance (m) → level 1 … 5 (zoom brings them closer, tiny players look further away). */
export function distLevel(dist: number, zoom = 1, scale = 1): number {
  const d = dist / zoom / scale;
  return d <= 5 ? 5 : d <= 9 ? 4 : d <= 13 ? 3 : d <= 18 ? 2 : 1;
}

/** How central in the frame (0 = middle, 1 = edge) → level 1 … 5. */
export function aimLevel(hx: number, vy: number): number {
  const r = Math.hypot(hx, vy);
  return r < 0.15 ? 5 : r < 0.3 ? 4 : r < 0.5 ? 3 : r < 0.75 ? 2 : 1;
}

export interface Caught {
  pid: string;
  front: boolean;
  /** distance level and aim level (1 … 5) */
  dist: number;
  aim: number;
  /** the first photo of this player: it counts (later photos of the same player don't) */
  counted: boolean;
  pts: number;
}

/**
 * Everybody the camera of `m` catches right now. A photo is kept when at least one player on it
 * has not been photographed before; only those players score.
 */
export function photo(
  map: SnapMap,
  m: Mover,
  others: Target[],
  album: Set<string>,
): { caught: Caught[]; kept: boolean } {
  const caught: Caught[] = [];
  for (const t of others) {
    const s = sight(map, m, t, 1);
    if (!s || !s.clear || Math.abs(s.vy) > 1) continue;
    const counted = !album.has(t.pid);
    const dist = distLevel(s.dist, m.zoom ?? 1, t.scale ?? 1);
    const aim = aimLevel(s.hx, s.vy);
    caught.push({
      pid: t.pid,
      front: s.front,
      dist,
      aim,
      counted,
      pts: counted ? POINTS.base + POINTS.level * (dist + aim) : 0,
    });
  }
  return { caught, kept: caught.some((c) => c.counted) };
}

// ------------------------------------------------------------------ contract

export interface SnapSettings {
  /** seconds of the round */
  duration: number;
  /** seconds the flash needs to charge after a photo */
  cooldown: number;
  /** pickups on the map at all, which ones, and how fast a taken one comes back (s) */
  items: boolean;
  pickups: PickupKind[];
  respawn: number;
}

/**
 * A player on the field (tick), in `order`: [x, y, yaw, pitch, moving 0/1, flash ready 0/1,
 * zoom ×10, status code, item code, dazzled 0/1].
 */
export type TickRow = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** A grenade in flight: [id, x, y, height above the ground]. */
export type GrenadeRow = [number, number, number, number];

/** Somebody on a photo, as they stood: [pid, x, y, yaw, scale]. */
export type SceneRow = [string, number, number, number, number];

export interface PhotoInfo {
  id: number;
  pid: string;
  x: number;
  y: number;
  yaw: number;
  pitch: number;
  zoom: number;
  caught: Caught[];
  /** the points of this photo – revealed at the end (0 on the TV while the round runs) */
  pts: number;
  /** at least one new player on it (discarded photos are not shown at the end) */
  kept: boolean;
  /** everybody visible around (for drawing the picture) */
  scene: SceneRow[];
}

export interface Pickup {
  spot: number;
  kind: PickupKind;
}

export interface Hazard {
  id: number;
  kind: 'banana' | 'claymore';
  x: number;
  y: number;
  owner: string;
  armed: boolean;
}

export type SnapHostView =
  | {
      screen: 'intro';
      key: string;
      endsAt: number;
      duration: number;
      cooldown: number;
      pickups: PickupKind[];
    }
  | {
      screen: 'field';
      key: string;
      seed: number;
      endsAt: number;
      order: string[];
      /** pid → kept photos so far */
      kept: Record<string, number>;
      /** pid → points so far */
      scores: Record<string, number>;
      /** pid → the players they have photographed at least once */
      album: Record<string, string[]>;
      /** the last photos (newest last) */
      photos: PhotoInfo[];
      pickups: Pickup[];
      done: boolean;
    }
  | {
      screen: 'show';
      key: string;
      seed: number;
      order: string[];
      /** all kept photos, by player */
      photos: PhotoInfo[];
      idx: number;
      /** rate: the points count up (2 s), hold: the picture stays (3 s) */
      stage: 'rate' | 'hold';
      /** who pressed stop (the show waits) */
      paused: string | null;
      /** points shown so far per player (the current photo included once it was rated) */
      totals: Record<string, number>;
      final: boolean;
    };

export type SnapPlayerView =
  | { screen: 'intro'; key: string; cooldown: number }
  | {
      screen: 'play';
      key: string;
      /** the own pid, the map and the order of the tick rows */
      me: string;
      seed: number;
      order: string[];
      endsAt: number;
      kept: number;
      score: number;
      /** server time when the flash is charged again (0: ready) */
      readyAt: number;
      cooldown: number;
      album: string[];
      others: string[];
      item: Item | null;
      status: Status | null;
      statusUntil: number;
      pickups: Pickup[];
      hazards: Hazard[];
      done: boolean;
    }
  | {
      screen: 'show';
      key: string;
      owner: string;
      idx: number;
      count: number;
      caught: Caught[];
      pts: number;
      paused: string | null;
      final: boolean;
      total: number;
    };

export type SnapMsg =
  | PadMsg
  | { a: 'shoot' }
  /** use the held item (power 0 … 1: how long the grenade throw was charged) */
  | { a: 'use'; power?: number }
  /** the slideshow at the end: stop / go on */
  | { a: 'stop' };

export type SnapHostEvent =
  | ({ e: 'photo' } & PhotoInfo)
  | { e: 'pickup'; pid: string; kind: PickupKind; spot: number }
  | { e: 'boom'; x: number; y: number; hits: string[]; respawn: [string, number, number][] }
  | { e: 'trip'; pid: string; kind: 'banana' | 'claymore'; x: number; y: number }
  | { e: 'throw'; pid: string };

/** Viewfinder row (bots): [pid, hx, vy, metres, front 0/1] (only players with a clear line). */
export type ViewRow = [string, number, number, number, number];

/** Who the camera of `m` could get (near the frame, nothing in between) – the bots aim with it. */
export function viewRows(map: SnapMap, m: Mover, others: Target[]): ViewRow[] {
  const out: ViewRow[] = [];
  for (const t of others) {
    const s = sight(map, m, t, 1.6);
    if (!s || !s.clear || Math.abs(s.vy) > 3) continue;
    out.push([
      t.pid,
      Math.round(s.hx * 100) / 100,
      Math.round(s.vy * 100) / 100,
      Math.round(s.dist),
      s.front ? 1 : 0,
    ]);
  }
  return out;
}

export type SnapPlayerEvent =
  /** where everybody is, 20 times per second */
  | { e: 'tick'; s: TickRow[]; g: GrenadeRow[] }
  /** somebody's flash went off / a grenade exploded (every phone shows it in the forest) */
  | { e: 'flash'; pid: string }
  | { e: 'boom'; x: number; y: number }
  | { e: 'shot'; caught: Caught[]; kept: boolean }
  | { e: 'snapped'; by: string; front: boolean }
  | { e: 'hit'; by: string }
  | { e: 'trip'; kind: 'banana' | 'claymore' };

export type SnapTypes = {
  host: SnapHostView;
  player: SnapPlayerView;
  hostEvent: SnapHostEvent;
  playerEvent: SnapPlayerEvent;
  playerMsg: SnapMsg;
};
