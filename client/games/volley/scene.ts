/**
 * The beach of Krabbenvolley on the TV (PixiJS). The court is rendered at exactly 480×270 and the
 * canvas is scaled up without smoothing, so everything – even the turning ball – stays pixel art.
 *
 * The TV gets every server tick (30 a second); crabs and ball are drawn one tick behind,
 * interpolated. Around them the beach lives on its own: waves roll in, foam runs up the sand and
 * back, clouds and a boat drift, gulls fly over (and cry – `onGull`).
 */
import { Application, Container, Graphics, Sprite, Texture, TextureSource } from '/vendor/pixi.mjs';
import {
  BALL_R,
  B_DEAD,
  B_HELD,
  C_CPU,
  C_GROUND,
  C_HIT,
  C_SERVE,
  GROUND,
  H,
  TICK_MS,
  W,
  type VolleyTick,
} from '/shared/games/volley.js';
import {
  ballCanvas,
  beachCanvas,
  boatCanvas,
  cloudCanvas,
  crabCanvas,
  gullCanvas,
  netCanvas,
  rng,
  BALL_SIZE,
  CRAB_FRAMES,
  CRAB_FX,
  CRAB_FY,
  EYES,
  HORIZON,
  NET_CANVAS_X,
  NET_CANVAS_Y,
  SHORE,
  type CrabFrame,
} from './sprites.js';

export const VIEW_W = W;
export const VIEW_H = H;

export interface Look {
  pid: string;
  color: string;
}

interface CrabSprite {
  look: Look;
  tex: Map<CrabFrame, Texture>;
  sprite: Sprite;
  prev: [number, number];
  cur: [number, number];
  vx: number;
  vy: number;
  flags: number;
  /** the walk cycle */
  step: number;
  /** cheering after a point until then (ms) */
  cheerUntil: number;
  /** squash when landing */
  squash: number;
  wasGround: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: number;
  size: number;
  g: number;
}

interface Gull {
  sprite: Sprite;
  x: number;
  y: number;
  vx: number;
  phase: number;
  cried: boolean;
}

/** the label positions the TV puts over the crabs (relative 0…1) */
export type LabelFn = (pid: string, rx: number, ry: number, visible: boolean) => void;

export class VolleyStage {
  app = new Application();
  ready: Promise<void>;
  destroyed = false;
  built = false;
  world = new Container();
  sea = new Graphics();
  back = new Container();
  shadows = new Graphics();
  crabL = new Container();
  pupils = new Graphics();
  ballL = new Container();
  fx = new Graphics();
  ui = new Graphics();
  net!: Sprite;
  netTex: Texture[] = [];
  ballSprite!: Sprite;
  crabs: CrabSprite[] = [];
  looksPending: Look[] = [];
  pending: VolleyTick[] = [];
  ball = {
    prev: [W / 4, GROUND - 100] as [number, number],
    cur: [W / 4, GROUND - 100] as [number, number],
    vx: 0,
    flags: B_HELD,
    rot: 0,
  };
  trail: [number, number][] = [];
  particles: Particle[] = [];
  marks: { x: number; life: number }[] = [];
  clouds: { sprite: Sprite; speed: number }[] = [];
  boat!: Sprite;
  gulls: Gull[] = [];
  gullTex: Texture[] = [];
  nextGull = 4000;
  netWobUntil = 0;
  tickAt = 0;
  clock = 0;
  shake = 0;
  owned: Texture[] = [];
  onLabel: LabelFn | null = null;
  onGull: (() => void) | null = null;
  rnd = rng(99);

  constructor(parent: HTMLElement, looks: Look[]) {
    TextureSource.defaultOptions.scaleMode = 'nearest';
    this.ready = this.app
      .init({
        width: W,
        height: H,
        background: 0x4a8cff,
        antialias: false,
        resolution: 1,
        roundPixels: true,
        preference: 'webgl',
      })
      .then(() => {
        if (this.destroyed) return;
        const cv = this.app.canvas;
        cv.classList.add('vb-canvas');
        parent.append(cv);
        this.build();
        for (const l of [...looks, ...this.looksPending.splice(0)]) this.addCrab(l);
        for (const t of this.pending.splice(0)) this.push(t);
        this.app.ticker.add((tk) => this.frame(Math.min(0.1, tk.deltaMS / 1000)));
      });
  }

  build() {
    const own = (t: Texture) => (this.owned.push(t), t);
    const bg = new Sprite(own(Texture.from(beachCanvas())));
    // clouds and the boat drift over the sky / the horizon
    const sky = new Container();
    for (let k = 0; k < 4; k++) {
      const s = new Sprite(own(Texture.from(cloudCanvas(11 + k * 7))));
      s.position.set(k * 130 + this.rnd() * 60, 8 + this.rnd() * 52);
      s.alpha = 0.92;
      sky.addChild(s);
      this.clouds.push({ sprite: s, speed: 3 + this.rnd() * 4 });
    }
    this.boat = new Sprite(own(Texture.from(boatCanvas())));
    this.boat.anchor.set(0.5, 1);
    this.boat.position.set(120, HORIZON + 4);
    this.gullTex = [0, 1, 2].map((f) => own(Texture.from(gullCanvas(f as 0 | 1 | 2))));
    this.netTex = [0, 1, -1].map((wob) => own(Texture.from(netCanvas(wob))));
    this.net = new Sprite(this.netTex[0]);
    this.net.position.set(NET_CANVAS_X, NET_CANVAS_Y);
    this.ballSprite = new Sprite(own(Texture.from(ballCanvas())));
    this.ballSprite.anchor.set(0.5);
    this.ballL.addChild(this.ballSprite);
    this.world.addChild(
      bg,
      sky,
      this.boat,
      this.back,
      this.sea,
      this.shadows,
      this.net,
      this.crabL,
      this.pupils,
      this.ballL,
      this.fx,
      this.ui,
    );
    this.app.stage.addChild(this.world);
    this.built = true;
  }

  addCrab(look: Look) {
    if (!this.built) {
      this.looksPending.push(look);
      return;
    }
    if (this.crabs.some((c) => c.look.pid === look.pid)) return;
    const tex = new Map(CRAB_FRAMES.map((f) => [f, Texture.from(crabCanvas(look.color, f))]));
    this.owned.push(...tex.values());
    const sprite = new Sprite(tex.get('walk0')!);
    sprite.anchor.set(CRAB_FX / sprite.texture.width, CRAB_FY / sprite.texture.height);
    this.crabL.addChild(sprite);
    this.crabs.push({
      look,
      tex,
      sprite,
      prev: [-100, GROUND],
      cur: [-100, GROUND],
      vx: 0,
      vy: 0,
      flags: C_GROUND,
      step: 0,
      cheerUntil: 0,
      squash: 0,
      wasGround: true,
    });
  }

  /** A tick from the server. */
  push(t: VolleyTick) {
    if (!this.built) {
      this.pending.push(t);
      if (this.pending.length > 4) this.pending.shift();
      return;
    }
    t.c.forEach((row, j) => {
      const c = this.crabs[j];
      if (!c) return;
      const pos: [number, number] = [row[0] / 10, row[1] / 10];
      // a jump of more than a few pixels is a reset (a new serve): no sliding there
      const far = Math.hypot(pos[0] - c.cur[0], pos[1] - c.cur[1]) > 40;
      if (far && c.cur[0] > -50) this.puff(pos[0], GROUND, 6);
      c.prev = far ? pos : c.cur;
      c.cur = pos;
      c.vx = row[2] / 10;
      c.vy = row[3] / 10;
      const ground = !!(row[4] & C_GROUND);
      if (ground && !c.wasGround) {
        c.squash = 1;
        this.puff(pos[0], GROUND, 4);
      }
      c.wasGround = ground;
      c.flags = row[4];
    });
    const pos: [number, number] = [t.b[0] / 10, t.b[1] / 10];
    const far = Math.hypot(pos[0] - this.ball.cur[0], pos[1] - this.ball.cur[1]) > 60;
    this.ball.prev = far ? pos : this.ball.cur;
    this.ball.cur = pos;
    this.ball.vx = t.b[2] / 10;
    this.ball.flags = t.b[4];
    if (far) this.trail = [];
    this.tickAt = performance.now();
  }

  // ------------------------------------------------------------------ effects (from events)

  /** sand flies up */
  puff(x: number, y: number, n: number, power = 1) {
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + (this.rnd() - 0.5) * 2.2;
      const sp = (30 + this.rnd() * 60) * power;
      this.particles.push({
        x: x + (this.rnd() - 0.5) * 10,
        y: y - 1,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.5 + this.rnd() * 0.4,
        max: 0.9,
        color: this.rnd() < 0.5 ? 0xf1cb88 : this.rnd() < 0.5 ? 0xddb06c : 0xfbe3ac,
        size: this.rnd() < 0.3 ? 2 : 1,
        g: 260,
      });
    }
  }

  /** the ball hit a shell */
  touch(i: number, x: number, y: number, power: number, spike: boolean) {
    const n = spike ? 18 : power > 420 ? 10 : 6;
    for (let k = 0; k < n; k++) {
      const a = this.rnd() * Math.PI * 2;
      const sp = 50 + this.rnd() * (spike ? 160 : 90);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.25 + this.rnd() * 0.25,
        max: 0.5,
        color: spike ? (k % 2 ? 0xffd23f : 0xff4057) : k % 2 ? 0xffffff : 0xffe680,
        size: spike && k % 3 === 0 ? 2 : 1,
        g: 0,
      });
    }
    if (spike) this.shake = Math.max(this.shake, 3);
    const c = this.crabs[i];
    if (c) c.squash = Math.max(c.squash, 0.6);
  }

  jump(i: number) {
    const c = this.crabs[i];
    if (c) this.puff(c.cur[0], GROUND, 5, 0.8);
  }

  netHit() {
    this.netWobUntil = this.clock + 0.35;
  }

  /** the ball landed in the sand */
  sand(x: number) {
    this.puff(x, GROUND, 22, 1.6);
    this.marks.push({ x, life: 5 });
    this.shake = Math.max(this.shake, 1.5);
  }

  /** the crabs of a side throw their claws up */
  cheer(side: number, sideOf: number[]) {
    const until = this.clock + 1.6;
    this.crabs.forEach((c, i) => {
      if (sideOf[i] === side) c.cheerUntil = until;
    });
  }

  /** confetti over a side (the set is won) */
  confetti(side: number) {
    const cols = [0xff4057, 0xffd23f, 0x3ee0d0, 0x6fdc4a, 0xb36bff, 0xf4f0ff];
    for (let k = 0; k < 90; k++) {
      this.particles.push({
        x: (side === 0 ? 0 : W / 2) + this.rnd() * (W / 2),
        y: -10 - this.rnd() * 60,
        vx: (this.rnd() - 0.5) * 30,
        vy: 30 + this.rnd() * 40,
        life: 3 + this.rnd() * 2,
        max: 5,
        color: cols[k % cols.length],
        size: this.rnd() < 0.4 ? 2 : 1,
        g: 6,
      });
    }
  }

  /** Where a court point is on the canvas (relative 0…1). */
  rel(x: number, y: number): [number, number] {
    return [x / W, y / H];
  }

  crabAt(pid: string): [number, number] | null {
    const c = this.crabs.find((k) => k.look.pid === pid);
    return c && c.cur[0] > -50 ? c.cur : null;
  }

  // ------------------------------------------------------------------ every frame

  frame(dt: number) {
    if (this.destroyed) return;
    this.clock += dt;
    const a = Math.max(0, Math.min(1, (performance.now() - this.tickAt) / TICK_MS));
    const lerp = (p: [number, number], q: [number, number]): [number, number] => [
      p[0] + (q[0] - p[0]) * a,
      p[1] + (q[1] - p[1]) * a,
    ];
    this.drawSea();
    this.drift(dt);

    // the ball
    const [bx, by] = lerp(this.ball.prev, this.ball.cur);
    this.ball.rot += (this.ball.vx / BALL_R) * dt * (this.ball.flags & B_HELD ? 0 : 1);
    const hold = this.ball.flags & B_HELD ? Math.sin(this.clock * 6) * 1.5 : 0;
    this.ballSprite.position.set(Math.round(bx), Math.round(by + hold));
    this.ballSprite.rotation = Math.round(this.ball.rot / (Math.PI / 8)) * (Math.PI / 8);
    this.ballSprite.visible = by > -BALL_SIZE;

    // crabs
    this.shadows.clear();
    this.pupils.clear();
    this.crabs.forEach((c) => {
      const [x, y] = lerp(c.prev, c.cur);
      const ground = !!(c.flags & C_GROUND);
      const moving = Math.abs(c.vx) > 15;
      if (ground && moving) c.step += dt * 10;
      let frame: CrabFrame =
        this.clock < c.cheerUntil || c.flags & C_HIT
          ? 'cheer'
          : !ground
            ? 'jump'
            : Math.floor(c.step) % 2
              ? 'walk1'
              : 'walk0';
      if (c.flags & C_SERVE && ground) frame = Math.floor(this.clock * 3) % 2 ? 'cheer' : 'walk0';
      c.sprite.texture = c.tex.get(frame)!;
      c.squash = Math.max(0, c.squash - dt * 5);
      const bob = ground && !moving ? Math.round(Math.sin(this.clock * 4 + c.cur[0]) * 0.5) : 0;
      const sq = c.squash * 0.18;
      c.sprite.scale.set(1 + sq, 1 - sq);
      c.sprite.position.set(Math.round(x), Math.round(y + bob));
      c.sprite.alpha = c.flags & C_CPU ? 0.85 : 1;
      // shadow on the sand, smaller the higher it is
      const hgt = GROUND - y;
      const sw = Math.max(8, 30 - hgt * 0.12);
      this.shadows
        .ellipse(Math.round(x), GROUND + 1, sw / 2, 2.5)
        .fill({ color: 0x8a5a2a, alpha: 0.35 });
      // the pupils look at the ball
      for (const [ex, ey] of EYES) {
        const px = x + ex;
        const py = y + bob + ey;
        const d = Math.hypot(bx - px, by - py) || 1;
        const ox = Math.round(((bx - px) / d) * 1.4);
        const oy = Math.round(((by - py) / d) * 1.4);
        this.pupils.rect(Math.round(px) + ox - 1, Math.round(py) + oy - 1, 2, 2).fill(0x140c1c);
      }
      this.onLabel?.(c.look.pid, x / W, (y - 46) / H, c.cur[0] > -50);
    });

    // the ball's shadow and trail
    if (by < GROUND) {
      const hgt = GROUND - by;
      const sw = Math.max(3, 12 - hgt * 0.05);
      this.shadows
        .ellipse(Math.round(bx), GROUND + 1, sw / 2, 1.5)
        .fill({ color: 0x8a5a2a, alpha: Math.max(0.12, 0.4 - hgt * 0.002) });
    }
    for (const m of this.marks) {
      m.life -= dt;
      this.shadows
        .ellipse(m.x, GROUND + 1, 7, 2)
        .fill({ color: 0x9a6a3a, alpha: Math.min(0.4, m.life * 0.1) });
    }
    this.marks = this.marks.filter((m) => m.life > 0);
    const fast =
      Math.hypot(this.ball.cur[0] - this.ball.prev[0], this.ball.cur[1] - this.ball.prev[1]) > 13;
    this.trail.push([bx, by]);
    if (this.trail.length > 6) this.trail.shift();

    // the net wobbles a moment after a hit
    const wob = this.clock < this.netWobUntil ? 1 + (Math.floor(this.clock * 30) % 2) : 0;
    this.net.texture = this.netTex[wob];

    this.drawFx(dt, fast, bx, by);
    this.gullsStep(dt);

    // the screen shakes on a spike
    this.shake = Math.max(0, this.shake - dt * 10);
    const s = Math.round(this.shake);
    this.world.position.set(
      s ? (this.rnd() < 0.5 ? -s : s) : 0,
      s ? (this.rnd() < 0.5 ? -1 : 1) : 0,
    );
  }

  /** Waves on the sea, the foam running up the sand. */
  drawSea() {
    const g = this.sea;
    g.clear();
    const t = this.clock;
    // glittering wave lines, slower and smaller far out
    for (let row = 0; row < 14; row++) {
      const f = row / 13;
      const y = Math.round(HORIZON + 3 + f * f * (SHORE - HORIZON - 8));
      const speed = 4 + f * 10;
      const len = 3 + Math.floor(f * 8);
      const gap = 26 + Math.floor((1 - f) * 20);
      const off = (t * speed + row * 37) % gap;
      for (let x = -gap + off; x < W; x += gap) {
        const xx = Math.round(x + Math.sin(t * 0.8 + row) * 3);
        g.rect(xx, y, len, 1).fill({
          color: f > 0.6 ? 0xbdeef0 : 0x9fd0ff,
          alpha: 0.55 + f * 0.35,
        });
      }
    }
    // a breaking wave and the foam on the wet sand: in and out every few seconds
    const swell = Math.sin(t * 0.9);
    const reach = SHORE + 1 + Math.round((swell + 1) * 3);
    for (let x = 0; x < W; x += 2) {
      const n = Math.sin(x * 0.11 + t * 1.3) * 1.5 + Math.sin(x * 0.037 - t * 0.7) * 1.5;
      const yy = Math.round(reach + n);
      g.rect(x, SHORE - 3, 2, yy - SHORE + 3).fill({ color: 0x4ccfd8, alpha: 0.55 });
      g.rect(x, yy, 2, 1).fill({ color: 0xf4f0ff, alpha: 0.95 });
      if ((x + Math.floor(t * 8)) % 6 === 0)
        g.rect(x, yy - 2, 1, 1).fill({ color: 0xf4f0ff, alpha: 0.8 });
    }
    // the crest of the next wave rolling in
    const crest = SHORE - 8 + Math.round(swell * 2);
    for (let x = 0; x < W; x += 3) {
      const yy = crest + Math.round(Math.sin(x * 0.07 + t * 1.6) * 1.2);
      g.rect(x, yy, 2, 1).fill({ color: 0xe6faff, alpha: 0.7 });
    }
  }

  drift(dt: number) {
    for (const c of this.clouds) {
      c.sprite.x += c.speed * dt;
      if (c.sprite.x > W + 10) c.sprite.x = -c.sprite.width - 10;
    }
    this.boat.x += dt * 2.2;
    this.boat.y = HORIZON + 4 + Math.round(Math.sin(this.clock * 1.3) * 0.6);
    if (this.boat.x > W + 20) this.boat.x = -20;
  }

  gullsStep(dt: number) {
    this.nextGull -= dt * 1000;
    if (this.nextGull <= 0) {
      this.nextGull = 7000 + this.rnd() * 12000;
      const left = this.rnd() < 0.5;
      const sprite = new Sprite(this.gullTex[0]);
      sprite.anchor.set(0.5);
      if (!left) sprite.scale.x = -1;
      const n = this.rnd() < 0.35 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const s = k ? new Sprite(this.gullTex[0]) : sprite;
        s.anchor.set(0.5);
        s.scale.x = left ? 1 : -1;
        this.back.addChild(s);
        this.gulls.push({
          sprite: s,
          x: left ? -20 - k * 22 : W + 20 + k * 22,
          y: 24 + this.rnd() * 60 + k * 8,
          vx: (left ? 1 : -1) * (34 + this.rnd() * 16),
          phase: this.rnd() * 6,
          cried: false,
        });
      }
    }
    for (const g of this.gulls) {
      g.x += g.vx * dt;
      g.phase += dt * 7;
      const glide = Math.sin(g.phase * 0.15) > 0.5;
      const f = glide ? 1 : [0, 1, 2, 1][Math.floor(g.phase) % 4];
      g.sprite.texture = this.gullTex[f];
      g.sprite.position.set(Math.round(g.x), Math.round(g.y + Math.sin(g.phase * 0.3) * 3));
      if (!g.cried && g.x > W * 0.25 && g.x < W * 0.75) {
        g.cried = true;
        this.onGull?.();
      }
    }
    for (const g of this.gulls)
      if (g.x < -40 || g.x > W + 40) {
        g.sprite.destroy();
        g.x = NaN;
      }
    this.gulls = this.gulls.filter((g) => !Number.isNaN(g.x));
  }

  drawFx(dt: number, fast: boolean, bx: number, by: number) {
    const g = this.fx;
    g.clear();
    // a ghost trail behind a fast ball
    if (fast && !(this.ball.flags & B_DEAD))
      this.trail.slice(0, -1).forEach(([x, y], k) => {
        g.circle(Math.round(x), Math.round(y), BALL_R - 3 + k * 0.4).fill({
          color: 0xfff6c4,
          alpha: 0.08 + k * 0.05,
        });
      });
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.g > 100 && p.y > GROUND + 3) {
        p.y = GROUND + 3;
        p.vx *= 0.5;
        p.vy = 0;
      }
      g.rect(Math.round(p.x), Math.round(p.y), p.size, p.size).fill({
        color: p.color,
        alpha: Math.min(1, p.life / Math.min(0.3, p.max)),
      });
    }
    this.particles = this.particles.filter((p) => p.life > 0 && p.y < H + 10);
    // the ball above the screen: a little arrow with its height
    const u = this.ui;
    u.clear();
    if (by < -BALL_R) {
      const x = Math.round(Math.max(6, Math.min(W - 6, bx)));
      u.poly([x, 2, x - 4, 8, x + 4, 8])
        .fill(0xffd23f)
        .stroke({ color: 0x140c1c, width: 1 });
      u.circle(x, 12, 2).fill(0xf4f0ff);
    }
    // a soft marker under the ball while it waits for the serve
    if (this.ball.flags & B_HELD) {
      const r = 10 + Math.sin(this.clock * 6) * 2;
      u.circle(Math.round(bx), Math.round(by), r).stroke({ color: 0xffffff, width: 1, alpha: 0.6 });
    }
  }

  destroy() {
    this.destroyed = true;
    this.ready.then(() => {
      this.app.destroy(true, { children: true });
      for (const t of this.owned) t.destroy(true);
    });
  }
}
