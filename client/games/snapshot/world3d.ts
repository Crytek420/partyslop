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
 *
 * Built from the 3D kit (client/js/common/3d): Stage3D, Props, Billboard, Bursts, heightGrid.
 */
import { Texture } from '/vendor/pixi.mjs';
import {
  Billboard,
  Bursts,
  Container3D,
  FlatMaterial,
  Geo,
  Mesh3D,
  PhongMaterial,
  Props,
  SphereGeometry,
  Sprite3D,
  firstPerson,
  heightGrid,
  nearest,
  rgbOf,
  shade,
  type Geometry3D,
  type RGB,
  type StageOptions,
  type View3D,
} from '/js/common/3d/index.js';
import {
  heightAt,
  lineOfSight,
  rng,
  EYE,
  MAP_H,
  MAP_W,
  PICKUP_SPOTS,
  STUNNED,
  TINY_SCALE,
  type Circle,
  type GrenadeRow,
  type Hazard,
  type Pickup,
  type PickupKind,
  type Rect,
  type SnapMap,
  type Status,
} from '/shared/games/snapshot.js';
import { iconCanvas } from './icons.js';

export const HAZE = 0xc3d3c4;
const D2R = Math.PI / 180;
/** metres of forest drawn around the map */
const RIM = 14;
/** the height of a player sprite (m) */
export const AVATAR_H = 1.9;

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
function roof(
  g: Geo,
  b: { x0: number; x1: number; z0: number; z1: number },
  eave: number,
  top: number,
  c: RGB,
  over = 0.35,
) {
  const x0 = b.x0 - over,
    x1 = b.x1 + over,
    z0 = b.z0 - over,
    z1 = b.z1 + over;
  if (x1 - x0 >= z1 - z0) {
    const zm = (z0 + z1) / 2;
    g.poly(
      [
        [x0, eave, z1],
        [x1, eave, z1],
        [x1, top, zm],
        [x0, top, zm],
      ],
      c,
    );
    g.poly(
      [
        [x1, eave, z0],
        [x0, eave, z0],
        [x0, top, zm],
        [x1, top, zm],
      ],
      shade(c, 0.8),
    );
    g.poly(
      [
        [x0 + over, eave, z0 + over],
        [x0 + over, eave, z1 - over],
        [x0 + over, top, zm],
      ],
      shade(C.wall, 0.8),
    );
    g.poly(
      [
        [x1 - over, eave, z1 - over],
        [x1 - over, eave, z0 + over],
        [x1 - over, top, zm],
      ],
      shade(C.wall, 0.85),
    );
  } else {
    const xm = (x0 + x1) / 2;
    g.poly(
      [
        [x1, eave, z1],
        [x1, eave, z0],
        [xm, top, z0],
        [xm, top, z1],
      ],
      shade(c, 0.85),
    );
    g.poly(
      [
        [x0, eave, z0],
        [x0, eave, z1],
        [xm, top, z1],
        [xm, top, z0],
      ],
      c,
    );
    g.poly(
      [
        [x0 + over, eave, z1 - over],
        [x1 - over, eave, z1 - over],
        [xm, top, z1 - over],
      ],
      shade(C.wall, 0.9),
    );
    g.poly(
      [
        [x1 - over, eave, z0 + over],
        [x0 + over, eave, z0 + over],
        [xm, top, z0 + over],
      ],
      shade(C.wall, 0.8),
    );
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
    const y0 = base + fy,
      y1 = y0 + 1.1;
    for (const t of wins(b.x1 - b.x0)) {
      const x = b.x0 + t;
      g.poly(
        [
          [x - 0.45, y0 - 0.08, b.y1 + off],
          [x + 0.45, y0 - 0.08, b.y1 + off],
          [x + 0.45, y1 + 0.08, b.y1 + off],
          [x - 0.45, y1 + 0.08, b.y1 + off],
        ],
        frame,
      );
      g.poly(
        [
          [x - 0.35, y0, b.y1 + off * 2],
          [x + 0.35, y0, b.y1 + off * 2],
          [x + 0.35, y1, b.y1 + off * 2],
          [x - 0.35, y1, b.y1 + off * 2],
        ],
        C.window,
      );
      g.poly(
        [
          [x + 0.45, y0 - 0.08, b.y0 - off],
          [x - 0.45, y0 - 0.08, b.y0 - off],
          [x - 0.45, y1 + 0.08, b.y0 - off],
          [x + 0.45, y1 + 0.08, b.y0 - off],
        ],
        frame,
      );
      g.poly(
        [
          [x + 0.35, y0, b.y0 - off * 2],
          [x - 0.35, y0, b.y0 - off * 2],
          [x - 0.35, y1, b.y0 - off * 2],
          [x + 0.35, y1, b.y0 - off * 2],
        ],
        C.window,
      );
    }
    for (const t of wins(b.y1 - b.y0)) {
      const z = b.y0 + t;
      g.poly(
        [
          [b.x1 + off, y0, z + 0.35],
          [b.x1 + off, y0, z - 0.35],
          [b.x1 + off, y1, z - 0.35],
          [b.x1 + off, y1, z + 0.35],
        ],
        C.window,
      );
      g.poly(
        [
          [b.x0 - off, y0, z - 0.35],
          [b.x0 - off, y0, z + 0.35],
          [b.x0 - off, y1, z + 0.35],
          [b.x0 - off, y1, z - 0.35],
        ],
        C.window,
      );
    }
  }
  if (door) {
    const x = (b.x0 + b.x1) / 2;
    g.poly(
      [
        [x - 0.8, base, b.y1 + off * 3],
        [x + 0.8, base, b.y1 + off * 3],
        [x + 0.8, base + 2.4, b.y1 + off * 3],
        [x - 0.8, base + 2.4, b.y1 + off * 3],
      ],
      C.door,
    );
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
    for (const y of [base + 3.2, eave - 0.25])
      g.box(b.x0 - 0.04, y, b.y0 - 0.04, b.x1 + 0.04, y + 0.25, b.y1 + 0.04, C.timber);
    const main = b.x1 - b.x0 > 10;
    roof(g, rz, eave, base + b.h, C.roof, 0.5);
    windows(g, b, base, main ? [1.2, 4.2] : [1.2], main, C.frame);
    if (main)
      g.box(b.x0 + 3, base + b.h - 2.5, b.y0 + 2, b.x0 + 4, base + b.h + 0.8, b.y0 + 3, C.chimney);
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
      const px = along ? b.x0 + t : (b.x0 + b.x1) / 2,
        pz = along ? (b.y0 + b.y1) / 2 : b.y0 + t;
      const gy = heightAt(px, pz, map.seed);
      g.box(px - 0.06, gy - 0.3, pz - 0.06, px + 0.06, gy + b.h, pz + 0.06, shade(C.wood, 0.8));
    }
    for (const ry of [0.35, 0.8]) {
      const y = base + ry * b.h;
      if (along)
        g.box(b.x0, y, (b.y0 + b.y1) / 2 - 0.03, b.x1, y + 0.1, (b.y0 + b.y1) / 2 + 0.03, C.wood);
      else
        g.box((b.x0 + b.x1) / 2 - 0.03, y, b.y0, (b.x0 + b.x1) / 2 + 0.03, y + 0.1, b.y1, C.wood);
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
  fig: Billboard;
  cam: Container3D;
  lens: Mesh3D;
}

export interface ForestOptions {
  ground: HTMLCanvasElement;
  /** extra rim trees around the map (off for small photo renders) */
  rim?: boolean;
}

/** The look of the forest for a Stage3D (haze, light, fog at the range of the cameras). */
export function forestStage(o: {
  parent?: HTMLElement;
  width?: number;
  height?: number;
  scale?: number | 'auto';
  fog?: { near: number; far: number };
}): StageOptions {
  return {
    ...o,
    background: HAZE,
    sky: 0xfff3df,
    groundLight: 0x5a6a3a,
    fog: { color: HAZE, ...(o.fog ?? { near: 22, far: 68 }) },
    sun: {
      color: 0xffe9c8,
      intensity: 1.3,
      from: { x: MAP_W / 2 - 40, y: 80, z: MAP_H / 2 - 30 },
      to: { x: MAP_W / 2, y: 0, z: MAP_H / 2 },
    },
    fov: 50,
    near: 0.2,
    far: 95,
  };
}

/** The 3D forest of a map, built into the view of a Stage3D. */
export class Forest3D {
  map: SnapMap;
  view: View3D;
  bodies = new Map<string, Body>();
  pickups = new Map<number, { sprite: Sprite3D; kind: PickupKind }>();
  hazards = new Map<number, Sprite3D>();
  balls = new Map<number, Mesh3D>();
  bursts: Bursts;
  icons = new Map<PickupKind, Texture>();
  clock = 0;
  ballGeo = new SphereGeometry({ radius: 0.16, widthSegments: 8, heightSegments: 6 });
  ballMat = new PhongMaterial({ baseColor: 0x2f4a22, shininess: 30 });
  camBodyGeo: Geometry3D;
  lensGeo: Geometry3D;
  camMat = new PhongMaterial({
    baseColor: 0xffffff,
    vertexColors: true,
    flatShading: true,
    doubleSided: true,
  });
  firs: Props;

  constructor(map: SnapMap, view: View3D, o: ForestOptions) {
    this.map = map;
    this.view = view;
    const root = view.root;
    this.bursts = new Bursts(root);

    // the ground: the texture of the TV map stretched over the hills (unlit: the shading is painted in)
    const hAt = (x: number, z: number) => this.ground(x, z);
    const terrain = heightGrid({
      x0: -RIM,
      z0: -RIM,
      x1: MAP_W + RIM,
      z1: MAP_H + RIM,
      height: hAt,
      uv: (x, z) => [Math.max(0, Math.min(1, x / MAP_W)), Math.max(0, Math.min(1, z / MAP_H))],
    });
    root.addChild(
      new Mesh3D({
        geometry: terrain,
        material: new FlatMaterial({ baseColorTexture: nearest(Texture.from(o.ground)) }),
      }),
    );

    const lowPoly = new PhongMaterial({
      baseColor: 0xffffff,
      vertexColors: true,
      flatShading: true,
      shininess: 4,
      specularStrength: 0.05,
    });
    // the firs of the map one by one (the chase camera hides the ones in its way)
    const firGeos = [0, 1, 2].map((v) => {
      const fg = new Geo();
      fir(fg, 0, 0, 0, v, 1);
      return fg.build();
    });
    const trees = map.circles.filter((c) => c.kind === 'tree');
    this.firs = new Props(
      firGeos,
      lowPoly,
      trees.map((c) => ({
        x: c.x,
        y: heightAt(c.x, c.y, map.seed),
        z: c.y,
        shape: c.v,
        scale: 0.95 + ((c.x * 7 + c.y * 13) % 5) * 0.06,
      })),
    );
    root.addChild(this.firs.mesh);

    // everything else that stands: one mesh
    const g = new Geo();
    for (const c of map.circles) {
      const gy = heightAt(c.x, c.y, map.seed);
      if (c.kind === 'rock')
        g.cone(c.x, gy - 0.3, c.y, c.r * 1.1, c.r * 0.55, c.h + 0.3, 6, C.rock, c.v);
      else if (c.kind === 'well') {
        g.cone(c.x, gy - 0.2, c.y, c.r, c.r, c.h + 0.2, 10, C.stone);
        for (const s of [-1, 1])
          g.box(
            c.x + s * c.r * 0.8 - 0.06,
            gy,
            c.y - 0.06,
            c.x + s * c.r * 0.8 + 0.06,
            gy + 2.2,
            c.y + 0.06,
            C.wood,
          );
        roof(
          g,
          { x0: c.x - c.r, x1: c.x + c.r, z0: c.y - 0.5, z1: c.y + 0.5 },
          gy + 2.1,
          gy + 2.8,
          C.shackRoof,
          0.2,
        );
      }
    }
    for (const b of map.rects) block(g, map, b);
    if (o.rim !== false) {
      for (const [x, z, v] of rimTrees(map.seed)) fir(g, x, z, hAt(x, z), v, 1.05);
    }
    root.addChild(new Mesh3D({ geometry: g.build(), material: lowPoly }));

    // the giant camera (body + lens), shared geometry
    const cb = new Geo();
    cb.box(-0.36, -0.22, -0.18, 0.36, 0.22, 0.18, rgbOf(0x2b2b30), rgbOf(0x45454c));
    cb.box(0.12, 0.22, -0.1, 0.32, 0.34, 0.08, rgbOf(0xe8e8f0)); // the flash
    cb.box(-0.3, 0.22, -0.08, -0.12, 0.29, 0.06, rgbOf(0xd02a2a)); // the shutter button
    this.camBodyGeo = cb.build();
    const lg = new Geo();
    lg.tube(0.17, 10, rgbOf(0x18181c), rgbOf(0x3a78c0));
    this.lensGeo = lg.build();
  }

  icon(kind: PickupKind): Texture {
    let t = this.icons.get(kind);
    if (!t) {
      t = nearest(Texture.from(iconCanvas(kind, 4)));
      this.icons.set(kind, t);
    }
    return t;
  }

  /** The ground height (also outside the map: the height of the edge). */
  ground(x: number, y: number) {
    return heightAt(
      Math.max(0, Math.min(MAP_W, x)),
      Math.max(0, Math.min(MAP_H, y)),
      this.map.seed,
    );
  }

  /** Is a camera position inside a wall or a roof? (Firs in the way are hidden instead.) */
  blocked = (x: number, h: number, y: number): boolean => {
    for (const b of this.map.rects) {
      if (b.kind === 'fence' || b.kind === 'log') continue;
      if (
        x > b.x0 - 0.3 &&
        x < b.x1 + 0.3 &&
        y > b.y0 - 0.3 &&
        y < b.y1 + 0.3 &&
        h < this.ground((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2) + b.h + 0.5
      )
        return true;
    }
    return false;
  };

  /** A player: the avatar canvases are painted asynchronously (see refreshAvatars). */
  addPlayer(pid: string, front: HTMLCanvasElement, back: HTMLCanvasElement) {
    if (this.bodies.has(pid)) return;
    const fig = new Billboard(front, back, AVATAR_H);
    const cam = new Container3D();
    const lens = new Mesh3D({ geometry: this.lensGeo, material: this.camMat });
    lens.position.set(0, 0, 0.18);
    lens.scale.set(1, 1, 0.25);
    cam.addChild(new Mesh3D({ geometry: this.camBodyGeo, material: this.camMat }), lens);
    cam.position.set(0, 1.0, 0.42);
    fig.gear.addChild(cam);
    this.view.root.addChild(fig.node);
    this.bodies.set(pid, { fig, cam, lens });
  }

  /** Repaints the avatar textures (selfies and gear load late). */
  refreshAvatars() {
    for (const b of this.bodies.values()) b.fig.refresh();
  }

  /** Places a player; `eye` is where the camera of the view is (front or back of the avatar). */
  setPlayer(pid: string, l: Look | null, eye: { x: number; y: number }, dt = 0) {
    const b = this.bodies.get(pid);
    if (!b) return;
    if (!l) return b.fig.set(null);
    b.fig.set({
      x: l.x,
      y: this.ground(l.x, l.y),
      z: l.y,
      yaw: l.yaw,
      eye: { x: eye.x, z: eye.y },
      moving: l.moving,
      dt,
      pace: l.status === 'speed' ? 18 : 11,
      scale: l.status === 'tiny' ? TINY_SCALE * 1.1 : 1,
      lying: l.status === 'slip',
      alpha: l.status === 'cloak' ? 0.25 : 1,
      tint: l.dazzled ? 0xffffaa : STUNNED.includes(l.status as Status) ? 0xffb0b0 : 0xffffff,
    });
    // the camera tilts with the pitch, the lens grows with the zoom
    b.cam.rotation.x = -l.pitch * D2R;
    b.lens.scale.set(1, 1, 0.25 + (l.zoom - 1) * 0.35);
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
      const sprite = new Sprite3D({
        texture: this.icon(kind),
        billboardMode: 'spherical',
        alphaMode: 'mask',
        alphaCutoff: 0.5,
        height: 0.9,
      });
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
        s = new Sprite3D({
          texture: this.icon(h.kind),
          billboardMode: 'cylindrical',
          anchor: { x: 0.5, y: 0.85 },
          alphaMode: 'mask',
          alphaCutoff: 0.5,
          height: 0.6,
        });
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
    this.bursts.add(x, this.ground(x, y) + 0.6, y, 3.5, 0.7, [0xfff0a0, 0xff7a1c]);
  }

  /** Somebody's flash: a white glow at their camera. */
  flash(x: number, y: number) {
    this.bursts.add(x, this.ground(x, y) + 1.1, y, 1.6, 0.3, [0xffffff, 0xfff8e0]);
  }

  update(dt: number) {
    this.clock += dt;
    for (const p of this.pickups.values()) {
      const [x, y] = [p.sprite.position.x, p.sprite.position.z];
      p.sprite.position.y =
        this.ground(x, y) + 0.75 + Math.abs(Math.sin(this.clock * 2.5 + x)) * 0.25;
    }
    this.bursts.update(dt);
  }

  /** The camera right where the player's camera is (eye height); crowns right at the eye are hidden. */
  firstPerson(x: number, y: number, yaw: number, pitch: number, fovV: number) {
    firstPerson(this.view.camera, x, this.ground(x, y) + EYE, y, yaw, pitch, fovV);
    this.firs.hideNear({ x, z: y });
  }

  /** Is the line from the eye to a point free of firs, walls and roofs? (Name tags behind them hide.) */
  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    return lineOfSight(this.map, ax, az, ay, bx, bz, by);
  }
}
