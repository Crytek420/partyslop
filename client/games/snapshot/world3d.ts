/**
 * The forest of Schnappschuss Spektakel in 3D (PixiJS 3D). Used by the phones (the view behind the
 * own avatar, first person while zooming) and by the TV to develop the photos.
 *
 * World axes: map x → x, map y → z, height → y (right-handed, y up). A yaw of 0° looks along +x,
 * 90° along +z – as on the map, where y points down.
 *
 * - terrain: a grid mesh over `heightAt` with the ground texture of the map (paths, gardens, water
 *   and tree shadows are painted in), unlit – the hill shading is baked in
 * - everything static that stands (firs, mansion, shacks, hedges, fences, logs, rocks, the well) is
 *   merged into one low-poly mesh with vertex colours: one draw call
 * - players: a camera-facing sprite of their avatar plus a comically oversized 3D camera
 * - fog closes the view at the range of the cameras
 */
import { Texture } from '/vendor/pixi.mjs';
import { BatchedMesh3D, Container3D, DirectionalLight, FlatMaterial, Geometry3D, Matrix4, Mesh3D, PhongMaterial, RenderPassBit, SphereGeometry, Sprite3D, View3D } from '/vendor/pixi3d/pixijs-3d.min.mjs';
import { heightAt, rng, EYE, MAP_H, MAP_W, STUNNED, TINY_SCALE, type Circle, type GrenadeRow, type Hazard, type Pickup, type PickupKind, type Rect, type SnapMap, type Status } from '/shared/games/snapshot.js';
import { PICKUP_SPOTS } from '/shared/games/snapshot.js';
import { iconCanvas } from './icons.js';

export const HAZE = 0xc3d3c4;
const D2R = Math.PI / 180;
/** metres of forest drawn around the map */
const RIM = 14;
/** the height of a player sprite (m) */
export const AVATAR_H = 1.9;

type RGB = [number, number, number];
const rgbOf = (n: number): RGB => [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
const shade = (c: RGB, k: number): RGB => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];

// ------------------------------------------------------------------ geometry builder

/** Collects triangles with normals and colours, then becomes one Geometry3D. */
class Geo {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  idx: number[] = [];

  get count() {
    return this.pos.length / 3;
  }

  vert(x: number, y: number, z: number, n: number[], c: RGB, u = 0, v = 0) {
    this.pos.push(x, y, z);
    this.nor.push(n[0], n[1], n[2]);
    this.col.push(c[0], c[1], c[2], 1);
    this.uv.push(u, v);
    return this.count - 1;
  }

  /** A flat polygon (convex, counter-clockwise seen from the front), normal from its first corners. */
  poly(pts: number[][], c: RGB) {
    const [a, b, d] = pts;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const i0 = this.count;
    for (const p of pts) this.vert(p[0], p[1], p[2], [nx, ny, nz], c);
    for (let i = 1; i < pts.length - 1; i++) this.idx.push(i0, i0 + i, i0 + i + 1);
  }

  /** An axis-aligned box (no bottom). */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, side: RGB, top: RGB = side) {
    this.poly([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], top);
    this.poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], side); // +z
    this.poly([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], shade(side, 0.92)); // -z
    this.poly([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], shade(side, 0.85)); // +x
    this.poly([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], shade(side, 0.8)); // -x
  }

  /** An upright cone or truncated cone (closed bottom optional). */
  cone(x: number, y: number, z: number, rBottom: number, rTop: number, h: number, sides: number, c: RGB, phase = 0, bottom = false) {
    for (let i = 0; i < sides; i++) {
      const a0 = phase + (i / sides) * Math.PI * 2, a1 = phase + ((i + 1) / sides) * Math.PI * 2;
      const k = 0.78 + 0.22 * Math.cos(a0 - 2.2);
      const p = (a: number, r: number, yy: number) => [x + Math.cos(a) * r, yy, z + Math.sin(a) * r];
      if (rTop <= 0.001) this.poly([p(a0, rBottom, y), [x, y + h, z], p(a1, rBottom, y)], shade(c, k));
      else this.poly([p(a0, rBottom, y), p(a0, rTop, y + h), p(a1, rTop, y + h), p(a1, rBottom, y)], shade(c, k));
    }
    if (bottom) this.poly(Array.from({ length: sides }, (_, i) => [x + Math.cos(phase + (i / sides) * Math.PI * 2) * rBottom, y, z + Math.sin(phase + (i / sides) * Math.PI * 2) * rBottom]), shade(c, 0.5));
  }

  build(): Geometry3D {
    return new Geometry3D({
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.nor),
      colors: new Float32Array(this.col),
      uvs: new Float32Array(this.uv),
      indices: new Uint32Array(this.idx),
    });
  }
}

// ------------------------------------------------------------------ the static forest

const C = {
  needles: [0x1f5a2e, 0x24663a, 0x2c7040].map(rgbOf),
  trunk: rgbOf(0x5a3a22),
  wall: rgbOf(0xeee4cc),
  timber: rgbOf(0x5a3a22),
  roof: rgbOf(0x8a3a2a),
  window: rgbOf(0x2a4a6a),
  frame: rgbOf(0xf6f1e4),
  door: rgbOf(0x4a2a18),
  shackWall: rgbOf(0x7a5232),
  shackRoof: rgbOf(0x4a3a2a),
  hedge: rgbOf(0x2a6a30),
  hedgeTop: rgbOf(0x3a8040),
  wood: rgbOf(0x9a7348),
  log: rgbOf(0x6a4428),
  logEnd: rgbOf(0xc09060),
  rock: rgbOf(0x8a8d90),
  stone: rgbOf(0x9a948a),
  chimney: rgbOf(0x7a4a3a),
};

function fir(g: Geo, x: number, z: number, ground: number, v: number, scale = 1) {
  const s = scale;
  g.cone(x, ground - 0.3, z, 0.22 * s, 0.18 * s, 1.6 * s, 5, C.trunk);
  const c = C.needles[v % 3];
  const ph = (x * 3.7 + z * 1.3) % 6;
  // three tiers, the crown stays inside the circle that blocks the view (1 m) on average
  g.cone(x, ground + 1.0 * s, z, 1.45 * s, 0, 3.8 * s, 7, shade(c, 0.85), ph, true);
  g.cone(x, ground + 3.2 * s, z, 1.15 * s, 0, 3.4 * s, 7, c, ph + 0.4, true);
  g.cone(x, ground + 5.4 * s, z, 0.8 * s, 0, 3.6 * s, 6, shade(c, 1.12), ph + 0.8, true);
}

/** A gable roof over a rectangle, the ridge along the longer side. */
function roof(g: Geo, b: { x0: number; x1: number; z0: number; z1: number }, eave: number, top: number, c: RGB, over = 0.35) {
  const x0 = b.x0 - over, x1 = b.x1 + over, z0 = b.z0 - over, z1 = b.z1 + over;
  if (x1 - x0 >= z1 - z0) {
    const zm = (z0 + z1) / 2;
    g.poly([[x0, eave, z1], [x1, eave, z1], [x1, top, zm], [x0, top, zm]], c);
    g.poly([[x1, eave, z0], [x0, eave, z0], [x0, top, zm], [x1, top, zm]], shade(c, 0.8));
    g.poly([[x0 + over, eave, z0 + over], [x0 + over, eave, z1 - over], [x0 + over, top, zm]], shade(C.wall, 0.8));
    g.poly([[x1 - over, eave, z1 - over], [x1 - over, eave, z0 + over], [x1 - over, top, zm]], shade(C.wall, 0.85));
  } else {
    const xm = (x0 + x1) / 2;
    g.poly([[x1, eave, z1], [x1, eave, z0], [xm, top, z0], [xm, top, z1]], shade(c, 0.85));
    g.poly([[x0, eave, z0], [x0, eave, z1], [xm, top, z1], [xm, top, z0]], c);
    g.poly([[x0 + over, eave, z1 - over], [x1 - over, eave, z1 - over], [xm, top, z1 - over]], shade(C.wall, 0.9));
    g.poly([[x1 - over, eave, z0 + over], [x0 + over, eave, z0 + over], [xm, top, z0 + over]], shade(C.wall, 0.8));
  }
}

/** Windows (and a door) on the four walls of a building. */
function windows(g: Geo, b: Rect, base: number, floors: number[], door: boolean, frame: RGB) {
  const off = 0.03;
  const wins = (len: number) => {
    const n = Math.max(1, Math.floor(len / 2.4));
    return Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * len);
  };
  for (const fy of floors) {
    const y0 = base + fy, y1 = y0 + 1.1;
    for (const t of wins(b.x1 - b.x0)) {
      const x = b.x0 + t;
      g.poly([[x - 0.45, y0 - 0.08, b.y1 + off], [x + 0.45, y0 - 0.08, b.y1 + off], [x + 0.45, y1 + 0.08, b.y1 + off], [x - 0.45, y1 + 0.08, b.y1 + off]], frame);
      g.poly([[x - 0.35, y0, b.y1 + off * 2], [x + 0.35, y0, b.y1 + off * 2], [x + 0.35, y1, b.y1 + off * 2], [x - 0.35, y1, b.y1 + off * 2]], C.window);
      g.poly([[x + 0.45, y0 - 0.08, b.y0 - off], [x - 0.45, y0 - 0.08, b.y0 - off], [x - 0.45, y1 + 0.08, b.y0 - off], [x + 0.45, y1 + 0.08, b.y0 - off]], frame);
      g.poly([[x + 0.35, y0, b.y0 - off * 2], [x - 0.35, y0, b.y0 - off * 2], [x - 0.35, y1, b.y0 - off * 2], [x + 0.35, y1, b.y0 - off * 2]], C.window);
    }
    for (const t of wins(b.y1 - b.y0)) {
      const z = b.y0 + t;
      g.poly([[b.x1 + off, y0, z + 0.35], [b.x1 + off, y0, z - 0.35], [b.x1 + off, y1, z - 0.35], [b.x1 + off, y1, z + 0.35]], C.window);
      g.poly([[b.x0 - off, y0, z - 0.35], [b.x0 - off, y0, z + 0.35], [b.x0 - off, y1, z + 0.35], [b.x0 - off, y1, z - 0.35]], C.window);
    }
  }
  if (door) {
    const x = (b.x0 + b.x1) / 2;
    g.poly([[x - 0.8, base, b.y1 + off * 3], [x + 0.8, base, b.y1 + off * 3], [x + 0.8, base + 2.4, b.y1 + off * 3], [x - 0.8, base + 2.4, b.y1 + off * 3]], C.door);
  }
}

function block(g: Geo, map: SnapMap, b: Rect) {
  const base = heightAt((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, map.seed);
  const foot = base - 1.2;
  const rz = { x0: b.x0, x1: b.x1, z0: b.y0, z1: b.y1 };
  if (b.kind === 'mansion') {
    const eave = base + b.h * 0.58;
    g.box(b.x0, foot, b.y0, b.x1, eave, b.y1, C.wall);
    // timber frame: a beam under the roof and one between the floors
    for (const y of [base + 3.2, eave - 0.25]) g.box(b.x0 - 0.04, y, b.y0 - 0.04, b.x1 + 0.04, y + 0.25, b.y1 + 0.04, C.timber);
    const main = b.x1 - b.x0 > 10;
    roof(g, rz, eave, base + b.h, C.roof, 0.5);
    windows(g, b, base, main ? [1.2, 4.2] : [1.2], main, C.frame);
    if (main) g.box(b.x0 + 3, base + b.h - 2.5, b.y0 + 2, b.x0 + 4, base + b.h + 0.8, b.y0 + 3, C.chimney);
  } else if (b.kind === 'shack' || b.kind === 'shed') {
    const eave = base + b.h * 0.62;
    g.box(b.x0, foot, b.y0, b.x1, eave, b.y1, C.shackWall);
    roof(g, rz, eave, base + b.h, C.shackRoof, 0.4);
    windows(g, b, base, [1.0], true, shade(C.shackWall, 1.3));
  } else if (b.kind === 'hedge') {
    g.box(b.x0, foot, b.y0, b.x1, base + b.h, b.y1, C.hedge, C.hedgeTop);
  } else if (b.kind === 'fence') {
    // posts and two rails
    const along = b.x1 - b.x0 >= b.y1 - b.y0;
    const len = along ? b.x1 - b.x0 : b.y1 - b.y0;
    const n = Math.max(1, Math.round(len / 1.4));
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * len;
      const px = along ? b.x0 + t : (b.x0 + b.x1) / 2, pz = along ? (b.y0 + b.y1) / 2 : b.y0 + t;
      const gy = heightAt(px, pz, map.seed);
      g.box(px - 0.06, gy - 0.3, pz - 0.06, px + 0.06, gy + b.h, pz + 0.06, shade(C.wood, 0.8));
    }
    for (const ry of [0.35, 0.8]) {
      const y = base + ry * b.h;
      if (along) g.box(b.x0, y, (b.y0 + b.y1) / 2 - 0.03, b.x1, y + 0.1, (b.y0 + b.y1) / 2 + 0.03, C.wood);
      else g.box((b.x0 + b.x1) / 2 - 0.03, y, b.y0, (b.x0 + b.x1) / 2 + 0.03, y + 0.1, b.y1, C.wood);
    }
  } else {
    // a log: a box with lighter ends
    g.box(b.x0, foot + 1.2, b.y0, b.x1, base + b.h, b.y1, C.log, shade(C.log, 1.15));
  }
}

/** The rim around the map: more forest (no gameplay, only scenery). */
function rimTrees(seed: number): [number, number, number][] {
  const r = rng(seed ^ 0x51f3);
  const out: [number, number, number][] = [];
  for (let x = -RIM; x < MAP_W + RIM; x += 3.2) {
    for (let y = -RIM; y < MAP_H + RIM; y += 3.2) {
      if (x > -1 && x < MAP_W + 1 && y > -1 && y < MAP_H + 1) continue;
      out.push([x + r() * 2.2, y + r() * 2.2, Math.floor(r() * 3)]);
    }
  }
  return out;
}

function terrain(map: SnapMap): Geometry3D {
  // the map and the rim, 1 m cells inside, outside the height of the edge
  const x0 = -RIM, x1 = MAP_W + RIM, z0 = -RIM, z1 = MAP_H + RIM;
  const step = 1;
  const nx = Math.round((x1 - x0) / step) + 1, nz = Math.round((z1 - z0) / step) + 1;
  const pos = new Float32Array(nx * nz * 3);
  const uv = new Float32Array(nx * nz * 2);
  const nor = new Float32Array(nx * nz * 3);
  const hAt = (x: number, z: number) => heightAt(Math.max(0, Math.min(MAP_W, x)), Math.max(0, Math.min(MAP_H, z)), map.seed);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * step, z = z0 + j * step;
      const k = j * nx + i;
      pos[k * 3] = x;
      pos[k * 3 + 1] = hAt(x, z);
      pos[k * 3 + 2] = z;
      uv[k * 2] = Math.max(0, Math.min(1, x / MAP_W));
      uv[k * 2 + 1] = Math.max(0, Math.min(1, z / MAP_H));
      const gx = hAt(x + 0.5, z) - hAt(x - 0.5, z), gz = hAt(x, z + 0.5) - hAt(x, z - 0.5);
      const l = Math.hypot(gx, 1, gz);
      nor[k * 3] = -gx / l;
      nor[k * 3 + 1] = 1 / l;
      nor[k * 3 + 2] = -gz / l;
    }
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let n = 0;
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx.set([a, c, b, b, c, d], n);
      n += 6;
    }
  }
  return new Geometry3D({ positions: pos, uvs: uv, normals: nor, indices: idx });
}

// ------------------------------------------------------------------ players and things

export interface Look {
  x: number;
  y: number;
  yaw: number;
  pitch: number;
  zoom: number;
  moving: boolean;
  ready: boolean;
  status: Status | null;
  /** stunned by a flash */
  dazzled: boolean;
}

interface Body {
  pid: string;
  node: Container3D;
  sprite: Sprite3D;
  front: Texture;
  back: Texture;
  lying: Texture;
  cam: Container3D;
  lens: Mesh3D;
  canvases: HTMLCanvasElement[];
  walk: number;
}

interface Boom {
  mesh: Mesh3D;
  t: number;
  life: number;
  size: number;
  colors: [number, number];
}

function nearest(t: Texture) {
  t.source.scaleMode = 'nearest';
  return t;
}

/** A canvas turned by 90° (the avatar lying on its back). */
function lyingCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.height;
  c.height = src.width;
  const g = c.getContext('2d')!;
  g.translate(c.width, 0);
  g.rotate(Math.PI / 2);
  g.drawImage(src, 0, 0);
  return c;
}

export interface ForestOptions {
  width: number;
  height: number;
  /** follow the size of the renderer */
  autoResize?: boolean;
  ground: HTMLCanvasElement;
  /** extra rim trees and the like (off for small photo renders) */
  rim?: boolean;
}

/** The 3D forest: a View3D to put on a pixi stage. */
export class Forest3D {
  map: SnapMap;
  view: View3D;
  bodies = new Map<string, Body>();
  pickups = new Map<number, { sprite: Sprite3D; kind: PickupKind }>();
  hazards = new Map<number, Sprite3D>();
  balls = new Map<number, Mesh3D>();
  booms: Boom[] = [];
  icons = new Map<PickupKind, Texture>();
  clock = 0;
  ballGeo = new SphereGeometry({ radius: 0.16, widthSegments: 8, heightSegments: 6 });
  ballMat = new PhongMaterial({ baseColor: 0x2f4a22, shininess: 30 });
  boomGeo = new SphereGeometry({ radius: 1, widthSegments: 12, heightSegments: 8 });
  camBodyGeo: Geometry3D;
  lensGeo: Geometry3D;
  camMat = new PhongMaterial({ baseColor: 0xffffff, vertexColors: true, flatShading: true, doubleSided: true });
  trees: Circle[] = [];
  firs!: BatchedMesh3D;
  hidden!: Uint8Array;

  constructor(map: SnapMap, o: ForestOptions) {
    this.map = map;
    this.view = new View3D({
      width: o.width,
      height: o.height,
      autoResize: o.autoResize ?? false,
      background: HAZE,
      environment: { skyColor: 0xfff3df, groundColor: 0x5a6a3a },
      fog: { type: 'linear', color: HAZE, near: 22, far: 68 },
      toneMapping: 'none',
    });
    const root = this.view.root;
    const cam = this.view.camera;
    cam.fov = 50;
    cam.near = 0.2;
    cam.far = 95;

    // the ground
    const groundTex = nearest(Texture.from(o.ground));
    root.addChild(new Mesh3D({ geometry: terrain(map), material: new FlatMaterial({ baseColorTexture: groundTex }) }));

    // everything that stands: one mesh
    const g = new Geo();
    const lowPoly = new PhongMaterial({ baseColor: 0xffffff, vertexColors: true, flatShading: true, shininess: 4, specularStrength: 0.05 });
    // the firs of the map one by one (the chase camera hides the ones in its way)
    this.trees = map.circles.filter((c) => c.kind === 'tree');
    const firGeos = [0, 1, 2].map((v) => {
      const fg = new Geo();
      fir(fg, 0, 0, 0, v, 1);
      return fg.build();
    });
    this.firs = new BatchedMesh3D({ size: this.trees.length });
    const m = new Matrix4();
    this.trees.forEach((c, i) => {
      const sc = 0.95 + ((c.x * 7 + c.y * 13) % 5) * 0.06;
      m.makeScale(sc, sc, sc).setPosition({ x: c.x, y: heightAt(c.x, c.y, map.seed), z: c.y });
      this.firs.setGeometryAt(i, firGeos[c.v % 3]);
      this.firs.setMaterialAt(i, lowPoly);
      this.firs.setMatrixAt(i, m);
      this.firs.setPassesAt(i, RenderPassBit.OPAQUE);
    });
    this.hidden = new Uint8Array(this.trees.length);
    root.addChild(this.firs);
    for (const c of map.circles) {
      const gy = heightAt(c.x, c.y, map.seed);
      if (c.kind === 'tree') continue;
      else if (c.kind === 'rock') g.cone(c.x, gy - 0.3, c.y, c.r * 1.1, c.r * 0.55, c.h + 0.3, 6, C.rock, c.v);
      else if (c.kind === 'well') {
        g.cone(c.x, gy - 0.2, c.y, c.r, c.r, c.h + 0.2, 10, C.stone);
        for (const s of [-1, 1]) g.box(c.x + s * c.r * 0.8 - 0.06, gy, c.y - 0.06, c.x + s * c.r * 0.8 + 0.06, gy + 2.2, c.y + 0.06, C.wood);
        roof(g, { x0: c.x - c.r, x1: c.x + c.r, z0: c.y - 0.5, z1: c.y + 0.5 }, gy + 2.1, gy + 2.8, C.shackRoof, 0.2);
      }
    }
    for (const b of map.rects) block(g, map, b);
    if (o.rim !== false) {
      for (const [x, z, v] of rimTrees(map.seed)) {
        const gy = heightAt(Math.max(0, Math.min(MAP_W, x)), Math.max(0, Math.min(MAP_H, z)), map.seed);
        fir(g, x, z, gy, v, 1.05);
      }
    }
    root.addChild(new Mesh3D({ geometry: g.build(), material: lowPoly }));

    // the giant camera (body + lens), shared geometry
    const cb = new Geo();
    cb.box(-0.36, -0.22, -0.18, 0.36, 0.22, 0.18, rgbOf(0x2b2b30), rgbOf(0x45454c));
    cb.box(0.12, 0.22, -0.1, 0.32, 0.34, 0.08, rgbOf(0xe8e8f0)); // the flash
    cb.box(-0.3, 0.22, -0.08, -0.12, 0.29, 0.06, rgbOf(0xd02a2a)); // the shutter button
    this.camBodyGeo = cb.build();
    const lg = new Geo();
    // a lens along +z, unit length (scaled with the zoom)
    for (let i = 0; i < 10; i++) {
      const a0 = (i / 10) * Math.PI * 2, a1 = ((i + 1) / 10) * Math.PI * 2;
      const r = 0.17;
      lg.poly([[Math.cos(a0) * r, Math.sin(a0) * r, 0], [Math.cos(a1) * r, Math.sin(a1) * r, 0], [Math.cos(a1) * r, Math.sin(a1) * r, 1], [Math.cos(a0) * r, Math.sin(a0) * r, 1]], shade(rgbOf(0x18181c), 0.8 + 0.3 * Math.cos(a0 - 1)));
    }
    lg.poly(Array.from({ length: 10 }, (_, i) => [Math.cos((-i / 10) * Math.PI * 2) * 0.15, Math.sin((-i / 10) * Math.PI * 2) * 0.15, 1.01]), rgbOf(0x3a78c0));
    this.lensGeo = lg.build();

    const sun = new DirectionalLight({ intensity: 1.3, color: 0xffe9c8 });
    sun.position.set(MAP_W / 2 - 40, 80, MAP_H / 2 - 30);
    root.addChild(sun);
    sun.lookAt({ x: MAP_W / 2, y: 0, z: MAP_H / 2 });
  }

  icon(kind: PickupKind): Texture {
    let t = this.icons.get(kind);
    if (!t) {
      t = nearest(Texture.from(iconCanvas(kind, 4)));
      this.icons.set(kind, t);
    }
    return t;
  }

  ground(x: number, y: number) {
    return heightAt(Math.max(0, Math.min(MAP_W, x)), Math.max(0, Math.min(MAP_H, y)), this.map.seed);
  }

  /** A player: the avatar canvases are painted asynchronously and refreshed now and then. */
  addPlayer(pid: string, front: HTMLCanvasElement, back: HTMLCanvasElement) {
    if (this.bodies.has(pid)) return;
    const lyingC = lyingCanvas(front);
    const ft = nearest(Texture.from(front)), bt = nearest(Texture.from(back)), lt = nearest(Texture.from(lyingC));
    const node = new Container3D();
    const sprite = new Sprite3D({ texture: ft, billboardMode: 'cylindrical', anchor: { x: 0.5, y: 1 }, alphaMode: 'mask', alphaCutoff: 0.5, height: AVATAR_H });
    const cam = new Container3D();
    const camBody = new Mesh3D({ geometry: this.camBodyGeo, material: this.camMat });
    const lens = new Mesh3D({ geometry: this.lensGeo, material: this.camMat });
    lens.position.set(0, 0, 0.18);
    lens.scale.set(1, 1, 0.25);
    cam.addChild(camBody, lens);
    cam.position.set(0, 1.0, 0.42);
    node.addChild(sprite, cam);
    this.view.root.addChild(node);
    this.bodies.set(pid, { pid, node, sprite, front: ft, back: bt, lying: lt, cam, lens, canvases: [front, back, lyingC], walk: 0 });
  }

  /** Repaints the avatar textures (selfies and gear load late). */
  refreshAvatars() {
    for (const b of this.bodies.values()) {
      const lc = b.canvases[2], src = b.canvases[0];
      const g = lc.getContext('2d')!;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, lc.width, lc.height);
      g.translate(lc.width, 0);
      g.rotate(Math.PI / 2);
      g.drawImage(src, 0, 0);
      b.front.source.update();
      b.back.source.update();
      b.lying.source.update();
    }
  }

  /** Places a player; `eye` is where the camera of the view is (front or back of the avatar). */
  setPlayer(pid: string, l: Look | null, eye: { x: number; y: number }, dt = 0) {
    const b = this.bodies.get(pid);
    if (!b) return;
    b.node.visible = !!l;
    if (!l) return;
    const tiny = l.status === 'tiny' ? TINY_SCALE * 1.1 : 1;
    const gy = this.ground(l.x, l.y);
    b.walk = l.moving ? b.walk + dt * (l.status === 'speed' ? 18 : 11) : 0;
    const bob = l.moving ? Math.abs(Math.sin(b.walk)) * 0.08 * tiny : 0;
    b.node.position.set(l.x, gy + bob, l.y);
    b.node.scale.set(tiny);
    const rad = l.yaw * D2R;
    // the node looks along the yaw: local +z forward
    b.node.lookAt({ x: l.x + Math.cos(rad), y: gy + bob, z: l.y + Math.sin(rad) });
    const lying = l.status === 'slip';
    const toEye = Math.atan2(eye.y - l.y, eye.x - l.x);
    let rel = l.yaw * D2R - toEye;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const facing = Math.abs(rel) < Math.PI / 2;
    const tex = lying ? b.lying : facing ? b.front : b.back;
    if (b.sprite.texture !== tex) b.sprite.texture = tex;
    b.sprite.setSize(lying ? { width: AVATAR_H, height: AVATAR_H * 0.55 } : { width: AVATAR_H * (tex.width / tex.height), height: AVATAR_H });
    b.cam.visible = !lying;
    // the camera tilts with the pitch, the lens grows with the zoom
    b.cam.rotation.x = -l.pitch * D2R;
    b.lens.scale.set(1, 1, 0.25 + (l.zoom - 1) * 0.35);
    const alpha = l.status === 'cloak' ? 0.25 : 1;
    b.sprite.alpha = alpha;
    b.sprite.alphaMode = alpha < 1 ? 'blend' : 'mask';
    b.cam.visible = b.cam.visible && alpha === 1;
    b.sprite.tint = l.dazzled ? 0xffffaa : STUNNED.includes(l.status as Status) ? 0xffb0b0 : 0xffffff;
  }

  setPickups(list: Pickup[]) {
    const want = new Map(list.map((p) => [p.spot, p.kind]));
    for (const [spot, p] of this.pickups) {
      if (want.get(spot) === p.kind) continue;
      p.sprite.destroy();
      this.pickups.delete(spot);
    }
    for (const [spot, kind] of want) {
      if (this.pickups.has(spot)) continue;
      const [x, y] = PICKUP_SPOTS[spot];
      const sprite = new Sprite3D({ texture: this.icon(kind), billboardMode: 'spherical', alphaMode: 'mask', alphaCutoff: 0.5, height: 0.9 });
      sprite.position.set(x, this.ground(x, y) + 0.9, y);
      this.view.root.addChild(sprite);
      this.pickups.set(spot, { sprite, kind });
    }
  }

  setHazards(list: Hazard[]) {
    const ids = new Set(list.map((h) => h.id));
    for (const [id, s] of this.hazards) {
      if (ids.has(id)) continue;
      s.destroy();
      this.hazards.delete(id);
    }
    for (const h of list) {
      let s = this.hazards.get(h.id);
      if (!s) {
        s = new Sprite3D({ texture: this.icon(h.kind), billboardMode: 'cylindrical', anchor: { x: 0.5, y: 0.85 }, alphaMode: 'mask', alphaCutoff: 0.5, height: 0.6 });
        s.position.set(h.x, this.ground(h.x, h.y), h.y);
        this.view.root.addChild(s);
        this.hazards.set(h.id, s);
      }
      s.alpha = h.armed ? 1 : 0.55;
    }
  }

  setGrenades(rows: GrenadeRow[]) {
    const ids = new Set(rows.map((r) => r[0]));
    for (const [id, m] of this.balls) {
      if (ids.has(id)) continue;
      m.destroy();
      this.balls.delete(id);
    }
    for (const [id, x, y, z] of rows) {
      let m = this.balls.get(id);
      if (!m) {
        m = new Mesh3D({ geometry: this.ballGeo, material: this.ballMat });
        this.view.root.addChild(m);
        this.balls.set(id, m);
      }
      m.position.set(x, this.ground(x, y) + z + 0.1, y);
    }
  }

  /** A grenade explodes: a fireball. */
  boom(x: number, y: number) {
    this.burst(x, y, 0.6, 3.5, 0.7, [0xfff0a0, 0xff7a1c]);
  }

  /** Somebody's flash: a white glow at their camera. */
  flash(x: number, y: number) {
    this.burst(x, y, 1.1, 1.6, 0.3, [0xffffff, 0xfff8e0]);
  }

  burst(x: number, y: number, h: number, size: number, life: number, colors: [number, number]) {
    const mesh = new Mesh3D({ geometry: this.boomGeo, material: new FlatMaterial({ baseColor: colors[0], alphaMode: 'blend', alpha: 0.85, fog: false }) });
    mesh.position.set(x, this.ground(x, y) + h, y);
    mesh.scale.set(0.3);
    this.view.root.addChild(mesh);
    this.booms.push({ mesh, t: 0, life, size, colors });
  }

  update(dt: number) {
    this.clock += dt;
    for (const p of this.pickups.values()) {
      const [x, y] = [p.sprite.position.x, p.sprite.position.z];
      p.sprite.position.y = this.ground(x, y) + 0.75 + Math.abs(Math.sin(this.clock * 2.5 + x)) * 0.25;
    }
    this.booms = this.booms.filter((b) => {
      b.t += dt;
      const k = b.t / b.life;
      b.mesh.scale.set(0.3 + k * b.size);
      (b.mesh.material as FlatMaterial).alpha = Math.max(0, 0.85 * (1 - k));
      (b.mesh.material as FlatMaterial).baseColor = k < 0.3 ? b.colors[0] : b.colors[1];
      if (k < 1) return true;
      b.mesh.material.destroy();
      b.mesh.destroy();
      return false;
    });
  }

  /** The camera right where the player's camera is (eye height), looking along yaw and pitch. */
  firstPerson(x: number, y: number, yaw: number, pitch: number, fovV: number) {
    const cam = this.view.camera;
    const ey = this.ground(x, y) + EYE;
    const r = yaw * D2R, p = pitch * D2R;
    cam.fov = fovV;
    cam.zoom = 1;
    cam.position.set(x, ey, y);
    // a crown right above the eye would fill the picture: away with it
    this.clearView({ x, y }, { x, y });
    cam.lookAt({ x: x + Math.cos(r) * Math.cos(p), y: ey + Math.sin(p), z: y + Math.sin(r) * Math.cos(p) });
  }

  /** The camera behind and above the player, looking past them in the direction of the camera. */
  chase(x: number, y: number, yaw: number, pitch: number, fovV = 58, smooth?: { x: number; y: number; z: number }) {
    const cam = this.view.camera;
    const r = yaw * D2R;
    const gy = this.ground(x, y);
    const head = gy + 1.7;
    // the boom gets shorter when a wall or a crown is in the way
    let back = 4.6;
    for (; back > 1; back -= 0.25) if (this.free(x - Math.cos(r) * back, y - Math.sin(r) * back, head + 1.2 + back * 0.12)) break;
    let cx = x - Math.cos(r) * back, cz = y - Math.sin(r) * back;
    let cy = Math.max(head + 0.65 + back * 0.12 - pitch * 0.03, this.ground(cx, cz) + 0.6);
    if (smooth) {
      // follow softly (the yaw turns fast)
      smooth.x += (cx - smooth.x) * 0.35;
      smooth.y += (cy - smooth.y) * 0.35;
      smooth.z += (cz - smooth.z) * 0.35;
      cx = smooth.x;
      cy = smooth.y;
      cz = smooth.z;
    }
    cam.fov = fovV;
    cam.zoom = 1;
    cam.position.set(cx, cy, cz);
    this.clearView({ x: cx, y: cz }, { x, y });
    // a point on the ground ahead: the own avatar stands in the lower third, feet included
    const t = 10;
    cam.lookAt({ x: x + Math.cos(r) * t, y: gy + 0.6 + Math.tan(pitch * D2R) * t, z: y + Math.sin(r) * t });
  }

  /** Is a point (for the chase camera) outside of walls and roofs? (Firs in the way are hidden instead.) */
  free(x: number, y: number, h: number): boolean {
    for (const b of this.map.rects) {
      if (b.kind === 'fence' || b.kind === 'log') continue;
      if (x > b.x0 - 0.3 && x < b.x1 + 0.3 && y > b.y0 - 0.3 && y < b.y1 + 0.3 && h < this.ground((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2) + b.h + 0.5) return false;
    }
    return true;
  }

  /**
   * Hides the firs between the chase camera (ax, ay) and the player (bx, by) (a = b: the firs
   * right around the eye) – and shows all of them again with `null`.
   */
  clearView(a: { x: number; y: number } | null, b?: { x: number; y: number }) {
    const dx = b ? b.x - a!.x : 0, dy = b ? b.y - a!.y : 0;
    const len2 = dx * dx + dy * dy || 1;
    this.trees.forEach((c, i) => {
      let hide = 0;
      if (a && b) {
        const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / len2));
        const px = a.x + dx * t - c.x, py = a.y + dy * t - c.y;
        hide = px * px + py * py < 1.9 * 1.9 ? 1 : 0;
      }
      if (hide === this.hidden[i]) return;
      this.hidden[i] = hide;
      this.firs.setVisibleAt(i, !hide);
    });
  }

  destroy() {
    this.view.destroy();
  }
}
