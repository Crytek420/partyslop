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
import { buildMap, heightAt, MAP_W, MAP_H, POND, FOV_H, RANGE, TICK_MS, type Circle, type Rect, type SnapMap, type TickRow, type PhotoInfo } from '/shared/games/snapshot.js';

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
function groundTexture(map: SnapMap): Texture {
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
  return Texture.from(c);
}

// ------------------------------------------------------------------ things that stand

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): Texture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return Texture.from(c);
}

/** A Black Forest fir (3 looks): stacked tiers of needles, a bit of light on the left. */
function firTexture(v: number): Texture {
  const w = 22, h = 40;
  const dark = [0x0c2717, 0x10301c, 0x0e2a20][v];
  const mid = [0x15402a, 0x1a4a28, 0x174535][v];
  const lite = [0x2a6a3c, 0x2f7536, 0x2a6a50][v];
  return canvasTex(w, h, (c) => {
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
  tag: Container;
  cone: Graphics;
  walk: number;
  /** shake after being photographed */
  hit: number;
}

interface FlashFx {
  t: number;
  x: number;
  y: number;
  yaw: number;
  color: number;
  caught: string[];
  pts: number;
  label: Text | null;
}

export class SnapStage {
  app = new Application();
  ready: Promise<void>;
  destroyed = false;
  map: SnapMap;
  world = new Container();
  objects = new Container();
  cones = new Container();
  tags = new Container();
  fxG = new Graphics();
  screenFlash = new Graphics();
  shown: Shown[] = [];
  prev: TickRow[] = [];
  cur: TickRow[] = [];
  curAt = 0;
  flashes: FlashFx[] = [];
  screenFlashT = 1;
  texTick = 0;

  constructor(parent: HTMLElement, seed: number, runners: Runner[], tick: TickRow[]) {
    this.map = buildMap(seed);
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

  build(runners: Runner[]) {
    const ground = new Sprite(groundTexture(this.map));
    ground.scale.set(PX / Q);
    this.objects.sortableChildren = true;
    this.world.addChild(ground, this.cones, this.objects, this.fxG, this.tags);
    this.app.stage.addChild(this.world, this.screenFlash);

    const firs = [0, 1, 2].map(firTexture);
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
      const body = new Container();
      body.addChild(shadow, sprite);
      this.objects.addChild(body);
      const cone = new Graphics();
      this.cones.addChild(cone);
      const tag = new Container();
      const label = new Text({ text: r.name, style: { fontFamily: 'VT323, monospace', fontSize: 14, fill: 0xffffff }, resolution: 2 });
      label.anchor.set(0.5, 1);
      const bg = new Graphics().roundRect(-label.width / 2 - 4, -label.height - 1, label.width + 8, label.height + 1, 3).fill({ color: r.color, alpha: 0.85 });
      // a pointer below the tag, so a player hidden in the forest can still be found
      bg.poly([-3, 0, 3, 0, 0, 4]).fill({ color: r.color, alpha: 0.85 });
      tag.addChild(bg, label);
      this.tags.addChild(tag);
      this.shown.push({ r, body, sprite, texFront, texBack, shadow, tag, cone, walk: 0, hit: 0 });
    }
  }

  /** New positions from the server. */
  push(rows: TickRow[]) {
    this.prev = this.cur;
    this.cur = rows;
    this.curAt = performance.now();
  }

  /** The flash of a photo: a white cone over the whole range, the room flashes, the caught jump. */
  flash(p: PhotoInfo, color: number) {
    this.flashes.push({ t: 0, x: p.x, y: p.y, yaw: p.yaw, color, caught: p.caught.map((c) => c.pid), pts: p.pts, label: null });
    this.screenFlashT = 0;
    for (const c of p.caught) {
      const s = this.shown.find((x) => x.r.pid === c.pid);
      if (s) s.hit = 1;
    }
  }

  frame(dt: number) {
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
      const x = a[0] + (b[0] - a[0]) * k;
      const y = a[1] + (b[1] - a[1]) * k;
      let dyaw = b[2] - a[2];
      if (dyaw > 180) dyaw -= 360;
      if (dyaw < -180) dyaw += 360;
      const yaw = a[2] + dyaw * k;
      const pitch = b[3];
      const moving = b[4] === 1;
      const ready = b[5] === 1;
      const sx = x * PX, sy = y * PX;
      s.walk = moving ? s.walk + dt * 12 : 0;
      s.hit = Math.max(0, s.hit - dt * 1.5);
      const bob = moving ? Math.abs(Math.sin(s.walk)) * 2 : 0;
      const shake = s.hit > 0 ? Math.sin(s.hit * 40) * 2 * s.hit : 0;
      s.body.position.set(Math.round(sx + shake), Math.round(sy));
      s.body.zIndex = sy;
      s.sprite.y = -bob;
      // seen from behind while walking up the screen; mirrored when looking left
      const rad = (yaw * Math.PI) / 180;
      const back = Math.sin(rad) < -0.35;
      s.sprite.texture = back ? s.texBack : s.texFront;
      const sc = AVATAR_PX / s.r.front.height;
      s.sprite.scale.set(Math.cos(rad) < -0.2 && !back ? -sc : sc, sc);
      // the name tag stays inside the map (players at the edge)
      const tagHalf = s.tag.width / 2 + 2;
      s.tag.position.set(Math.round(Math.max(tagHalf, Math.min(W - tagHalf, sx))), Math.round(Math.max(s.tag.height + 2, sy - AVATAR_PX - 4 - bob)));

      // the camera cone: brighter while the flash is charged; the pitch as an arrow at the tip
      const g = s.cone;
      g.clear();
      const half = ((FOV_H / 2) * Math.PI) / 180;
      const R = CONE * PX;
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

    // flashes
    const fx = this.fxG;
    fx.clear();
    this.flashes = this.flashes.filter((f) => {
      f.t += dt;
      const a = Math.max(0, 1 - f.t / 0.45);
      const rad = (f.yaw * Math.PI) / 180;
      const half = ((FOV_H / 2) * Math.PI) / 180;
      const sx = f.x * PX, sy = f.y * PX - 10;
      if (a > 0) {
        fx.moveTo(sx, sy).arc(sx, sy, RANGE * PX, rad - half, rad + half).closePath().fill({ color: 0xffffff, alpha: 0.55 * a });
        fx.circle(sx, sy, 6 + f.t * 60).fill({ color: 0xffffff, alpha: a });
      }
      // rings around everybody on the photo
      for (const pid of f.caught) {
        const s = this.shown.find((x) => x.r.pid === pid);
        if (!s) continue;
        const r = 8 + f.t * 30;
        fx.circle(s.body.x, s.body.y - 14, r).stroke({ width: 2, color: 0xffe14d, alpha: Math.max(0, 1 - f.t / 0.9) });
      }
      // the points float up above the photographer
      if (!f.label) {
        f.label = new Text({ text: f.pts ? `+${f.pts}` : '✗', style: { fontFamily: 'PressStart, monospace', fontSize: 12, fill: f.pts ? 0xffe14d : 0xff5a7a, stroke: { color: 0x000000, width: 3 } }, resolution: 2 });
        f.label.anchor.set(0.5, 1);
        this.tags.addChild(f.label);
      }
      f.label.position.set(sx, sy - 30 - f.t * 24);
      f.label.alpha = Math.max(0, 1 - f.t / 1.6);
      if (f.t > 1.6) {
        f.label.destroy();
        return false;
      }
      return true;
    });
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
