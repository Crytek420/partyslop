/**
 * The bot of Hordenalarm: keeps the map from the view and the world from the phone ticks, and ten
 * times a second decides where to walk and where to shoot. It shoots the nearest zombie it can see,
 * backs away from zombies that come too close, helps up downed teammates, picks up what lies
 * around and otherwise stays with the group.
 */
import {
  decodeTiles,
  distanceField,
  lineFree,
  solidAt,
  P_ALIVE,
  P_DOWN,
  type HordePlayerEvent,
  type HordePlayerView,
  type MeRow,
  type PickupRow,
  type PlayerRow,
  type ZombieRow,
} from '../../../shared/games/horde.ts';
import type { BotKit, GameBot } from '../../types.ts';

export interface BotState {
  w: number;
  h: number;
  tiles: Uint8Array;
  order: string[];
  rows: PlayerRow[];
  zombies: ZombieRow[];
  pickups: PickupRow[];
  me: MeRow | null;
}

export interface BotInput {
  mx: number;
  my: number;
  ax: number;
  ay: number;
}

const STILL: BotInput = { mx: 0, my: 0, ax: 0, ay: 0 };
/** zombies closer than this (tiles) make the bot back off */
const DANGER = 3.2;
const SHOOT = 9;

/** One step along the shortest way from (x, y) to the tile (tx, ty); null: no way. */
export function stepTowards(
  s: BotState,
  x: number,
  y: number,
  tx: number,
  ty: number,
): [number, number] | null {
  const d = distanceField(s.tiles, s.w, s.h, [ty * s.w + tx]);
  const cx = Math.floor(x),
    cy = Math.floor(y);
  const here = d[cy * s.w + cx];
  if (here < 0) return null;
  if (here === 0) return [tx + 0.5 - x, ty + 0.5 - y];
  let best = here,
    bx = -1,
    by = -1;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const nx = cx + dx,
      ny = cy + dy;
    if (nx < 0 || ny < 0 || nx >= s.w || ny >= s.h) continue;
    const v = d[ny * s.w + nx];
    if (v >= 0 && v < best) {
      best = v;
      bx = nx;
      by = ny;
    }
  }
  return bx < 0 ? null : [bx + 0.5 - x, by + 0.5 - y];
}

const norm = ([x, y]: [number, number]): [number, number] => {
  const l = Math.hypot(x, y);
  return l > 1e-6 ? [x / l, y / l] : [0, 0];
};

/** Is walking a little in this direction free? */
function free(s: BotState, x: number, y: number, dx: number, dy: number): boolean {
  const nx = x + dx * 0.7,
    ny = y + dy * 0.7;
  return !solidAt(s.tiles, s.w, s.h, Math.floor(nx), Math.floor(ny));
}

/** The sticks of the bot `me` (its index in `order`). */
export function botInput(s: BotState, me: number): BotInput {
  const row = s.rows[me];
  if (!row || !(row[3] & P_ALIVE)) return STILL;
  const x = row[0] / 100,
    y = row[1] / 100;
  // aim: the nearest zombie in sight
  let target: ZombieRow | null = null,
    td = Infinity;
  let fx = 0,
    fy = 0;
  for (const z of s.zombies) {
    const zx = z[1] / 100,
      zy = z[2] / 100;
    const d = Math.hypot(zx - x, zy - y);
    if (d < DANGER) {
      // back off: the closer, the stronger
      const k = (DANGER - d) / DANGER;
      fx += ((x - zx) / Math.max(0.2, d)) * k;
      fy += ((y - zy) / Math.max(0.2, d)) * k;
    }
    if (d < td && d < SHOOT && lineFree(s.tiles, s.w, s.h, x, y, zx, zy)) {
      td = d;
      target = z;
    }
  }
  let ax = 0,
    ay = 0;
  if (target) [ax, ay] = norm([target[1] / 100 - x, target[2] / 100 - y]);

  let move: [number, number] = [0, 0];
  if (Math.hypot(fx, fy) > 0.15) {
    // flee, and turn until the way is free
    const base = Math.atan2(fy, fx);
    for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
      const dx = Math.cos(base + off),
        dy = Math.sin(base + off);
      if (free(s, x, y, dx, dy)) {
        move = [dx, dy];
        break;
      }
    }
  } else {
    const goal = goalOf(s, me, x, y);
    if (goal) {
      const st = stepTowards(s, x, y, goal[0], goal[1]);
      if (st && Math.hypot(st[0], st[1]) > 0.1) move = norm(st);
    }
  }
  return { mx: move[0], my: move[1], ax, ay };
}

/** Where to go when nothing is close: a downed teammate, a pickup, the group. */
function goalOf(s: BotState, me: number, x: number, y: number): [number, number] | null {
  let best: [number, number] | null = null,
    bd = Infinity;
  s.rows.forEach((r, i) => {
    if (i === me || !(r[3] & P_DOWN)) return;
    const d = Math.hypot(r[0] / 100 - x, r[1] / 100 - y);
    if (d < 12 && d < bd) {
      bd = d;
      best = [Math.floor(r[0] / 100), Math.floor(r[1] / 100)];
    }
  });
  if (best) return best;
  for (const k of s.pickups) {
    const d = Math.hypot(k[1] / 100 - x, k[2] / 100 - y);
    if (d < 8 && d < bd) {
      bd = d;
      best = [Math.floor(k[1] / 100), Math.floor(k[2] / 100)];
    }
  }
  if (best) return best;
  // stay with the others
  const others = s.rows.filter((r, i) => i !== me && r[3] & P_ALIVE);
  if (!others.length) return null;
  const cx = others.reduce((a, r) => a + r[0] / 100, 0) / others.length;
  const cy = others.reduce((a, r) => a + r[1] / 100, 0) / others.length;
  if (Math.hypot(cx - x, cy - y) < 3) return null;
  const tx = Math.floor(cx),
    ty = Math.floor(cy);
  return solidAt(s.tiles, s.w, s.h, tx, ty) ? null : [tx, ty];
}

/** GameDef.bot: the bot brain gives us the phone views and events. */
export function hordeBot(kit: BotKit): GameBot {
  let state: BotState | null = null;
  let key = '';
  let me = -1;
  let running = false;
  let weapons = 1;
  let switchAt = 0;
  return {
    view(d: HordePlayerView) {
      if (d.screen !== 'play') {
        state = null;
        return;
      }
      if (!state || d.key !== key) {
        key = d.key;
        state = {
          w: d.w,
          h: d.h,
          tiles: decodeTiles(d.tiles),
          order: d.order,
          rows: [],
          zombies: [],
          pickups: [],
          me: null,
        };
      }
      state.order = d.order;
      me = d.order.indexOf(d.me);
      weapons = d.weapons.length;
      if (running) return;
      running = true;
      kit.every(() => {
        if (kit.stopped()) return false;
        if (!state) {
          running = false;
          kit.send({ a: 'in', mx: 0, my: 0, ax: 0, ay: 0 });
          return false;
        }
        const inp = botInput(state, me);
        kit.send({ a: 'in', ...inp });
        // now and then a better weapon than the pistol (the server skips empty ones)
        const now = Date.now();
        if (weapons > 1 && state.me && state.me[3] < 0 && now > switchAt) {
          switchAt = now + 4000;
          kit.send({ a: 'weapon', d: 1 });
        }
        return true;
      }, 100);
    },
    event(e: HordePlayerEvent) {
      if (e.e !== 'tick' || !state) return;
      state.rows = e.p;
      state.zombies = e.z;
      state.pickups = e.k;
      state.me = e.me;
    },
  };
}
