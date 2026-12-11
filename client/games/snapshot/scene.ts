/**
 * The forest of Schnappschuss Spektakel on the TV (PixiJS, 960×640 = 8 px per metre, scaled up
 * pixelated). Seen from above at a slant: the ground is a hill-shaded height map with contour
 * lines, everything that stands (firs, the mansion, shacks, hedges) is drawn upright and sorted by
 * its foot point. The players are not shown – the TV only tells what happens (photos, explosions,
 * traps, pickups); everybody plays on their phone.
 */
import {
  Application,
  Container,
  Graphics,
  Sprite,
  Text,
  Texture,
  TextureSource,
} from '/vendor/pixi.mjs';
import {
  buildMap,
  heightAt,
  BOOSTS,
  GRENADE_BLAST,
  MAP_W,
  MAP_H,
  POND,
  PICKUP_SPOTS,
  type Circle,
  type Pickup,
  type PickupKind,
  type Rect,
  type SnapMap,
  type PhotoInfo,
} from '/shared/games/snapshot.js';
import { iconCanvas } from './icons.js';
import { groundCanvas, hex, mix, css } from './ground.js';

export { groundCanvas };

/** pixels per metre on the stage, and of the ground texture (scaled up ×2: chunky pixels) */
const PX = 8;
const Q = 4;
export const W = MAP_W * PX;
export const H = MAP_H * PX;
/** upright things: how many screen pixels one metre of height takes */
const ZS = PX * 0.55;

// ------------------------------------------------------------------ things that stand

function canvasOf(
  w: number,
  h: number,
  draw: (c: CanvasRenderingContext2D) => void,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return c;
}

/** A Black Forest fir (3 looks): stacked tiers of needles, a bit of light on the left. */
export function firCanvas(v: number): HTMLCanvasElement {
  const w = 22,
    h = 40;
  const dark = [0x0c2717, 0x10301c, 0x0e2a20][v];
  const mid = [0x15402a, 0x1a4a28, 0x174535][v];
  const lite = [0x2a6a3c, 0x2f7536, 0x2a6a50][v];
  return canvasOf(w, h, (c) => {
    c.fillStyle = '#4a2f1c';
    c.fillRect(10, 33, 3, 6);
    const tiers = 5;
    for (let i = 0; i < tiers; i++) {
      const top = 2 + i * 6;
      const half = 3 + i * 1.8;
      const bottom = top + 10;
      c.fillStyle = css(dark);
      c.beginPath();
      c.moveTo(11, top);
      c.lineTo(11 + half + 1, bottom);
      c.lineTo(11 - half - 1, bottom);
      c.closePath();
      c.fill();
      c.fillStyle = css(mid);
      c.beginPath();
      c.moveTo(11, top + 1);
      c.lineTo(11 + half - 1, bottom - 1);
      c.lineTo(11 - half, bottom - 1);
      c.closePath();
      c.fill();
      c.fillStyle = css(lite);
      c.fillRect(Math.round(11 - half + 1), bottom - 2, Math.round(half * 0.6), 1);
    }
    // a little light on the tip
    c.fillStyle = css(lite);
    c.fillRect(10, 2, 1, 3);
  });
}

/** A Black Forest farmhouse block: a huge hipped roof, white walls with dark beams, red shutters. */
function drawMansion(g: Graphics, b: Rect, main: boolean) {
  const x = b.x0 * PX,
    w = (b.x1 - b.x0) * PX;
  const yBack = b.y0 * PX,
    yFront = b.y1 * PX;
  const wall = (main ? 3.6 : 3) * ZS * 1.6;
  const roofH = (main ? 6 : 4) * ZS;
  const top = yBack - roofH;
  // front wall
  g.rect(x, yFront - wall, w, wall).fill(0xeee4cc);
  g.rect(x, yFront - wall, w, 2).fill(0x3a2414);
  g.rect(x, yFront - 2, w, 2).fill(0x6a5a48);
  // timber frame
  for (let bx = x + 6; bx < x + w - 2; bx += 12) g.rect(bx, yFront - wall, 2, wall).fill(0x3a2414);
  g.rect(x, yFront - wall / 2, w, 2).fill(0x3a2414);
  // windows with red shutters and flower boxes
  for (let wx = x + 9; wx < x + w - 8; wx += 12) {
    for (const wy of [yFront - wall + 4, yFront - wall / 2 + 4]) {
      g.rect(wx - 3, wy, 3, 7).fill(0xb02a2a);
      g.rect(wx, wy, 6, 7).fill(0x23395a);
      g.rect(wx + 1, wy + 1, 2, 2).fill(0x8fc8ff);
      g.rect(wx + 6, wy, 3, 7).fill(0xb02a2a);
      g.rect(wx - 1, wy + 7, 8, 2).fill(0xff5a7a);
    }
  }
  // the door in the middle of the main house
  if (main) {
    const dx = x + w / 2 - 6;
    g.rect(dx - 2, yFront - 18, 16, 18).fill(0x3a2414);
    g.rect(dx, yFront - 16, 12, 16).fill(0x6b3b1e);
    g.rect(dx + 5, yFront - 16, 2, 16).fill(0x4a2810);
    g.rect(dx + 9, yFront - 8, 2, 2).fill(0xffd23f);
  }
  // the roof: the hip seen from above, slanting down to the walls, with an overhang
  const o = 6;
  const roof = 0x5a2a1c,
    roofLit = 0x7a3a26,
    roofDark = 0x3e1c12;
  g.poly([
    x - o,
    yFront - wall + 2,
    x + w + o,
    yFront - wall + 2,
    x + w - w * 0.22,
    top,
    x + w * 0.22,
    top,
  ]).fill(roof);
  // the far side and the ridge
  g.poly([
    x + w * 0.22,
    top,
    x + w - w * 0.22,
    top,
    x + w - w * 0.3,
    top - 4,
    x + w * 0.3,
    top - 4,
  ]).fill(roofDark);
  g.poly([x - o, yFront - wall + 2, x + w * 0.22, top, x + w * 0.22, top + 4]).fill(roofLit);
  g.poly([x + w + o, yFront - wall + 2, x + w - w * 0.22, top, x + w - w * 0.22, top + 4]).fill(
    roofDark,
  );
  // shingle rows
  for (let ry = top + 4; ry < yFront - wall; ry += 4) {
    const t = (ry - top) / (yFront - wall - top);
    const half = w * 0.28 + (w * 0.22 + o) * t;
    g.rect(x + w / 2 - half, ry, half * 2, 1).fill(roofDark);
  }
  if (main) {
    // chimney and a little dormer
    g.rect(x + w * 0.7, top - 10, 6, 12).fill(0x8a8a8a);
    g.rect(x + w * 0.7 - 1, top - 11, 8, 2).fill(0x555555);
    g.rect(x + w / 2 - 7, yFront - wall - 14, 14, 10).fill(0xeee4cc);
    g.rect(x + w / 2 - 4, yFront - wall - 12, 8, 6).fill(0x23395a);
    g.poly([
      x + w / 2 - 9,
      yFront - wall - 14,
      x + w / 2 + 9,
      yFront - wall - 14,
      x + w / 2,
      yFront - wall - 21,
    ]).fill(roofLit);
  }
}

function drawShack(g: Graphics, b: Rect) {
  const x = b.x0 * PX,
    w = (b.x1 - b.x0) * PX;
  const yBack = b.y0 * PX,
    yFront = b.y1 * PX;
  const wall = 2.4 * ZS * 1.6;
  const top = yBack - 2.4 * ZS;
  g.rect(x, yFront - wall, w, wall).fill(0x7a5232);
  for (let px = x + 3; px < x + w; px += 4) g.rect(px, yFront - wall, 1, wall).fill(0x5a3a20);
  g.rect(x + w / 2 - 4, yFront - 12, 8, 12).fill(0x3a2414);
  g.rect(x + 4, yFront - wall + 4, 6, 5).fill(0x23395a);
  g.rect(x + 5, yFront - wall + 5, 2, 2).fill(0x8fc8ff);
  // the roof (saddle, ridge across)
  g.poly([
    x - 3,
    yFront - wall + 1,
    x + w + 3,
    yFront - wall + 1,
    x + w + 3,
    top + (yFront - wall - top) * 0.45,
    x - 3,
    top + (yFront - wall - top) * 0.45,
  ]).fill(0x4a3a2a);
  g.poly([
    x - 3,
    top + (yFront - wall - top) * 0.45,
    x + w + 3,
    top + (yFront - wall - top) * 0.45,
    x + w + 3,
    top,
    x - 3,
    top,
  ]).fill(0x352819);
  g.rect(x - 3, top + (yFront - wall - top) * 0.45 - 1, w + 6, 2).fill(0x6a5236);
}

function drawHedge(g: Graphics, b: Rect) {
  const x = b.x0 * PX,
    w = (b.x1 - b.x0) * PX;
  const y0 = b.y0 * PX,
    y1 = b.y1 * PX;
  const up = b.h * ZS;
  g.rect(x, y1 - up, w, up).fill(0x174520);
  g.rect(x, y0 - up, w, y1 - y0).fill(0x2a6a30);
  for (let px = x + 1; px < x + w - 1; px += 3)
    g.rect(px, y0 - up + 1 + ((px / 3) % 2), 1, 1).fill(0x46904a);
}

function drawFence(g: Graphics, b: Rect) {
  const x = b.x0 * PX,
    w = (b.x1 - b.x0) * PX;
  const y0 = b.y0 * PX,
    y1 = b.y1 * PX;
  const up = b.h * ZS + 2;
  const across = w >= y1 - y0;
  if (across) {
    g.rect(x, y1 - up + 1, w, 1).fill(0xb08a5a);
    g.rect(x, y1 - up / 2, w, 1).fill(0xb08a5a);
    for (let px = x; px <= x + w; px += 6)
      g.rect(Math.min(px, x + w - 1), y1 - up, 1, up).fill(0x6a4a2a);
  } else {
    g.rect(x, y0 - up + 1, 1, y1 - y0).fill(0xb08a5a);
    for (let py = y0; py <= y1; py += 6) g.rect(x, Math.min(py, y1) - up, 1, up).fill(0x6a4a2a);
  }
}

function drawLog(g: Graphics, b: Rect) {
  const x = b.x0 * PX,
    w = (b.x1 - b.x0) * PX;
  const y0 = b.y0 * PX,
    y1 = b.y1 * PX;
  g.rect(x, y0 - 3, w, y1 - y0 + 3).fill(0x5a3a22);
  g.rect(x, y0 - 3, w, 1).fill(0x7a5232);
  if (w > y1 - y0) g.rect(x + w - 3, y0 - 3, 3, y1 - y0 + 3).fill(0xc8a070);
  else g.rect(x, y1 - 3, w, 3).fill(0xc8a070);
}

function drawRound(g: Graphics, c: Circle) {
  const x = c.x * PX,
    y = c.y * PX;
  if (c.kind === 'rock') {
    const r = c.r * PX;
    g.ellipse(x, y - 2, r, r * 0.7).fill(0x6a6e70);
    g.ellipse(x - 1, y - 4, r * 0.7, r * 0.45).fill(0x8a8f92);
    g.rect(x - r * 0.4, y - r * 0.6 - 3, 2, 1).fill(0xb0b5b8);
  } else if (c.kind === 'well') {
    const r = c.r * PX;
    g.ellipse(x, y - 3, r + 2, r * 0.7 + 2).fill(0x77736a);
    g.ellipse(x, y - 4, r, r * 0.6).fill(0x2f6fa8);
    g.rect(x - r - 2, y - 14, 2, 11).fill(0x5a3a20);
    g.rect(x + r, y - 14, 2, 11).fill(0x5a3a20);
    g.poly([x - r - 5, y - 14, x + r + 5, y - 14, x, y - 21]).fill(0x5a2a1c);
  }
}

// ------------------------------------------------------------------ players

export interface Runner {
  pid: string;
  color: number;
  name: string;
  front: HTMLCanvasElement;
  back: HTMLCanvasElement;
}

interface Fx {
  t: number;
  /** returns false when done */
  draw(g: Graphics, t: number): boolean;
}

/**
 * The TV map: only the forest, the pickups and what happens (explosions, traps, photos) – where
 * the players are is the secret of their phones.
 */
export class SnapStage {
  app = new Application();
  ready: Promise<void>;
  destroyed = false;
  map: SnapMap;
  ground: HTMLCanvasElement;
  firs: HTMLCanvasElement[];
  world = new Container();
  objects = new Container();
  tags = new Container();
  fxG = new Graphics();
  fx: Fx[] = [];
  labels: { t: number; text: Text | Sprite; x: number; y: number; life: number; rise: number }[] =
    [];
  shake = 0;
  icons = new Map<PickupKind, Texture>();
  pickupSprites = new Map<number, Container>();
  camTex: Texture | null = null;
  clock = 0;

  constructor(parent: HTMLElement, seed: number) {
    this.map = buildMap(seed);
    this.ground = groundCanvas(this.map);
    this.firs = [0, 1, 2].map(firCanvas);
    TextureSource.defaultOptions.scaleMode = 'nearest';
    this.ready = this.app
      .init({
        width: W,
        height: H,
        background: 0x0d1a10,
        antialias: false,
        resolution: 1,
        roundPixels: true,
        preference: 'webgl',
      })
      .then(() => {
        if (this.destroyed) return;
        const cv = this.app.canvas;
        cv.classList.add('sn-canvas');
        parent.append(cv);
        this.build();
        this.app.ticker.add((tk) => this.frame(tk.deltaMS / 1000));
      });
  }

  icon(kind: PickupKind): Texture {
    let t = this.icons.get(kind);
    if (!t) {
      t = Texture.from(iconCanvas(kind));
      this.icons.set(kind, t);
    }
    return t;
  }

  build() {
    const ground = new Sprite(Texture.from(this.ground));
    ground.scale.set(PX / Q);
    this.objects.sortableChildren = true;
    this.world.addChild(ground, this.objects, this.fxG, this.tags);
    this.app.stage.addChild(this.world);

    const firs = this.firs.map((c) => Texture.from(c));
    for (const c of this.map.circles) {
      if (c.kind === 'tree') {
        const s = new Sprite(firs[c.v]);
        s.anchor.set(0.5, 0.97);
        s.position.set(Math.round(c.x * PX), Math.round(c.y * PX));
        // older trees are taller
        s.scale.set(0.95 + ((c.x * 7 + c.y * 13) % 5) * 0.06);
        s.zIndex = c.y * PX;
        this.objects.addChild(s);
      } else if (c.kind !== 'pond') {
        const g = new Graphics();
        drawRound(g, c);
        g.zIndex = c.y * PX;
        this.objects.addChild(g);
      }
    }
    for (const b of this.map.rects) {
      const g = new Graphics();
      if (b.kind === 'mansion') drawMansion(g, b, b.x1 - b.x0 > 10);
      else if (b.kind === 'shack') drawShack(g, b);
      else if (b.kind === 'hedge') drawHedge(g, b);
      else if (b.kind === 'fence') drawFence(g, b);
      else drawLog(g, b);
      g.zIndex = b.y1 * PX;
      this.objects.addChild(g);
    }
  }

  /** The pickups lying on the map (bobbing icons on a glowing spot). */
  setPickups(list: Pickup[]) {
    const want = new Map(list.map((p) => [p.spot, p.kind]));
    for (const [spot, c] of this.pickupSprites) {
      if (want.get(spot) === (c as Container & { kind?: string }).kind) continue;
      c.destroy({ children: true });
      this.pickupSprites.delete(spot);
    }
    for (const [spot, kind] of want) {
      if (this.pickupSprites.has(spot)) continue;
      const [x, y] = PICKUP_SPOTS[spot];
      const c = new Container() as Container & { kind?: string };
      c.kind = kind;
      const glow = new Graphics()
        .ellipse(0, 0, 9, 4)
        .fill({ color: BOOSTS.includes(kind as never) ? 0xffe14d : 0xff6b3d, alpha: 0.45 });
      const s = new Sprite(this.icon(kind));
      s.anchor.set(0.5, 1);
      s.scale.set(1.6);
      s.label = 'icon';
      c.addChild(glow, s);
      c.position.set(x * PX, y * PX);
      c.zIndex = y * PX;
      this.objects.addChild(c);
      this.pickupSprites.set(spot, c);
    }
  }

  /**
   * A photo: a little camera pops up where each caught player stood, with a flash ring in the
   * colour of the photographer (the photographer's own spot stays secret).
   */
  snapped(p: PhotoInfo, color: number) {
    if (!this.camTex) this.camTex = Texture.from(cameraCanvas());
    for (const c of p.caught) {
      const at = p.scene.find((r) => r[0] === c.pid);
      if (!at) continue;
      const sx = at[1] * PX,
        sy = at[2] * PX - 18;
      this.fx.push({
        t: 0,
        draw: (g, t) => {
          g.circle(sx, sy, 6 + t * 34).stroke({
            width: 3,
            color: 0xffffff,
            alpha: Math.max(0, 1 - t / 0.5),
          });
          g.circle(sx, sy, 4 + t * 22).stroke({ width: 2, color, alpha: Math.max(0, 1 - t / 0.8) });
          return t < 0.8;
        },
      });
      const cam = new Sprite(this.camTex);
      cam.anchor.set(0.5, 1);
      cam.scale.set(2);
      cam.tint = c.counted ? 0xffffff : 0x9a9a9a;
      this.tags.addChild(cam);
      this.labels.push({ t: 0, text: cam, x: sx, y: sy + 8, life: 2.2, rise: 8 });
    }
  }

  /** A floating label above a spot. */
  label(s: string, x: number, y: number, color: number) {
    const text = new Text({
      text: s,
      style: {
        fontFamily: 'PressStart, monospace',
        fontSize: 12,
        fill: color,
        stroke: { color: 0x000000, width: 3 },
      },
      resolution: 2,
    });
    text.anchor.set(0.5, 1);
    this.tags.addChild(text);
    this.labels.push({ t: 0, text, x: x * PX, y: y * PX - 40, life: 1.6, rise: 24 });
  }

  /** A grenade goes off: fireball, smoke, the world shakes; sparkles where the hit players reappear. */
  boom(x: number, y: number, respawn: [string, number, number][]) {
    const sx = x * PX,
      sy = y * PX;
    const puffs = Array.from({ length: 10 }, (_, i) => ({
      a: (i / 10) * Math.PI * 2 + Math.random(),
      v: 20 + Math.random() * 30,
      r: 4 + Math.random() * 5,
    }));
    this.fx.push({
      t: 0,
      draw: (g, t) => {
        const R = GRENADE_BLAST * PX;
        if (t < 0.35) {
          g.circle(sx, sy - 4, R * (0.4 + t * 2)).fill({
            color: 0xffe14d,
            alpha: 0.8 * (1 - t / 0.35),
          });
          g.circle(sx, sy - 4, R * (0.2 + t * 1.5)).fill({
            color: 0xff6b1c,
            alpha: 0.9 * (1 - t / 0.35),
          });
        }
        for (const p of puffs) {
          const d = p.v * Math.min(t, 1.2);
          g.circle(
            sx + Math.cos(p.a) * d,
            sy - 6 + Math.sin(p.a) * d * 0.5 - t * 14,
            p.r * (1 + t),
          ).fill({ color: 0x55554f, alpha: Math.max(0, 0.6 - t * 0.4) });
        }
        return t < 1.5;
      },
    });
    this.shake = 0.5;
    this.label('BUMM!', x, y, 0xff6b1c);
    for (const [, rx, ry] of respawn) this.sparkle(rx, ry);
  }

  sparkle(x: number, y: number) {
    const sx = x * PX,
      sy = y * PX - 12;
    this.fx.push({
      t: 0,
      draw: (g, t) => {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + t * 3;
          const d = 6 + t * 26;
          g.rect(sx + Math.cos(a) * d - 1, sy + Math.sin(a) * d - 1, 3, 3).fill({
            color: 0xffffff,
            alpha: Math.max(0, 1 - t),
          });
        }
        return t < 1;
      },
    });
  }

  /** Somebody stepped on a banana / into a claymore. */
  trip(kind: 'banana' | 'claymore', x: number, y: number) {
    if (kind === 'claymore') {
      const sx = x * PX,
        sy = y * PX;
      this.fx.push({
        t: 0,
        draw: (g, t) => {
          g.circle(sx, sy - 6, 6 + t * 40).stroke({
            width: 3,
            color: 0xff3b3b,
            alpha: Math.max(0, 1 - t / 0.6),
          });
          return t < 0.6;
        },
      });
      this.shake = Math.max(this.shake, 0.2);
    }
    this.label(
      kind === 'banana' ? 'RUTSCH!' : 'FALLE!',
      x,
      y,
      kind === 'banana' ? 0xffe14d : 0xff3b3b,
    );
  }

  frame(dt: number) {
    this.clock += dt;
    // pickups bob
    for (const c of this.pickupSprites.values()) {
      const icon = c.getChildByLabel('icon');
      if (icon) icon.y = -2 - Math.abs(Math.sin(this.clock * 3 + c.x)) * 4;
    }
    // effects and labels
    const fx = this.fxG;
    fx.clear();
    this.fx = this.fx.filter((f) => {
      f.t += dt;
      return f.draw(fx, f.t);
    });
    this.labels = this.labels.filter((l) => {
      l.t += dt;
      l.text.position.set(l.x, l.y - l.t * l.rise);
      l.text.alpha = Math.max(0, Math.min(1, (l.life - l.t) / 0.5));
      if (l.t > l.life) {
        l.text.destroy();
        return false;
      }
      return true;
    });
    this.shake = Math.max(0, this.shake - dt);
    this.world.position.set(
      this.shake > 0 ? Math.round((Math.random() - 0.5) * 8 * this.shake) : 0,
      this.shake > 0 ? Math.round((Math.random() - 0.5) * 8 * this.shake) : 0,
    );
  }

  destroy() {
    this.destroyed = true;
    this.ready.then(() => this.app.destroy(true, { children: true, texture: true }));
  }
}

/** A 12×9 pixel camera for the photo markers. */
function cameraCanvas(): HTMLCanvasElement {
  return canvasOf(12, 9, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 2, 12, 7);
    g.fillRect(2, 0, 4, 3);
    g.fillStyle = '#3a3a42';
    g.fillRect(1, 3, 10, 5);
    g.fillStyle = '#fff';
    g.fillRect(3, 1, 2, 2);
    g.fillStyle = '#000';
    g.fillRect(4, 4, 4, 4);
    g.fillStyle = '#5aa0e0';
    g.fillRect(5, 5, 2, 2);
  });
}

export const colorOf = hex;
