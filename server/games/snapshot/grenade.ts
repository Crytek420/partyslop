/**
 * Grenades of Schnappschuss Spektakel – thrown like in Worms: an arc under gravity that bounces off
 * the ground (along its slope), walls, roofs and tree trunks, loses energy with every bounce and
 * explodes when the fuse runs out.
 */
import {
  heightAt,
  GRENADE_FUSE,
  MAP_H,
  MAP_W,
  type SnapMap,
} from '../../../shared/games/snapshot.ts';

const G = 9.81;
/** bounciness of the ground / walls, rolling friction per bounce */
const BOUNCE = 0.45;
const FRICTION = 0.75;
const R = 0.15;
const SUB = 4;

export interface Grenade {
  id: number;
  owner: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** explodes at (ms, server time) */
  at: number;
  bounces: number;
}

/**
 * The launch of a throw: in the camera direction (yaw), the elevation follows the camera pitch
 * (tilt the phone up to lob it), power 0 … 1 is how long the button was held.
 */
export function launch(
  map: SnapMap,
  id: number,
  owner: string,
  x: number,
  y: number,
  yaw: number,
  pitch: number,
  power: number,
  now: number,
): Grenade {
  const p = Math.max(0, Math.min(1, power));
  const speed = 7 + 11 * p;
  const elev = (Math.max(8, Math.min(70, 32 + pitch * 0.9)) * Math.PI) / 180;
  const dir = (yaw * Math.PI) / 180;
  const h = Math.cos(elev) * speed;
  return {
    id,
    owner,
    x: x + Math.cos(dir) * 0.6,
    y: y + Math.sin(dir) * 0.6,
    z: heightAt(x, y, map.seed) + 1.5,
    vx: Math.cos(dir) * h,
    vy: Math.sin(dir) * h,
    vz: Math.sin(elev) * speed,
    at: now + GRENADE_FUSE,
    bounces: 0,
  };
}

/** Moves a grenade by dt seconds (with sub-steps), bouncing off everything. */
export function fly(map: SnapMap, g: Grenade, dt: number) {
  const h = dt / SUB;
  for (let i = 0; i < SUB; i++) {
    const px = g.x,
      py = g.y;
    g.vz -= G * h;
    g.x += g.vx * h;
    g.y += g.vy * h;
    g.z += g.vz * h;

    // the edges of the map
    if (g.x < R || g.x > MAP_W - R) {
      g.x = Math.max(R, Math.min(MAP_W - R, g.x));
      g.vx = -g.vx * BOUNCE;
    }
    if (g.y < R || g.y > MAP_H - R) {
      g.y = Math.max(R, Math.min(MAP_H - R, g.y));
      g.vy = -g.vy * BOUNCE;
    }

    // walls and roofs (buildings, hedges, fences, logs)
    for (const b of map.rects) {
      if (g.x < b.x0 - R || g.x > b.x1 + R || g.y < b.y0 - R || g.y > b.y1 + R) continue;
      const top = heightAt((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, map.seed) + b.h;
      if (g.z > top) continue;
      const wasX = px >= b.x0 - R && px <= b.x1 + R;
      const wasY = py >= b.y0 - R && py <= b.y1 + R;
      if (wasX && wasY) {
        // came from above: the roof
        g.z = top;
        if (g.vz < 0) g.vz = -g.vz * BOUNCE;
        g.vx *= FRICTION;
        g.vy *= FRICTION;
      } else {
        if (!wasX) {
          g.x = px;
          g.vx = -g.vx * BOUNCE;
        }
        if (!wasY) {
          g.y = py;
          g.vy = -g.vy * BOUNCE;
        }
      }
      g.bounces++;
    }

    // tree trunks
    for (const c of map.circles) {
      if (c.kind !== 'tree' && c.kind !== 'rock' && c.kind !== 'well') continue;
      const dx = g.x - c.x,
        dy = g.y - c.y;
      const d = Math.hypot(dx, dy);
      const r = c.r + R;
      if (d >= r || g.z > heightAt(c.x, c.y, map.seed) + c.h) continue;
      const nx = d > 1e-6 ? dx / d : 1,
        ny = d > 1e-6 ? dy / d : 0;
      const vn = g.vx * nx + g.vy * ny;
      if (vn < 0) {
        g.vx -= (1 + BOUNCE) * vn * nx;
        g.vy -= (1 + BOUNCE) * vn * ny;
      }
      g.x = c.x + nx * r;
      g.y = c.y + ny * r;
      g.bounces++;
    }

    // the ground: bounce along the normal of the slope
    const ground = heightAt(g.x, g.y, map.seed);
    if (g.z < ground + R) {
      g.z = ground + R;
      const e = 0.3;
      const gx = (heightAt(g.x + e, g.y, map.seed) - heightAt(g.x - e, g.y, map.seed)) / (2 * e);
      const gy = (heightAt(g.x, g.y + e, map.seed) - heightAt(g.x, g.y - e, map.seed)) / (2 * e);
      const len = Math.hypot(gx, gy, 1);
      const nx = -gx / len,
        ny = -gy / len,
        nz = 1 / len;
      const vn = g.vx * nx + g.vy * ny + g.vz * nz;
      if (vn < 0) {
        g.vx -= (1 + BOUNCE) * vn * nx;
        g.vy -= (1 + BOUNCE) * vn * ny;
        g.vz -= (1 + BOUNCE) * vn * nz;
        if (vn < -1) {
          // a real impact
          g.vx *= FRICTION;
          g.vy *= FRICTION;
          g.bounces++;
        }
      }
      // rolling on the ground
      const roll = Math.max(0, 1 - 2.5 * h);
      g.vx *= roll;
      g.vy *= roll;
    }
  }
}
