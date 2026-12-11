/**
 * Building blocks for 3D party games on top of PixiJS 3D:
 *
 * - `Props`: many copies of a few shapes (trees, rocks …) in one BatchedMesh3D; copies near a line
 *   can be hidden (the chase camera looks through the forest)
 * - `Billboard`: a player as a camera-facing sprite of the pixel avatar (front, back, lying), with
 *   a node for 3D attachments (a camera, a hat, a ball …)
 * - `Bursts`: flashes, explosions, puffs – growing and fading spheres
 * - `chaseCamera` / `firstPerson`: the two cameras of a third-person game
 */
import { Texture } from '/vendor/pixi.mjs';
import {
  BatchedMesh3D,
  Container3D,
  FlatMaterial,
  Matrix4,
  Mesh3D,
  RenderPassBit,
  SphereGeometry,
  Sprite3D,
  type Camera3D,
  type Geometry3D,
} from './pixi3d.js';

/** any material a batched slot takes (Phong, Flat, Standard …) */
type AnyMaterial = Parameters<BatchedMesh3D['setMaterialAt']>[1];

const D2R = Math.PI / 180;

/** Pixel art stays pixel art. */
export function nearest(t: Texture): Texture {
  t.source.scaleMode = 'nearest';
  return t;
}

export interface XZ {
  x: number;
  z: number;
}

// ------------------------------------------------------------------ props

export interface Prop {
  x: number;
  y: number;
  z: number;
  /** index into the shapes */
  shape: number;
  scale?: number;
  /** turned around y (radians) */
  turn?: number;
}

/** Many copies of a few static shapes, one draw call; single copies can be hidden. */
export class Props {
  mesh: BatchedMesh3D;
  items: Prop[];
  hidden: Uint8Array;

  constructor(shapes: Geometry3D[], material: AnyMaterial, items: Prop[]) {
    this.items = items;
    this.hidden = new Uint8Array(items.length);
    this.mesh = new BatchedMesh3D({ size: Math.max(1, items.length) });
    const m = new Matrix4();
    items.forEach((p, i) => {
      const s = p.scale ?? 1;
      m.makeScale(s, s, s);
      if (p.turn) m.multiply(new Matrix4().makeRotationY(p.turn));
      m.setPosition({ x: p.x, y: p.y, z: p.z });
      this.mesh.setGeometryAt(i, shapes[p.shape % shapes.length]);
      this.mesh.setMaterialAt(i, material);
      this.mesh.setMatrixAt(i, m);
      // without a pass a slot is never drawn
      this.mesh.setPassesAt(i, RenderPassBit.OPAQUE);
    });
  }

  /** Hides the copies within `r` of the segment a→b (a = b: around a point); `null` shows all. */
  hideNear(a: XZ | null, b: XZ = a ?? { x: 0, z: 0 }, r = 1.9) {
    const dx = b.x - (a?.x ?? 0),
      dz = b.z - (a?.z ?? 0);
    const len2 = dx * dx + dz * dz || 1;
    this.items.forEach((c, i) => {
      let hide = 0;
      if (a) {
        const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.z - a.z) * dz) / len2));
        const px = a.x + dx * t - c.x,
          pz = a.z + dz * t - c.z;
        hide = px * px + pz * pz < r * r ? 1 : 0;
      }
      if (hide === this.hidden[i]) return;
      this.hidden[i] = hide;
      this.mesh.setVisibleAt(i, !hide);
    });
  }
}

// ------------------------------------------------------------------ billboards

/** A canvas turned by 90° (lying on the back). */
function turnInto(src: HTMLCanvasElement, c: HTMLCanvasElement) {
  c.width = src.height;
  c.height = src.width;
  const g = c.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, c.width, c.height);
  g.translate(c.width, 0);
  g.rotate(Math.PI / 2);
  g.drawImage(src, 0, 0);
}

export interface BillboardPose {
  x: number;
  /** the ground under the feet */
  y: number;
  z: number;
  /** degrees; 0 looks along +x, 90 along +z */
  yaw: number;
  /** where the viewing camera is (picks the front or the back of the avatar) */
  eye: XZ;
  moving?: boolean;
  dt?: number;
  /** walking bobs faster */
  pace?: number;
  scale?: number;
  lying?: boolean;
  alpha?: number;
  tint?: number;
}

/**
 * A figure from a front and a back canvas (the pixel avatars of the platform), always facing the
 * camera around its vertical axis. `node` turns with the yaw: attachments look along local +z.
 */
export class Billboard {
  node = new Container3D();
  sprite: Sprite3D;
  /** turns with the figure; put 3D attachments here */
  gear = new Container3D();
  front: Texture;
  back: Texture;
  lying: Texture;
  lyingCanvas = document.createElement('canvas');
  walk = 0;
  height: number;
  frontCanvas: HTMLCanvasElement;
  backCanvas: HTMLCanvasElement;

  constructor(frontCanvas: HTMLCanvasElement, backCanvas: HTMLCanvasElement, height: number) {
    this.frontCanvas = frontCanvas;
    this.backCanvas = backCanvas;
    this.height = height;
    turnInto(frontCanvas, this.lyingCanvas);
    this.front = nearest(Texture.from(frontCanvas));
    this.back = nearest(Texture.from(backCanvas));
    this.lying = nearest(Texture.from(this.lyingCanvas));
    this.sprite = new Sprite3D({
      texture: this.front,
      billboardMode: 'cylindrical',
      anchor: { x: 0.5, y: 1 },
      alphaMode: 'mask',
      alphaCutoff: 0.5,
      height,
    });
    this.node.addChild(this.sprite, this.gear);
  }

  /** The avatars are painted asynchronously (selfies, gear): call now and then. */
  refresh() {
    turnInto(this.frontCanvas, this.lyingCanvas);
    this.front.source.update();
    this.back.source.update();
    this.lying.source.update();
  }

  set(p: BillboardPose | null) {
    this.node.visible = !!p;
    if (!p) return;
    const s = p.scale ?? 1;
    this.walk = p.moving ? this.walk + (p.dt ?? 0) * (p.pace ?? 11) : 0;
    const bob = p.moving ? Math.abs(Math.sin(this.walk)) * 0.04 * this.height * s : 0;
    this.node.position.set(p.x, p.y + bob, p.z);
    this.node.scale.set(s);
    const rad = p.yaw * D2R;
    this.node.lookAt({ x: p.x + Math.cos(rad), y: p.y + bob, z: p.z + Math.sin(rad) });
    let rel = rad - Math.atan2(p.eye.z - p.z, p.eye.x - p.x);
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const tex = p.lying ? this.lying : Math.abs(rel) < Math.PI / 2 ? this.front : this.back;
    if (this.sprite.texture !== tex) this.sprite.texture = tex;
    const h = this.height;
    this.sprite.setSize(
      p.lying ? { width: h, height: h * 0.55 } : { width: h * (tex.width / tex.height), height: h },
    );
    const alpha = p.alpha ?? 1;
    this.sprite.alpha = alpha;
    this.sprite.alphaMode = alpha < 1 ? 'blend' : 'mask';
    this.gear.visible = !p.lying && alpha === 1;
    this.sprite.tint = p.tint ?? 0xffffff;
  }
}

// ------------------------------------------------------------------ bursts

interface Burst {
  mesh: Mesh3D;
  mat: FlatMaterial;
  t: number;
  life: number;
  size: number;
  colors: [number, number];
}

/** Growing, fading spheres: flashes, fireballs, puffs. Call `update(dt)` every frame. */
export class Bursts {
  geo = new SphereGeometry({ radius: 1, widthSegments: 12, heightSegments: 8 });
  list: Burst[] = [];
  parent: Container3D;

  constructor(parent: Container3D) {
    this.parent = parent;
  }

  /** colours: the first while young, the second after 30 % of the life */
  add(x: number, y: number, z: number, size: number, life: number, colors: [number, number]) {
    const mat = new FlatMaterial({
      baseColor: colors[0],
      alphaMode: 'blend',
      alpha: 0.85,
      fog: false,
    });
    const mesh = new Mesh3D({ geometry: this.geo, material: mat });
    mesh.position.set(x, y, z);
    mesh.scale.set(0.3);
    this.parent.addChild(mesh);
    this.list.push({ mesh, mat, t: 0, life, size, colors });
  }

  update(dt: number) {
    this.list = this.list.filter((b) => {
      b.t += dt;
      const k = b.t / b.life;
      b.mesh.scale.set(0.3 + k * b.size);
      b.mat.alpha = Math.max(0, 0.85 * (1 - k));
      b.mat.baseColor = k < 0.3 ? b.colors[0] : b.colors[1];
      if (k < 1) return true;
      b.mat.destroy();
      b.mesh.destroy();
      return false;
    });
  }
}

// ------------------------------------------------------------------ cameras

/** The camera at an eye point, looking along yaw and pitch (degrees). */
export function firstPerson(
  cam: Camera3D,
  x: number,
  eyeY: number,
  z: number,
  yaw: number,
  pitch: number,
  fovV: number,
) {
  const r = yaw * D2R,
    p = pitch * D2R;
  cam.fov = fovV;
  cam.zoom = 1;
  cam.position.set(x, eyeY, z);
  cam.lookAt({
    x: x + Math.cos(r) * Math.cos(p),
    y: eyeY + Math.sin(p),
    z: z + Math.sin(r) * Math.cos(p),
  });
}

export interface ChaseOptions {
  /** the length of the boom behind the target (m), default 4.6 */
  back?: number;
  /** the target's head (m above its ground) */
  head?: number;
  /** how far ahead the camera looks (m), default 10 */
  ahead?: number;
  fovV?: number;
  /** the ground height anywhere */
  ground(x: number, z: number): number;
  /** a camera position is blocked (walls, roofs): the boom gets shorter */
  blocked?(x: number, y: number, z: number): boolean;
}

/**
 * A third-person camera behind and above a target, following softly. The target stands in the
 * lower third of the picture, feet included; pitch tilts the view.
 */
export class ChaseCam {
  pos = { x: 0, y: 0, z: 0 };
  init = false;
  o: ChaseOptions;

  constructor(o: ChaseOptions) {
    this.o = o;
  }

  /** Jump instead of gliding (start, respawn). */
  reset() {
    this.init = false;
  }

  /** Places the camera; returns its ground position (for hiding props in between). */
  update(cam: Camera3D, x: number, z: number, yaw: number, pitch: number): XZ {
    const o = this.o;
    const r = yaw * D2R;
    const gy = o.ground(x, z);
    const head = gy + (o.head ?? 1.7);
    let back = o.back ?? 4.6;
    for (; back > 1; back -= 0.25) {
      if (!o.blocked?.(x - Math.cos(r) * back, head + 1.2 + back * 0.12, z - Math.sin(r) * back))
        break;
    }
    const cx = x - Math.cos(r) * back,
      cz = z - Math.sin(r) * back;
    const cy = Math.max(head + 0.65 + back * 0.12 - pitch * 0.03, o.ground(cx, cz) + 0.6);
    const k = this.init ? 0.35 : 1;
    this.init = true;
    this.pos.x += (cx - this.pos.x) * k;
    this.pos.y += (cy - this.pos.y) * k;
    this.pos.z += (cz - this.pos.z) * k;
    cam.fov = o.fovV ?? 50;
    cam.zoom = 1;
    cam.position.set(this.pos.x, this.pos.y, this.pos.z);
    const t = o.ahead ?? 10;
    cam.lookAt({
      x: x + Math.cos(r) * t,
      y: gy + 0.6 + Math.tan(pitch * D2R) * t,
      z: z + Math.sin(r) * t,
    });
    return { x: this.pos.x, z: this.pos.z };
  }
}
