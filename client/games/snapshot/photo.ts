/**
 * The pictures of Schnappschuss Spektakel: what the camera of a player saw, drawn from the shared
 * map (a small software renderer, 224×126 pixels, shown scaled up pixelated).
 *
 * - sky: a gradient by the angle above the horizon
 * - ground, buildings, hedges: a height field marched column by column from near to far
 *   (voxel-space style); blocks are raised ground with wall and roof colours
 * - firs and players: upright sprites with a depth test, so trees hide players behind them
 * - every player carries a comically oversized camera
 *
 * The projection is the one the game uses for its rules (angles, not a pinhole), so somebody in the
 * middle of the picture really was in the middle of the frame.
 */
import { heightAt, lens, EYE, MAP_H, MAP_W, type PhotoInfo, type Rect, type SnapMap } from '/shared/games/snapshot.js';

export const PW = 224;
export const PH = 126;
/** pixels per metre of the ground texture */
const Q = 4;
const FAR = 75;
const D2R = Math.PI / 180;

export interface PhotoKit {
  map: SnapMap;
  /** the ground texture of the TV (MAP_W*Q × MAP_H*Q) */
  ground: HTMLCanvasElement;
  firs: HTMLCanvasElement[];
  avatar(pid: string): { front: HTMLCanvasElement; back: HTMLCanvasElement } | null;
}

interface Px {
  w: number;
  h: number;
  d: Uint8ClampedArray;
}

const cache = new WeakMap<HTMLCanvasElement, Px>();
function pixels(c: HTMLCanvasElement, fresh = false): Px {
  let p = cache.get(c);
  if (!p || fresh) {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    p = { w: c.width, h: c.height, d };
    cache.set(c, p);
  }
  return p;
}

const rgba = (r: number, g: number, b: number) => (255 << 24) | (b << 16) | (g << 8) | r;
const HAZE = [196, 214, 200];
const fog = (r: number, g: number, b: number, d: number) => {
  const f = Math.min(0.75, Math.pow(Math.min(1, d / FAR), 1.6) * 0.85);
  return rgba(r + (HAZE[0] - r) * f, g + (HAZE[1] - g) * f, b + (HAZE[2] - b) * f);
};

const WALL: Record<string, [number, number, number]> = { mansion: [238, 228, 204], shack: [122, 82, 50], hedge: [23, 69, 32], fence: [150, 115, 75], log: [90, 58, 34] };
const ROOF: Record<string, [number, number, number]> = { mansion: [90, 42, 28], shack: [74, 58, 42], hedge: [42, 106, 48], fence: [176, 138, 90], log: [122, 82, 50] };

/** Draws the photo into `out` (a new canvas when not given). */
export function renderPhoto(kit: PhotoKit, p: PhotoInfo, out?: HTMLCanvasElement): HTMLCanvasElement {
  const cv = out || document.createElement('canvas');
  cv.width = PW;
  cv.height = PH;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(PW, PH);
  const col = new Uint32Array(img.data.buffer);
  const depth = new Float32Array(PW * PH).fill(Infinity);
  const { map } = kit;
  const seed = map.seed;
  const { fovH, fovV } = lens(p.zoom);
  const eye = heightAt(p.x, p.y, seed) + EYE;
  /** screen row of an angle above the horizon (degrees) */
  const rowOf = (a: number) => PH / 2 - ((a - p.pitch) / (fovV / 2)) * (PH / 2);
  /** screen column of a bearing (degrees) */
  const colOf = (bearing: number) => {
    let d = bearing - p.yaw;
    d = ((((d + 180) % 360) + 360) % 360) - 180;
    return PW / 2 + (d / (fovH / 2)) * (PW / 2);
  };

  // the sky
  for (let y = 0; y < PH; y++) {
    const a = p.pitch + ((PH / 2 - (y + 0.5)) / (PH / 2)) * (fovV / 2);
    const t = Math.max(0, Math.min(1, a / 35));
    const c = rgba(HAZE[0] + (88 - HAZE[0]) * t, HAZE[1] + (150 - HAZE[1]) * t, HAZE[2] + (216 - HAZE[2]) * t);
    col.fill(c, y * PW, (y + 1) * PW);
  }

  // ground and blocks, near to far per column
  const ground = pixels(kit.ground);
  const rectAt = (x: number, y: number): Rect | null => {
    for (const b of map.rects) if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return b;
    return null;
  };
  for (let c = 0; c < PW; c++) {
    const th = (p.yaw + ((c + 0.5) / PW - 0.5) * fovH) * D2R;
    const dx = Math.cos(th), dy = Math.sin(th);
    let ybuf = PH;
    let prev: Rect | null = rectAt(p.x, p.y);
    let d = 0.4;
    let step = 0.1;
    while (d < FAR && ybuf > 0) {
      const wx = p.x + dx * d, wy = p.y + dy * d;
      const inside = wx >= 0 && wy >= 0 && wx < MAP_W && wy < MAP_H;
      const b = inside ? rectAt(wx, wy) : null;
      const top = heightAt(wx, wy, seed) + (b ? b.h : 0);
      const sy = rowOf(Math.atan2(top - eye, d) / D2R);
      if (sy < ybuf) {
        let r: number, g: number, bl: number;
        if (b) {
          [r, g, bl] = b !== prev ? WALL[b.kind] || WALL.log : ROOF[b.kind] || ROOF.log;
        } else if (inside) {
          const i = (Math.min(ground.h - 1, Math.floor(wy * Q)) * ground.w + Math.min(ground.w - 1, Math.floor(wx * Q))) * 4;
          r = ground.d[i];
          g = ground.d[i + 1];
          bl = ground.d[i + 2];
        } else {
          // beyond the map: more forest
          r = 20;
          g = 48;
          bl = 30;
        }
        const color = fog(r, g, bl, d);
        for (let y = Math.max(0, Math.ceil(sy)); y < ybuf; y++) {
          col[y * PW + c] = color;
          depth[y * PW + c] = d;
        }
        ybuf = Math.max(0, Math.ceil(sy));
      }
      prev = b;
      d += step;
      step *= 1.02;
    }
  }

  // upright things: a sprite stretched over a rectangle of the picture, depth tested
  const sprite = (src: Px, cx: number, yTop: number, yBottom: number, wPx: number, d: number, mirror = false) => {
    const x0 = Math.round(cx - wPx / 2), x1 = Math.round(cx + wPx / 2);
    const y0 = Math.round(yTop), y1 = Math.round(yBottom);
    if (x1 < 0 || x0 >= PW || y1 < 0 || y0 >= PH || x1 <= x0 || y1 <= y0) return;
    for (let y = Math.max(0, y0); y < Math.min(PH, y1); y++) {
      const sy = Math.floor(((y - y0 + 0.5) / (y1 - y0)) * src.h);
      for (let x = Math.max(0, x0); x < Math.min(PW, x1); x++) {
        const i = y * PW + x;
        if (d >= depth[i]) continue;
        let sx = Math.floor(((x - x0 + 0.5) / (x1 - x0)) * src.w);
        if (mirror) sx = src.w - 1 - sx;
        const k = (sy * src.w + sx) * 4;
        if (src.d[k + 3] < 128) continue;
        col[i] = fog(src.d[k], src.d[k + 1], src.d[k + 2], d);
        depth[i] = d;
      }
    }
  };
  const box = (cx: number, yTop: number, yBottom: number, wPx: number, d: number, r: number, g: number, b: number) => {
    for (let y = Math.max(0, Math.round(yTop)); y < Math.min(PH, Math.round(yBottom)); y++) {
      for (let x = Math.max(0, Math.round(cx - wPx / 2)); x < Math.min(PW, Math.round(cx + wPx / 2)); x++) {
        const i = y * PW + x;
        if (d >= depth[i]) continue;
        col[i] = fog(r, g, b, d);
        depth[i] = d;
      }
    }
  };
  const disc = (cx: number, cy: number, rad: number, d: number, r: number, g: number, b: number) => {
    for (let y = Math.max(0, Math.floor(cy - rad)); y < Math.min(PH, Math.ceil(cy + rad)); y++) {
      for (let x = Math.max(0, Math.floor(cx - rad)); x < Math.min(PW, Math.ceil(cx + rad)); x++) {
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 > rad * rad) continue;
        const i = y * PW + x;
        if (d >= depth[i]) continue;
        col[i] = fog(r, g, b, d);
        depth[i] = d;
      }
    }
  };
  /** projection of an upright thing at (x, y): column, rows of its foot and of `h` metres up, pixels per metre */
  const place = (x: number, y: number, h: number) => {
    const ddx = x - p.x, ddy = y - p.y;
    const d = Math.hypot(ddx, ddy);
    if (d < 0.5 || d > FAR) return null;
    const cx = colOf(Math.atan2(ddy, ddx) / D2R);
    const g = heightAt(x, y, seed);
    const yb = rowOf(Math.atan2(g - eye, d) / D2R);
    const yt = rowOf(Math.atan2(g + h - eye, d) / D2R);
    const ppm = ((1 / d / D2R) / (fovH / 2)) * (PW / 2);
    if (cx < -ppm * 6 || cx > PW + ppm * 6) return null;
    return { d, cx, yb, yt, ppm };
  };

  const firs = kit.firs.map((f) => pixels(f));
  for (const c of map.circles) {
    if (c.kind !== 'tree') continue;
    const s = place(c.x, c.y, 8.5 * (0.95 + ((c.x * 7 + c.y * 13) % 5) * 0.06));
    if (!s) continue;
    const f = firs[c.v];
    sprite(f, s.cx, s.yt, s.yb, (s.yb - s.yt) * (f.w / f.h), s.d);
  }

  for (const [pid, x, y, yaw, scale] of p.scene) {
    const av = kit.avatar(pid);
    const H = 1.9 * scale;
    const s = place(x, y, H);
    if (!av || !s) continue;
    // facing the camera: the front, with the huge camera in front of the chest
    const toCam = Math.atan2(p.y - y, p.x - x) / D2R;
    let rel = yaw - toCam;
    rel = ((((rel + 180) % 360) + 360) % 360) - 180;
    const front = Math.abs(rel) < 90;
    const src = pixels(front ? av.front : av.back, true);
    const wPx = (s.yb - s.yt) * (src.w / src.h);
    sprite(src, s.cx, s.yt, s.yb, wPx, s.d, rel > 0 && front);
    const camW = 0.95 * scale * s.ppm;
    const camY0 = s.yb - (s.yb - s.yt) * 0.62;
    const camY1 = s.yb - (s.yb - s.yt) * 0.36;
    const side = rel > 0 ? -1 : 1;
    if (front) {
      box(s.cx, camY0, camY1, camW, s.d - 0.05, 46, 46, 52);
      box(s.cx - camW * 0.3, camY0 - (camY1 - camY0) * 0.3, camY0, camW * 0.25, s.d - 0.05, 60, 60, 66);
      const lr = (camY1 - camY0) * 0.42;
      disc(s.cx, (camY0 + camY1) / 2, lr * 1.15, s.d - 0.06, 15, 15, 18);
      disc(s.cx, (camY0 + camY1) / 2, lr * 0.75, s.d - 0.07, 60, 120, 190);
      disc(s.cx - lr * 0.25, (camY0 + camY1) / 2 - lr * 0.25, Math.max(0.6, lr * 0.2), s.d - 0.08, 240, 240, 255);
    } else {
      // from behind: the camera sticks out at the side
      box(s.cx + side * wPx * 0.45, camY0, camY1, camW * 0.7, s.d + 0.05, 46, 46, 52);
    }
  }

  ctx.putImageData(img, 0, 0);
  return cv;
}
