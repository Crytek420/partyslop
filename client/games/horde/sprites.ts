/**
 * The pixel art of Hordenalarm, drawn into canvases. One "logical" pixel here is one pixel of the
 * avatars (pixel.ts), so the players' own avatars and the zombies have the same pixel size; a tile
 * is T = 32 of them. The maps look like a laser-tag hall: a dark floor with a faint grid, plain
 * blocks with neon edges, one neon colour per map. Blocks are drawn from a slanted view: a top
 * face that reaches up into the tile above and a darker front face.
 */
import { outline, shade } from '/js/common/pixel.js';
import type { MapId, PickupKind, WeaponId, ZombieKind } from '/shared/games/horde.js';

export const T = 32;
/** how far a wall reaches up into the tile above (its top face is a full tile) */
export const WALL_UP = 16;
export const CRATE_UP = 8;

export interface Theme {
  floor: [string, string];
  grid: string;
  neon: string;
  neon2: string;
  top: string;
  front: string;
  crateTop: string;
  crateFront: string;
}

export const THEMES: Record<MapId, Theme> = {
  halle: {
    floor: ['#161a2e', '#141829'],
    grid: '#232a48',
    neon: '#3ee0ff',
    neon2: '#ffd23f',
    top: '#2b3358',
    front: '#1a1f38',
    crateTop: '#3a3150',
    crateFront: '#241e33',
  },
  kreuzung: {
    floor: ['#1d1424', '#1a1220'],
    grid: '#2e1f3a',
    neon: '#ff4fd8',
    neon2: '#3ee0ff',
    top: '#3d2450',
    front: '#241530',
    crateTop: '#2a3550',
    crateFront: '#1a2236',
  },
  labor: {
    floor: ['#10201c', '#0e1c19'],
    grid: '#1b3530',
    neon: '#6fff7a',
    neon2: '#ff9a3c',
    top: '#1f4038',
    front: '#132822',
    crateTop: '#40331f',
    crateFront: '#2a2114',
  },
};

export function canvasOf(
  w: number,
  h: number,
  draw: (c: CanvasRenderingContext2D) => void,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  draw(ctx);
  return c;
}

const px = (c: CanvasRenderingContext2D, color: string, x: number, y: number, w = 1, h = 1) => {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
};

// ------------------------------------------------------------------ the map

/** A floor tile: dark, a faint grid line on two edges, a few specks. */
export function floorCanvas(th: Theme, v: number): HTMLCanvasElement {
  return canvasOf(T, T, (c) => {
    px(c, th.floor[v], 0, 0, T, T);
    px(c, th.grid, 0, 0, T, 1);
    px(c, th.grid, 0, 0, 1, T);
    px(c, th.grid, 15, 15, 2, 2);
    if (v) px(c, th.grid, 6, 24, 1, 1);
    else px(c, th.grid, 25, 7, 1, 1);
  });
}

/** A gate: where the zombies come in – a glowing red hatch with hazard stripes. */
export function gateCanvas(th: Theme, f: number): HTMLCanvasElement {
  return canvasOf(T, T, (c) => {
    px(c, th.floor[0], 0, 0, T, T);
    px(c, '#2a0a0a', 2, 2, T - 4, T - 4);
    for (let i = -T; i < T; i += 8) {
      for (let k = 0; k < 4; k++) {
        for (let y = 2; y < T - 2; y++) {
          const x = i + k + y;
          if (x >= 2 && x < T - 2) px(c, '#5a1a10', x, y, 1, 1);
        }
      }
    }
    const glow = f ? '#ff5a3a' : '#c0381c';
    px(c, glow, 2, 2, T - 4, 2);
    px(c, glow, 2, T - 4, T - 4, 2);
    px(c, glow, 2, 2, 2, T - 4);
    px(c, glow, T - 4, 2, 2, T - 4);
  });
}

/**
 * A wall block: 32 wide, 48 high – the top face (a full tile, it reaches WALL_UP into the tile
 * above) with neon edges, then the darker front face with a neon stripe. `open` says which
 * neighbours are not walls (bit 1 up, 2 right, 4 down, 8 left): only there the edges glow.
 */
export function wallCanvas(th: Theme, open: number): HTMLCanvasElement {
  return canvasOf(T, T + WALL_UP, (c) => {
    const topH = T;
    px(c, th.top, 0, 0, T, topH);
    // a faint panel pattern on the top
    px(c, shade(th.top, 1.12), 4, 4, T - 8, 1);
    px(c, shade(th.top, 0.9), 4, topH - 5, T - 8, 1);
    if (open & 1) px(c, th.neon, 0, 0, T, 2);
    if (open & 2) px(c, th.neon, T - 2, 0, 2, topH);
    if (open & 8) px(c, th.neon, 0, 0, 2, topH);
    if (open & 4) {
      // the front face is only visible where the block below is not a wall
      px(c, th.neon, 0, topH - 2, T, 2);
      px(c, th.front, 0, topH, T, WALL_UP);
      px(c, shade(th.front, 0.75), 0, T + WALL_UP - 2, T, 2);
      px(c, shade(th.neon, 0.55), 0, topH + 6, T, 1);
      for (let x = 3; x < T; x += 8) px(c, shade(th.front, 1.25), x, topH + 9, 3, 3);
    } else px(c, th.top, 0, topH, T, WALL_UP);
  });
}

/** A crate: a lower block (it reaches CRATE_UP into the tile above), with the second neon colour. */
export function crateCanvas(th: Theme): HTMLCanvasElement {
  const top = T - 10;
  return canvasOf(T, T + CRATE_UP, (c) => {
    px(c, '#000000', 1, 1, T - 2, T + CRATE_UP - 1);
    px(c, th.crateTop, 2, 2, T - 4, top - 2);
    px(c, th.neon2, 2, 2, T - 4, 1);
    px(c, shade(th.neon2, 0.7), 2, 2, 1, top - 2);
    px(c, shade(th.neon2, 0.7), T - 3, 2, 1, top - 2);
    // an X on the lid
    for (let i = 0; i < top - 8; i++) {
      px(c, shade(th.crateTop, 1.25), 6 + Math.round((i * (T - 12)) / (top - 8)), 5 + i, 2, 1);
      px(c, shade(th.crateTop, 1.25), T - 8 - Math.round((i * (T - 12)) / (top - 8)), 5 + i, 2, 1);
    }
    px(c, th.crateFront, 2, top, T - 4, T + CRATE_UP - top - 1);
    px(c, th.neon2, 2, top, T - 4, 1);
    px(c, shade(th.crateFront, 0.7), 2, T + CRATE_UP - 3, T - 4, 2);
  });
}

// ------------------------------------------------------------------ zombies

export interface ZombieLook {
  w: number;
  h: number;
  skin: string;
  shirt: string;
  pants: string;
  eye: string;
}

export const ZLOOK: Record<ZombieKind, ZombieLook> = {
  walker: { w: 26, h: 39, skin: '#8fbf6a', shirt: '#4f6a9a', pants: '#3a3a4a', eye: '#ff3030' },
  runner: { w: 24, h: 36, skin: '#b0c88a', shirt: '#a03a3a', pants: '#2a2a2a', eye: '#ffe14d' },
  brute: { w: 36, h: 48, skin: '#6f9a6a', shirt: '#5a4a7a', pants: '#3a2a3a', eye: '#ff3030' },
  boss: { w: 58, h: 68, skin: '#a05a5a', shirt: '#3a1a1a', pants: '#2a1a14', eye: '#ffe14d' },
};

/** the frames of a zombie sheet: two steps of walking, biting */
export const ZFRAMES = 3;

/**
 * A zombie sheet (facing right): a big head with hollow eyes, a torn shirt, arms stretched out in
 * front, two legs. Frames: step A, step B, bite (arms up, mouth open). The bigger kinds are the
 * same figure, wider; the boss gets spikes on its back.
 */
export function zombieSheet(kind: ZombieKind): HTMLCanvasElement {
  const L = ZLOOK[kind];
  const sheet = document.createElement('canvas');
  sheet.width = L.w * ZFRAMES;
  sheet.height = L.h;
  const g = sheet.getContext('2d')!;
  for (let f = 0; f < ZFRAMES; f++) {
    const one = canvasOf(L.w, L.h, (c) => paintZombie(c, kind, L, f));
    outline(one.getContext('2d')!, L.w, L.h);
    g.drawImage(one, f * L.w, 0);
  }
  return sheet;
}

function paintZombie(c: CanvasRenderingContext2D, kind: ZombieKind, L: ZombieLook, f: number) {
  // proportions from the walker (30 × 46), scaled to the kind
  const sx = (L.w - 2) / 28,
    sy = (L.h - 2) / 44;
  const r = (color: string, x: number, y: number, w: number, h: number) =>
    px(
      c,
      color,
      Math.round(1 + x * sx),
      Math.round(1 + y * sy),
      Math.max(1, Math.round(w * sx)),
      Math.max(1, Math.round(h * sy)),
    );
  const dark = shade(L.skin, 0.72);
  const bite = f === 2;
  const lf = f === 0 ? -2 : f === 1 ? 2 : 0;
  // legs (one forward, one back)
  r(L.pants, 9 + lf, 32, 5, 10);
  r(L.pants, 15 - lf, 32, 5, 10);
  r(shade(L.pants, 0.6), 9 + lf, 41, 6, 3);
  r(shade(L.pants, 0.6), 15 - lf, 41, 6, 3);
  // the back arm (behind the body)
  r(dark, 14, bite ? 15 : 19, 13, 4);
  // the body: a torn shirt
  r(L.shirt, 7, 18, 15, 15);
  r(shade(L.shirt, 1.2), 7, 18, 15, 2);
  r(shade(L.shirt, 0.7), 8, 30, 3, 3);
  r(L.skin, 16, 27, 3, 3);
  r(shade(L.shirt, 0.7), 19, 31, 3, 2);
  if (kind === 'boss') {
    // spikes on the back
    for (const y of [16, 22, 28]) r('#e8e0d0', 3, y, 4, 3);
  }
  // the head: a little forward, hollow eyes, a crooked mouth
  r(L.skin, 9, 2, 16, 16);
  r(dark, 9, 14, 16, 4);
  r(shade(L.skin, 1.15), 10, 3, 9, 2);
  r('#1a1a1a', 18, 7, 4, 4);
  r(L.eye, 19, 8, 2, 2);
  r('#1a1a1a', 12, 7, 3, 3);
  r(L.eye, 13, 8, 1, 1);
  r('#2a0a0a', 17, bite ? 12 : 13, 7, bite ? 4 : 2);
  if (bite) r('#f0e8d0', 18, 12, 1, 1);
  // hair tufts
  r(shade(L.skin, 0.5), 11, 1, 3, 2);
  r(shade(L.skin, 0.5), 16, 0, 2, 3);
  // the front arm, stretched out (up when biting)
  r(L.skin, 14, bite ? 14 : 20, 14, 4);
  r(dark, 26, bite ? 13 : 19, 2, 5);
}

// ------------------------------------------------------------------ weapons and pickups

/** A gun as it lies in the hand, pointing right (the grip at the left). */
export function gunCanvas(w: WeaponId): HTMLCanvasElement {
  const dims: Record<WeaponId, [number, number]> = {
    pistol: [12, 7],
    smg: [16, 8],
    shotgun: [22, 7],
    rifle: [26, 7],
    launcher: [22, 10],
  };
  const [W, H] = dims[w];
  const c = canvasOf(W, H, (g) => {
    const m = '#3a3a46',
      l = '#6a6a7a',
      wood = '#8a5a2a';
    switch (w) {
      case 'pistol':
        px(g, m, 1, 1, 10, 3);
        px(g, l, 1, 1, 10, 1);
        px(g, m, 2, 4, 3, 2);
        break;
      case 'smg':
        px(g, m, 1, 1, 14, 3);
        px(g, l, 1, 1, 14, 1);
        px(g, m, 3, 4, 3, 3);
        px(g, m, 8, 4, 2, 3);
        break;
      case 'shotgun':
        px(g, wood, 1, 2, 7, 3);
        px(g, m, 7, 1, 14, 2);
        px(g, l, 7, 1, 14, 1);
        px(g, wood, 10, 3, 6, 2);
        break;
      case 'rifle':
        px(g, wood, 1, 2, 8, 3);
        px(g, m, 8, 2, 17, 2);
        px(g, l, 8, 2, 17, 1);
        px(g, '#2a2a30', 11, 0, 6, 2);
        px(g, '#3ee0ff', 16, 0, 1, 1);
        break;
      case 'launcher':
        px(g, '#4a5a3a', 1, 1, 20, 6);
        px(g, '#6a7a5a', 1, 1, 20, 1);
        px(g, '#2a2a2a', 19, 2, 2, 4);
        px(g, m, 6, 7, 3, 2);
        break;
    }
  });
  outline(c.getContext('2d')!, W, H);
  return c;
}

/** A gun icon for the HUD (bigger, crisp). */
export function weaponIcon(w: WeaponId, k = 3): HTMLCanvasElement {
  const g = gunCanvas(w);
  const c = canvasOf(g.width * k, g.height * k, (x) =>
    x.drawImage(g, 0, 0, g.width * k, g.height * k),
  );
  c.className = 'hd-icon';
  return c;
}

/** A pickup: a first-aid kit or an ammo box. */
export function pickupCanvas(kind: PickupKind): HTMLCanvasElement {
  const c = canvasOf(18, 16, (g) => {
    if (kind === 'med') {
      px(g, '#f4f0ff', 1, 3, 16, 12);
      px(g, '#c9bfe8', 1, 12, 16, 3);
      px(g, '#ff4057', 7, 5, 4, 8);
      px(g, '#ff4057', 5, 7, 8, 4);
      px(g, '#8a7cc0', 6, 1, 6, 2);
    } else {
      px(g, '#3f6a2c', 1, 5, 16, 10);
      px(g, '#6fdc4a', 1, 5, 16, 2);
      for (let x = 3; x < 16; x += 4) {
        px(g, '#ffd23f', x, 1, 2, 5);
        px(g, '#d9a21b', x, 4, 2, 1);
      }
      px(g, '#2a4a1c', 1, 12, 16, 3);
    }
  });
  outline(c.getContext('2d')!, 18, 16);
  return c;
}

/** bullet colours per weapon (Pixi numbers) */
export const TRACER: Record<WeaponId, { color: number; len: number; width: number }> = {
  pistol: { color: 0xffe14d, len: 14, width: 2 },
  smg: { color: 0xffb02c, len: 11, width: 2 },
  shotgun: { color: 0xff6a2c, len: 8, width: 2 },
  rifle: { color: 0x3ee0ff, len: 36, width: 3 },
  launcher: { color: 0x6a7a5a, len: 0, width: 0 },
};
