/**
 * The forest of Schnappschuss Spektakel on the TV (PixiJS, 960×640 = 8 px per metre, scaled up
 * pixelated). Seen from above at a slant: the ground is a hill-shaded height map with contour
 * lines, everything that stands (firs, the mansion, shacks, hedges, the players) is drawn upright
 * and sorted by its foot point, so the forest hides who runs behind it. Name tags and the camera
 * cones stay on top so the room can always follow everybody.
 *
 * The server sends the positions 20 times per second; the scene draws one tick behind and
 * interpolates between the last two.
 */
import { Application, Container, Graphics, Sprite, Text, Texture, TextureSource } from '/vendor/pixi.mjs';
import { buildMap, heightAt, itemOf, lens, statusOf, BOOSTS, GRENADE_BLAST, MAP_W, MAP_H, PICKUP_SPOTS, POND, TICK_MS, type Circle, type GrenadeRow, type Hazard, type Pickup, type PickupKind, type Rect, type SnapMap, type TickRow, type PhotoInfo } from '/shared/games/snapshot.js';
import { iconCanvas } from './icons.js';

/** pixels per metre on the stage, and of the ground texture (scaled up ×2: chunky pixels) */
const PX = 8;
const Q = 4;
export const W = MAP_W * PX;
export const H = MAP_H * PX;
/** upright things: how many screen pixels one metre of height takes */
const ZS = PX * 0.55;
/** the cone on the field (m) – the real range is longer, shown when the flash fires */
const CONE = 7;
const AVATAR_PX = 30;

const hex = (s: string) => parseInt(s.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
const rgb = (n: number): [number, number, number] => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
const mix = (a: number, b: number, t: number) => {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  return (Math.round(r1 + (r2 - r1) * t) << 16) | (Math.round(g1 + (g2 - g1) * t) << 8) | Math.round(b1 + (b2 - b1) * t);
};
const css = (n: number, a = 1) => `rgba(${rgb(n).join(',')},${a})`;

// ------------------------------------------------------------------ the ground

/** The ground as one texture: height colours, hill shading, contour lines, paths, water, gardens. */
export function groundCanvas(map: SnapMap): HTMLCanvasElement {
  const w = MAP_W * Q;
  const hgt = MAP_H * Q;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = hgt;
  const g = c.getContext('2d')!;
  const hs = new Float32Array((w + 1) * (hgt + 1));
  for (let y = 0; y <= hgt; y++) for (let x = 0; x <= w; x++) hs[y * (w + 1) + x] = heightAt(x / Q, y / Q, map.seed);
  const img = g.createImageData(w, hgt);
  const d = img.data;
  const low = 0x1d3a24, high = 0x5b8a3c;
  let seed = map.seed | 1;
  const rnd = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) | 0;
    return ((seed >>> 8) & 0xffff) / 0xffff;
  };
  for (let y = 0; y < hgt; y++) {
    for (let x = 0; x < w; x++) {
      const h0 = hs[y * (w + 1) + x];
      const hx = hs[y * (w + 1) + x + 1];
      const hy = hs[(y + 1) * (w + 1) + x];
      // light from the north-west
      const nx = (h0 - hx) * Q;
      const ny = (h0 - hy) * Q;
      const lit = Math.max(0.55, Math.min(1.35, 1 + (-nx - ny) * 0.22));
      const col = mix(low, high, Math.max(0, Math.min(1, (h0 + 2.5) / 11)));
      const contour = Math.floor(h0 / 1.25) !== Math.floor(hx / 1.25) || Math.floor(h0 / 1.25) !== Math.floor(hy / 1.25);
      let [r, gg, b] = rgb(col);
      const k = lit * (contour ? 0.78 : 1) * (0.95 + rnd() * 0.1);
      r = Math.min(255, r * k);
      gg = Math.min(255, gg * k);
      b = Math.min(255, b * k);
      const i = (y * w + x) * 4;
      d[i] = r;
      d[i + 1] = gg;
      d[i + 2] = b;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  g.scale(Q, Q);

  // gardens and the lawn (on top, a bit see-through so the shading stays)
  for (const p of map.patches) {
    const pw = p.x1 - p.x0, ph = p.y1 - p.y0;
    if (p.kind === 'lawn') {
      g.fillStyle = css(0x6fae4c, 0.45);
      g.beginPath();
      g.ellipse((p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, pw / 2, ph / 2, 0, 0, Math.PI * 2);
      g.fill();
      // mowing stripes
      g.fillStyle = css(0x8cc864, 0.12);
      for (let x = p.x0; x < p.x1; x += 2) g.fillRect(x, p.y0 + 2, 1, ph - 4);
    } else if (p.kind === 'court') {
      g.fillStyle = css(0xcbb994, 0.9);
      g.fillRect(p.x0, p.y0, pw, ph);
    } else if (p.kind === 'flowers') {
      g.fillStyle = css(0x4f8f3a, 0.6);
      g.fillRect(p.x0, p.y0, pw, ph);
      const cols = [0xff5a7a, 0xffd23f, 0xffffff, 0xb36bff, 0xff8a3d];
      for (let y = p.y0 + 1; y < p.y1 - 0.5; y += 2) {
        for (let x = p.x0 + 0.5; x < p.x1 - 0.5; x += 0.75) {
          g.fillStyle = css(cols[Math.floor(rnd() * cols.length)], 0.95);
          g.fillRect(x + rnd() * 0.3, y + rnd() * 0.6, 0.5, 0.5);
        }
      }
    } else {
      // vegetable rows / beds: dark soil with green rows
      g.fillStyle = css(0x5a3e26, 0.9);
      g.fillRect(p.x0, p.y0, pw, ph);
      for (let y = p.y0 + 0.5; y < p.y1; y += 1.25) {
        g.fillStyle = css(p.kind === 'veg' ? 0x7fc04a : 0x9ad35a, 0.9);
        for (let x = p.x0 + 0.4; x < p.x1 - 0.3; x += 0.7) g.fillRect(x, y, 0.5, 0.5);
      }
    }
  }

  // paths: a dark edge, then the dirt
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const [wid, col] of [[2.6, css(0x4a3520, 0.8)], [2.0, css(0x8b6b45, 0.95)], [0.6, css(0xa88458, 0.6)]] as const) {
    g.strokeStyle = col;
    g.lineWidth = wid;
    for (const p of map.paths) {
      g.beginPath();
      p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    }
  }
  // the creek and the pond
  for (const [wid, col] of [[1.8, css(0x1d4a6e)], [1.2, css(0x3a7bbf)], [0.4, css(0x8fd0f0, 0.8)]] as const) {
    g.strokeStyle = col;
    g.lineWidth = wid;
    g.beginPath();
    map.creek.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  }
  g.fillStyle = css(0x1d4a6e);
  g.beginPath();
  g.ellipse(POND.x, POND.y, POND.r + 0.5, POND.r + 0.3, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = css(0x2f6fa8);
  g.beginPath();
  g.ellipse(POND.x, POND.y, POND.r, POND.r - 0.2, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = css(0x9fd8f5, 0.6);
  g.fillRect(POND.x - 2, POND.y - 2, 1.5, 0.3);
  g.fillRect(POND.x + 0.5, POND.y + 1, 2, 0.3);
  // water lilies
  g.fillStyle = css(0x5fae4c);
  for (const [lx, ly] of [[-1.8, 1.2], [1.6, -1.6], [0.4, 2.4]]) g.fillRect(POND.x + lx, POND.y + ly, 0.7, 0.6);

  // shadows of the trees (the forest floor gets darker in the thickets)
  for (const cc of map.circles) {
    if (cc.kind !== 'tree') continue;
    g.fillStyle = 'rgba(8, 20, 10, 0.35)';
    g.beginPath();
    g.ellipse(cc.x + 0.5, cc.y + 0.3, 1.5, 0.9, 0, 0, Math.PI * 2);
    g.fill();
    // needles on the ground
    g.fillStyle = 'rgba(70, 52, 30, 0.25)';
    g.fillRect(cc.x - 1.2, cc.y - 0.2, 2.4, 0.8);
  }
  return c;
}

// ------------------------------------------------------------------ things that stand

function canvasOf(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return c;
}

/** A Black Forest fir (3 looks): stacked tiers of needles, a bit of light on the left. */
export function firCanvas(v: number): HTMLCanvasElement {
  const w = 22, h = 40;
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
  const x = b.x0 * PX, w = (b.x1 - b.x0) * PX;
  const yBack = b.y0 * PX, yFront = b.y1 * PX;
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
  const roof = 0x5a2a1c, roofLit = 0x7a3a26, roofDark = 0x3e1c12;
  g.poly([x - o, yFront - wall + 2, x + w + o, yFront - wall + 2, x + w - w * 0.22, top, x + w * 0.22, top]).fill(roof);
  // the far side and the ridge
  g.poly([x + w * 0.22, top, x + w - w * 0.22, top, x + w - w * 0.3, top - 4, x + w * 0.3, top - 4]).fill(roofDark);
  g.poly([x - o, yFront - wall + 2, x + w * 0.22, top, x + w * 0.22, top + 4]).fill(roofLit);
  g.poly([x + w + o, yFront - wall + 2, x + w - w * 0.22, top, x + w - w * 0.22, top + 4]).fill(roofDark);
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
    g.poly([x + w / 2 - 9, yFront - wall - 14, x + w / 2 + 9, yFront - wall - 14, x + w / 2, yFront - wall - 21]).fill(roofLit);
  }
}

function drawShack(g: Graphics, b: Rect) {
  const x = b.x0 * PX, w = (b.x1 - b.x0) * PX;
  const yBack = b.y0 * PX, yFront = b.y1 * PX;
  const wall = 2.4 * ZS * 1.6;
  const top = yBack - 2.4 * ZS;
  g.rect(x, yFront - wall, w, wall).fill(0x7a5232);
  for (let px = x + 3; px < x + w; px += 4) g.rect(px, yFront - wall, 1, wall).fill(0x5a3a20);
  g.rect(x + w / 2 - 4, yFront - 12, 8, 12).fill(0x3a2414);
  g.rect(x + 4, yFront - wall + 4, 6, 5).fill(0x23395a);
  g.rect(x + 5, yFront - wall + 5, 2, 2).fill(0x8fc8ff);
  // the roof (saddle, ridge across)
  g.poly([x - 3, yFront - wall + 1, x + w + 3, yFront - wall + 1, x + w + 3, top + (yFront - wall - top) * 0.45, x - 3, top + (yFront - wall - top) * 0.45]).fill(0x4a3a2a);
  g.poly([x - 3, top + (yFront - wall - top) * 0.45, x + w + 3, top + (yFront - wall - top) * 0.45, x + w + 3, top, x - 3, top]).fill(0x352819);
  g.rect(x - 3, top + (yFront - wall - top) * 0.45 - 1, w + 6, 2).fill(0x6a5236);
}

function drawHedge(g: Graphics, b: Rect) {
  const x = b.x0 * PX, w = (b.x1 - b.x0) * PX;
  const y0 = b.y0 * PX, y1 = b.y1 * PX;
  const up = b.h * ZS;
  g.rect(x, y1 - up, w, up).fill(0x174520);
  g.rect(x, y0 - up, w, y1 - y0).fill(0x2a6a30);
  for (let px = x + 1; px < x + w - 1; px += 3) g.rect(px, y0 - up + 1 + ((px / 3) % 2), 1, 1).fill(0x46904a);
}

function drawFence(g: Graphics, b: Rect) {
  const x = b.x0 * PX, w = (b.x1 - b.x0) * PX;
  const y0 = b.y0 * PX, y1 = b.y1 * PX;
  const up = b.h * ZS + 2;
  const across = w >= y1 - y0;
  if (across) {
    g.rect(x, y1 - up + 1, w, 1).fill(0xb08a5a);
    g.rect(x, y1 - up / 2, w, 1).fill(0xb08a5a);
    for (let px = x; px <= x + w; px += 6) g.rect(Math.min(px, x + w - 1), y1 - up, 1, up).fill(0x6a4a2a);
  } else {
    g.rect(x, y0 - up + 1, 1, y1 - y0).fill(0xb08a5a);
    for (let py = y0; py <= y1; py += 6) g.rect(x, Math.min(py, y1) - up, 1, up).fill(0x6a4a2a);
  }
}

function drawLog(g: Graphics, b: Rect) {
  const x = b.x0 * PX, w = (b.x1 - b.x0) * PX;
  const y0 = b.y0 * PX, y1 = b.y1 * PX;
  g.rect(x, y0 - 3, w, y1 - y0 + 3).fill(0x5a3a22);
  g.rect(x, y0 - 3, w, 1).fill(0x7a5232);
  if (w > y1 - y0) g.rect(x + w - 3, y0 - 3, 3, y1 - y0 + 3).fill(0xc8a070);
  else g.rect(x, y1 - 3, w, 3).fill(0xc8a070);
}

function drawRound(g: Graphics, c: Circle) {
  const x = c.x * PX, y = c.y * PX;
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

interface Shown {
  r: Runner;
  body: Container;
  sprite: Sprite;
  texFront: Texture;
  texBack: Texture;
  shadow: Graphics;
  /** the comically oversized camera */
  cam: Graphics;
  /** status effects around the player (speed lines, net, stars) */
  aura: Graphics;
  tag: Container;
  badge: Sprite;
  cone: Graphics;
  walk: number;
  /** shake after being photographed */
  hit: number;
  item: number;
}

interface Fx {
  t: number;
  /** returns false when done */
  draw(g: Graphics, t: number): boolean;
}

interface Ball {
  id: number;
  prev: [number, number, number];
  cur: [number, number, number];
}

export class SnapStage {
  app = new Application();
  ready: Promise<void>;
  destroyed = false;
  map: SnapMap;
  ground: HTMLCanvasElement;
  firs: HTMLCanvasElement[];
  world = new Container();
  objects = new Container();
  cones = new Container();
  tags = new Container();
  fxG = new Graphics();
  ballG = new Graphics();
  screenFlash = new Graphics();
  shown: Shown[] = [];
  prev: TickRow[] = [];
  cur: TickRow[] = [];
  curAt = 0;
  balls = new Map<number, Ball>();
  fx: Fx[] = [];
  labels: { t: number; text: Text; x: number; y: number }[] = [];
  screenFlashT = 1;
  shake = 0;
  texTick = 0;
  icons = new Map<PickupKind, Texture>();
  pickupSprites = new Map<number, Container>();
  hazardSprites = new Map<number, Sprite>();
  clock = 0;

  constructor(parent: HTMLElement, seed: number, runners: Runner[], tick: TickRow[]) {
    this.map = buildMap(seed);
    this.ground = groundCanvas(this.map);
    this.firs = [0, 1, 2].map(firCanvas);
    this.prev = tick;
    this.cur = tick;
    this.curAt = performance.now();
    TextureSource.defaultOptions.scaleMode = 'nearest';
    this.ready = this.app.init({ width: W, height: H, background: 0x0d1a10, antialias: false, resolution: 1, roundPixels: true, preference: 'webgl' }).then(() => {
      if (this.destroyed) return;
      const cv = this.app.canvas;
      cv.classList.add('sn-canvas');
      parent.append(cv);
      this.build(runners);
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

  build(runners: Runner[]) {
    const ground = new Sprite(Texture.from(this.ground));
    ground.scale.set(PX / Q);
    this.objects.sortableChildren = true;
    this.world.addChild(ground, this.cones, this.objects, this.ballG, this.fxG, this.tags);
    this.app.stage.addChild(this.world, this.screenFlash);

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

    for (const r of runners) {
      const texFront = Texture.from(r.front);
      const texBack = Texture.from(r.back);
      const sprite = new Sprite(texFront);
      sprite.anchor.set(0.5, 1);
      sprite.scale.set(AVATAR_PX / r.front.height);
      const shadow = new Graphics().ellipse(0, 0, 7, 3).fill({ color: 0x000000, alpha: 0.35 });
      const aura = new Graphics();
      const cam = new Graphics();
      const body = new Container();
      body.addChild(shadow, aura, sprite);
      this.objects.addChild(body, cam);
      const cone = new Graphics();
      this.cones.addChild(cone);
      const tag = new Container();
      const label = new Text({ text: r.name, style: { fontFamily: 'VT323, monospace', fontSize: 14, fill: 0xffffff }, resolution: 2 });
      label.anchor.set(0.5, 1);
      const bg = new Graphics().roundRect(-label.width / 2 - 4, -label.height - 1, label.width + 8, label.height + 1, 3).fill({ color: r.color, alpha: 0.85 });
      // a pointer below the tag, so a player hidden in the forest can still be found
      bg.poly([-3, 0, 3, 0, 0, 4]).fill({ color: r.color, alpha: 0.85 });
      // the held item next to the name
      const badge = new Sprite();
      badge.anchor.set(0, 1);
      badge.position.set(label.width / 2 + 5, 0);
      tag.addChild(bg, label, badge);
      this.tags.addChild(tag);
      this.shown.push({ r, body, sprite, texFront, texBack, shadow, cam, aura, tag, badge, cone, walk: 0, hit: 0, item: 0 });
    }
  }

  /** New positions from the server. */
  push(rows: TickRow[], balls: GrenadeRow[] = []) {
    this.prev = this.cur;
    this.cur = rows;
    this.curAt = performance.now();
    const seen = new Set<number>();
    for (const [id, x, y, z] of balls) {
      seen.add(id);
      const b = this.balls.get(id);
      if (b) {
        b.prev = b.cur;
        b.cur = [x, y, z];
      } else this.balls.set(id, { id, prev: [x, y, z], cur: [x, y, z] });
    }
    for (const id of [...this.balls.keys()]) if (!seen.has(id)) this.balls.delete(id);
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
      const glow = new Graphics().ellipse(0, 0, 9, 4).fill({ color: BOOSTS.includes(kind as never) ? 0xffe14d : 0xff6b3d, alpha: 0.45 });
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

  /** Bananas and claymores on the ground (see-through until armed). */
  setHazards(list: Hazard[]) {
    const ids = new Set(list.map((h) => h.id));
    for (const [id, s] of this.hazardSprites) {
      if (ids.has(id)) continue;
      s.destroy();
      this.hazardSprites.delete(id);
    }
    for (const h of list) {
      let s = this.hazardSprites.get(h.id);
      if (!s) {
        s = new Sprite(this.icon(h.kind));
        s.anchor.set(0.5, 0.8);
        s.position.set(h.x * PX, h.y * PX);
        s.zIndex = h.y * PX - 2;
        this.objects.addChild(s);
        this.hazardSprites.set(h.id, s);
      }
      s.alpha = h.armed ? 1 : 0.5;
    }
  }

  /** The flash of a photo: a white cone over the whole range, the room flashes, the caught jump. */
  flash(p: PhotoInfo, color: number) {
    const { fovH, range } = lens(p.zoom);
    this.fx.push({
      t: 0,
      draw: (g, t) => {
        const a = Math.max(0, 1 - t / 0.45);
        const rad = (p.yaw * Math.PI) / 180;
        const half = ((fovH / 2) * Math.PI) / 180;
        const sx = p.x * PX, sy = p.y * PX - 14;
        if (a > 0) {
          g.moveTo(sx, sy).arc(sx, sy, range * PX, rad - half, rad + half).closePath().fill({ color: 0xffffff, alpha: 0.5 * a });
          g.circle(sx, sy, 6 + t * 70).fill({ color: 0xffffff, alpha: a });
        }
        for (const c of p.caught) {
          const s = this.shown.find((x) => x.r.pid === c.pid);
          if (s) g.circle(s.body.x, s.body.y - 14, 8 + t * 30).stroke({ width: 2, color: color, alpha: Math.max(0, 1 - t / 0.9) });
        }
        return t < 0.9;
      },
    });
    this.screenFlashT = 0;
    for (const c of p.caught) {
      const s = this.shown.find((x) => x.r.pid === c.pid);
      if (s) s.hit = 1;
    }
    this.label(p.caught.length ? (p.kept ? '📸' : '↺') : '✗', p.x, p.y, p.kept ? 0xffe14d : 0xff5a7a);
  }

  /** A floating label above a spot. */
  label(s: string, x: number, y: number, color: number) {
    const text = new Text({ text: s, style: { fontFamily: 'PressStart, monospace', fontSize: 12, fill: color, stroke: { color: 0x000000, width: 3 } }, resolution: 2 });
    text.anchor.set(0.5, 1);
    this.tags.addChild(text);
    this.labels.push({ t: 0, text, x: x * PX, y: y * PX - 40 });
  }

  /** A grenade goes off: fireball, smoke, the world shakes; the hit players pop up at their spawns. */
  boom(x: number, y: number, respawn: [string, number, number][]) {
    const sx = x * PX, sy = y * PX;
    const puffs = Array.from({ length: 10 }, (_, i) => ({ a: (i / 10) * Math.PI * 2 + Math.random(), v: 20 + Math.random() * 30, r: 4 + Math.random() * 5 }));
    this.fx.push({
      t: 0,
      draw: (g, t) => {
        const R = GRENADE_BLAST * PX;
        if (t < 0.35) {
          g.circle(sx, sy - 4, R * (0.4 + t * 2)).fill({ color: 0xffe14d, alpha: 0.8 * (1 - t / 0.35) });
          g.circle(sx, sy - 4, R * (0.2 + t * 1.5)).fill({ color: 0xff6b1c, alpha: 0.9 * (1 - t / 0.35) });
        }
        for (const p of puffs) {
          const d = p.v * Math.min(t, 1.2);
          g.circle(sx + Math.cos(p.a) * d, sy - 6 + Math.sin(p.a) * d * 0.5 - t * 14, p.r * (1 + t)).fill({ color: 0x55554f, alpha: Math.max(0, 0.6 - t * 0.4) });
        }
        return t < 1.5;
      },
    });
    this.shake = 0.5;
    this.label('BUMM!', x, y, 0xff6b1c);
    for (const [, rx, ry] of respawn) this.sparkle(rx, ry);
  }

  sparkle(x: number, y: number) {
    const sx = x * PX, sy = y * PX - 12;
    this.fx.push({
      t: 0,
      draw: (g, t) => {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + t * 3;
          const d = 6 + t * 26;
          g.rect(sx + Math.cos(a) * d - 1, sy + Math.sin(a) * d - 1, 3, 3).fill({ color: 0xffffff, alpha: Math.max(0, 1 - t) });
        }
        return t < 1;
      },
    });
  }

  /** Somebody stepped on a banana / into a claymore. */
  trip(kind: 'banana' | 'claymore', x: number, y: number) {
    if (kind === 'claymore') {
      const sx = x * PX, sy = y * PX;
      this.fx.push({
        t: 0,
        draw: (g, t) => {
          g.circle(sx, sy - 6, 6 + t * 40).stroke({ width: 3, color: 0xff3b3b, alpha: Math.max(0, 1 - t / 0.6) });
          return t < 0.6;
        },
      });
      this.shake = Math.max(this.shake, 0.2);
    }
    this.label(kind === 'banana' ? 'RUTSCH!' : 'FALLE!', x, y, kind === 'banana' ? 0xffe14d : 0xff3b3b);
  }

  frame(dt: number) {
    this.clock += dt;
    // avatars are painted asynchronously (selfies, gear): refresh their textures now and then
    this.texTick += dt;
    if (this.texTick > 1) {
      this.texTick = 0;
      for (const s of this.shown) {
        s.texFront.source.update();
        s.texBack.source.update();
      }
    }
    const k = Math.max(0, Math.min(1, (performance.now() - this.curAt) / TICK_MS));
    this.shown.forEach((s, i) => {
      const a = this.prev[i] || this.cur[i];
      const b = this.cur[i];
      if (!a || !b) return;
      // a jump (respawn) is not interpolated
      const far = Math.hypot(b[0] - a[0], b[1] - a[1]) > 3;
      const x = far ? b[0] : a[0] + (b[0] - a[0]) * k;
      const y = far ? b[1] : a[1] + (b[1] - a[1]) * k;
      let dyaw = b[2] - a[2];
      if (dyaw > 180) dyaw -= 360;
      if (dyaw < -180) dyaw += 360;
      const yaw = a[2] + dyaw * k;
      const pitch = b[3];
      const moving = b[4] === 1;
      const ready = b[5] === 1;
      const zoom = b[6] / 10;
      const status = statusOf(b[7]);
      const item = itemOf(b[8]);
      const tiny = status === 'tiny' ? 0.55 : 1;
      const sx = x * PX, sy = y * PX;
      s.walk = moving ? s.walk + dt * (status === 'speed' ? 20 : 12) : 0;
      s.hit = Math.max(0, s.hit - dt * 1.5);
      const bob = moving ? Math.abs(Math.sin(s.walk)) * 2 * tiny : 0;
      const shake = s.hit > 0 ? Math.sin(s.hit * 40) * 2 * s.hit : 0;
      s.body.position.set(Math.round(sx + shake), Math.round(sy));
      s.body.zIndex = sy;
      s.sprite.y = -bob;
      // seen from behind while walking up the screen; mirrored when looking left
      const rad = (yaw * Math.PI) / 180;
      const back = Math.sin(rad) < -0.35;
      s.sprite.texture = back ? s.texBack : s.texFront;
      const sc = (AVATAR_PX / s.r.front.height) * tiny;
      const lying = status === 'slip';
      s.sprite.scale.set(Math.cos(rad) < -0.2 && !back ? -sc : sc, sc);
      s.sprite.rotation = lying ? -Math.PI / 2 : 0;
      if (lying) s.sprite.position.set(-AVATAR_PX * 0.4 * tiny, -3);
      else s.sprite.x = 0;
      // the cloak: barely there (the room still sees a shimmer)
      const alpha = status === 'cloak' ? 0.18 + Math.abs(Math.sin(this.clock * 5)) * 0.12 : 1;
      s.body.alpha = alpha;

      // the huge camera: in front of the chest, the lens grows with the zoom
      const cam = s.cam;
      cam.clear();
      cam.alpha = alpha;
      if (!lying) {
        const cx = sx + Math.cos(rad) * 6 * tiny;
        const cy = sy - (AVATAR_PX * 0.45 + bob) * tiny + Math.sin(rad) * 2;
        const w = 15 * tiny, h = 10 * tiny;
        cam.rect(cx - w / 2, cy - h / 2, w, h).fill(0x2b2b30);
        cam.rect(cx - w / 2, cy - h / 2, w, 2 * tiny).fill(0x55555c);
        cam.rect(cx - w / 2 + 2 * tiny, cy - h / 2 - 3 * tiny, 5 * tiny, 3 * tiny).fill(ready ? 0xffffff : 0x77777f);
        const len = (4 + (zoom - 1) * 5) * tiny;
        const lx = cx + Math.cos(rad) * (w / 2 + len / 2), ly = cy + Math.sin(rad) * (h / 2 + len / 2) * 0.6;
        cam.moveTo(cx + Math.cos(rad) * w * 0.3, cy + Math.sin(rad) * h * 0.3).lineTo(lx, ly).stroke({ width: 7 * tiny, color: 0x18181c });
        cam.circle(lx, ly, 3.5 * tiny).fill(0x3a78c0);
        cam.rect(lx - 1, ly - 2, 1, 1).fill(0xffffff);
        cam.zIndex = back ? sy - 0.5 : sy + 0.5;
      }

      // status effects
      const au = s.aura;
      au.clear();
      if (status === 'speed') {
        for (let j = 0; j < 3; j++) {
          const l = 8 + ((this.clock * 60 + j * 7) % 10);
          const oy = -6 - j * 7;
          au.rect(-Math.cos(rad) * (8 + l) - l / 2, oy, l, 2).fill({ color: 0xffe14d, alpha: 0.8 });
        }
        au.ellipse(0, 0, 10, 4).stroke({ width: 1, color: 0xffe14d, alpha: 0.9 });
      } else if (status === 'tiny') {
        au.ellipse(0, 0, 6, 2.5).stroke({ width: 1, color: 0xff5a7a, alpha: 0.8 });
      } else if (status === 'slip') {
        for (let j = 0; j < 3; j++) {
          const a = this.clock * 4 + (j * Math.PI * 2) / 3;
          au.rect(Math.cos(a) * 10 - 1, -14 + Math.sin(a) * 4 - 1, 3, 3).fill(0xffe14d);
        }
      } else if (status === 'trap') {
        const on = Math.sin(this.clock * 10) > 0;
        au.ellipse(0, 0, 12, 5).stroke({ width: 2, color: 0xff3b3b, alpha: on ? 1 : 0.4 });
        for (let j = -2; j <= 2; j++) {
          au.moveTo(-10 + j * 4, -AVATAR_PX).lineTo(10 + j * 4, 0).stroke({ width: 1, color: 0xc0c0c0, alpha: 0.8 });
          au.moveTo(10 + j * 4, -AVATAR_PX).lineTo(-10 + j * 4, 0).stroke({ width: 1, color: 0xc0c0c0, alpha: 0.8 });
        }
      }

      // the name tag stays inside the map (players at the edge); the held item next to it
      const itemNo = b[8];
      if (itemNo !== s.item) {
        s.item = itemNo;
        s.badge.texture = item ? this.icon(item) : Texture.EMPTY;
      }
      const tagHalf = s.tag.width / 2 + 2;
      s.tag.position.set(Math.round(Math.max(tagHalf, Math.min(W - tagHalf, sx))), Math.round(Math.max(s.tag.height + 2, sy - AVATAR_PX * tiny - 4 - bob)));
      s.tag.alpha = status === 'cloak' ? 0.5 : 1;

      // the camera cone: brighter while the flash is charged; narrower with zoom; the pitch as an arrow at the tip
      const g = s.cone;
      g.clear();
      if (status === 'cloak') return;
      const { fovH } = lens(zoom);
      const half = ((fovH / 2) * Math.PI) / 180;
      const R = CONE * PX * Math.min(2, zoom);
      const cy = sy - 10;
      g.moveTo(sx, cy).arc(sx, cy, R, rad - half, rad + half).closePath().fill({ color: s.r.color, alpha: ready ? 0.22 : 0.07 });
      if (ready) g.moveTo(sx, cy).arc(sx, cy, R, rad - half, rad + half).closePath().stroke({ width: 1, color: s.r.color, alpha: 0.7 });
      if (Math.abs(pitch) >= 4) {
        const tx = sx + Math.cos(rad) * (R + 6);
        const ty = cy + Math.sin(rad) * (R + 6);
        const len = 3 + Math.min(10, Math.abs(pitch) / 4);
        const dir = pitch > 0 ? -1 : 1;
        g.rect(tx - 1, ty - (dir < 0 ? len : 0), 2, len).fill({ color: 0xffffff, alpha: 0.9 });
        g.poly([tx - 4, ty + dir * len, tx + 4, ty + dir * len, tx, ty + dir * (len + 5)]).fill({ color: 0xffffff, alpha: 0.9 });
      }
    });

    // pickups bob
    for (const c of this.pickupSprites.values()) {
      const icon = c.getChildByLabel('icon');
      if (icon) icon.y = -2 - Math.abs(Math.sin(this.clock * 3 + c.x)) * 4;
    }

    // grenades: a shadow on the ground, the ball above it
    const bg = this.ballG;
    bg.clear();
    for (const b of this.balls.values()) {
      const x = (b.prev[0] + (b.cur[0] - b.prev[0]) * k) * PX;
      const y = (b.prev[1] + (b.cur[1] - b.prev[1]) * k) * PX;
      const z = (b.prev[2] + (b.cur[2] - b.prev[2]) * k) * ZS;
      bg.ellipse(x, y, 3, 1.5).fill({ color: 0x000000, alpha: 0.4 });
      bg.circle(x, y - z - 3, 3).fill(0x2f4a22);
      bg.rect(x - 1, y - z - 7, 2, 2).fill(0x9aa0a6);
      if (Math.sin(this.clock * 20) > 0) bg.rect(x + 1, y - z - 8, 1, 1).fill(0xff3b3b);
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
      l.text.position.set(l.x, l.y - l.t * 24);
      l.text.alpha = Math.max(0, 1 - l.t / 1.6);
      if (l.t > 1.6) {
        l.text.destroy();
        return false;
      }
      return true;
    });
    this.shake = Math.max(0, this.shake - dt);
    this.world.position.set(this.shake > 0 ? Math.round((Math.random() - 0.5) * 8 * this.shake) : 0, this.shake > 0 ? Math.round((Math.random() - 0.5) * 8 * this.shake) : 0);
    this.screenFlashT += dt;
    const sf = this.screenFlash;
    sf.clear();
    if (this.screenFlashT < 0.25) sf.rect(0, 0, W, H).fill({ color: 0xffffff, alpha: 0.35 * (1 - this.screenFlashT / 0.25) });
  }

  destroy() {
    this.destroyed = true;
    this.ready.then(() => this.app.destroy(true, { children: true, texture: true }));
  }
}

export const colorOf = hex;
