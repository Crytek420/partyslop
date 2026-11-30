/**
 * The Bowling stage on the TV (PixiJS, rendered at 480×270 and scaled up pixelated):
 *
 * - aim:   side view of the approach – the player's avatar holds the ball, the arm follows the
 *          phone live (`arm` events)
 * - runup: the avatar runs to the foul line, swings and lets go
 * - roll:  perspective view behind the ball – the camera follows it down the lane into the pins
 *          (replaying the server's recorded simulation frames)
 * - after: the pins as they ended, one of the 10 pixel effects and the avatar's reaction
 */
import { Application, Container, Graphics, Sprite, Texture, TextureSource } from '/vendor/pixi.mjs';
import { audio } from '/js/common/audio.js';
import { AVATAR_H } from '/js/common/pixel.js';
import { BALL_R, GUTTER, HEAD_PIN, LANE_HALF, PINS, PIT, SIM_BALL, SIM_PIN, type RollResult } from '/shared/games/bowling.js';
import { playEffect, pixelText, NEON, W, H, type Step } from './effects.js';

/** ms of the run-up before the ball leaves the hand (the server waits the same, RUNUP_MS) */
export const RUNUP = 1600;
const RELEASE_AT = 1.35;
const HORIZON = 70;
const F = 270;
const CAM_H = 1.15;
const CAM_BACK = 2.7;
const WALL = LANE_HALF + GUTTER;
/** neighbour lanes (dim, for depth) */
const LANE_PITCH = 1.75;
/** side view: floor line, start and foul line of the run */
const FLOOR = 222;
const RUN_FROM = 70;
const RUN_TO = 300;
const FOUL_X = 336;

// ------------------------------------------------------------------ textures

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): Texture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return Texture.from(c);
}

/** A pin, 9×24 pixels (anchor bottom centre). */
function pinTexture(): Texture {
  return canvasTex(9, 24, (c) => {
    const px = (x: number, y: number, w: number, h: number, col: string) => {
      c.fillStyle = col;
      c.fillRect(x, y, w, h);
    };
    const rows: [number, number][] = [[3, 3], [2, 5], [2, 5], [2, 5], [3, 3], [3, 3], [3, 3], [2, 5], [1, 7], [1, 7], [0, 9], [0, 9], [0, 9], [0, 9], [0, 9], [0, 9], [0, 9], [0, 9], [1, 7], [1, 7], [1, 7], [2, 5], [2, 5], [2, 5]];
    rows.forEach(([x, w], y) => px(x, y, w, 1, '#f4f1ff'));
    px(3, 5, 3, 1, '#ff3b4f');
    px(3, 7, 3, 1, '#ff3b4f');
    rows.forEach(([x], y) => px(x, y, 1, 1, '#b9b3d6'));
    px(4, 1, 1, 2, '#ffffff');
  });
}

/** The ball, 16×16, in the player's colour with finger holes and a neon swirl. */
function ballTexture(color: string): Texture {
  return canvasTex(16, 16, (c) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const dx = x - 7.5;
        const dy = y - 7.5;
        const d = Math.hypot(dx, dy);
        if (d > 7.6) continue;
        const swirl = Math.sin(Math.atan2(dy, dx) * 2 + d * 0.9) > 0.55;
        c.fillStyle = d > 6.6 ? '#120726' : swirl ? '#ffffff55' : color;
        c.fillRect(x, y, 1, 1);
        if (dx < -2 && dy < -2 && d < 5 && d > 3) {
          c.fillStyle = '#ffffff88';
          c.fillRect(x, y, 1, 1);
        }
      }
    }
    c.fillStyle = '#120726';
    for (const [x, y] of [[9, 5], [11, 6], [10, 9]]) c.fillRect(x, y, 2, 2);
  });
}

// ------------------------------------------------------------------ stage

export interface Bowler {
  /** the avatar canvas (pose idle), repainted when selfies/gear load */
  canvas: HTMLCanvasElement;
  color: string;
}

type Mode = 'aim' | 'runup' | 'roll' | 'after' | 'idle';

export class BowlingStage {
  app = new Application();
  ready: Promise<void>;
  destroyed = false;
  mode: Mode = 'idle';
  t = 0;

  // layers
  side = new Container();
  lane = new Container();
  fx = new Container();
  laneG = new Graphics();
  objects = new Container();
  sideG = new Graphics();
  armG = new Graphics();
  charSprite = new Sprite();
  heldBall = new Sprite();
  sideBall = new Sprite();
  pinTex!: Texture;
  ballTex!: Texture;
  pins: Sprite[] = [];
  ball = new Sprite();
  reaction: Sprite | null = null;
  effectStep: Step | null = null;
  effectT = 0;

  // state
  bowler: Bowler | null = null;
  charTex: Texture | null = null;
  armTarget = 100;
  arm = 100;
  runT = 0;
  released = false;
  roll: RollResult | null = null;
  rollT = 0;
  standing: boolean[] = Array(10).fill(true);
  camY = -CAM_BACK;
  onRollDone: (() => void) | null = null;
  rumbleAt = 0;
  crashed = false;
  texTick = 0;

  constructor(parent: HTMLElement) {
    TextureSource.defaultOptions.scaleMode = 'nearest';
    this.ready = this.app.init({ width: W, height: H, background: 0x0b0420, antialias: false, resolution: 1, roundPixels: true, preference: 'webgl' }).then(() => {
      if (this.destroyed) return;
      const cv = this.app.canvas;
      cv.classList.add('bw-canvas');
      parent.append(cv);
      this.pinTex = pinTexture();
      this.ballTex = ballTexture('#ff3fa4');
      this.build();
      this.app.ticker.add((tk) => this.tick(tk.deltaMS / 1000));
    });
  }

  build() {
    const { stage } = this.app;
    // ---- lane view
    this.lane.addChild(this.laneG, this.objects);
    this.objects.sortableChildren = true;
    for (let i = 0; i < 10; i++) {
      const s = new Sprite(this.pinTex);
      s.anchor.set(0.5, 1);
      this.pins.push(s);
      this.objects.addChild(s);
    }
    this.ball.texture = this.ballTex;
    this.ball.anchor.set(0.5);
    this.objects.addChild(this.ball);
    // ---- side view
    this.charSprite.anchor.set(0.5, 1);
    this.heldBall.anchor.set(0.5);
    this.sideBall.anchor.set(0.5);
    this.heldBall.texture = this.ballTex;
    this.sideBall.texture = this.ballTex;
    this.side.addChild(this.sideG, this.charSprite, this.armG, this.heldBall, this.sideBall);
    stage.addChild(this.lane, this.side, this.fx);
    this.drawSide();
    this.lane.visible = false;
    this.side.visible = false;
  }

  // ------------------------------------------------------------------ control

  /** A player's turn: side view, avatar with the ball at the start. */
  aim(bowler: Bowler, standing: boolean[]) {
    this.setBowler(bowler);
    this.standing = [...standing];
    this.mode = 'aim';
    this.clearFx();
    this.side.visible = true;
    this.lane.visible = false;
    this.runT = 0;
    this.released = false;
    this.arm = this.armTarget = 100;
    this.sideBall.visible = false;
    this.heldBall.visible = true;
  }

  /** Live arm angle from the phone (0 = down, + = in front). */
  setArm(deg: number) {
    if (this.mode !== 'aim') return;
    this.armTarget = Math.max(-110, Math.min(150, deg));
  }

  /** The finger lifted on the phone: start the run-up right away. */
  release() {
    if (this.mode === 'aim') {
      this.mode = 'runup';
      this.runT = 0;
    }
  }

  /** Plays a roll (run-up unless it already runs, then the ball down the lane). */
  play(r: RollResult, bowler: Bowler, onDone: () => void) {
    this.setBowler(bowler);
    this.roll = r;
    this.onRollDone = onDone;
    this.standing = [...r.before];
    if (this.mode !== 'runup') {
      this.mode = 'runup';
      this.side.visible = true;
      this.lane.visible = false;
      this.runT = 0;
      this.released = false;
      this.arm = 100;
      this.heldBall.visible = true;
      this.sideBall.visible = false;
      this.clearFx();
    }
  }

  setBowler(b: Bowler) {
    if (this.bowler?.canvas === b.canvas) return;
    this.bowler = b;
    this.charTex?.destroy(true);
    this.charTex = Texture.from(b.canvas);
    this.charSprite.texture = this.charTex;
    this.ballTex = ballTexture(b.color);
    this.ball.texture = this.ballTex;
    this.heldBall.texture = this.ballTex;
    this.sideBall.texture = this.ballTex;
  }

  /** The bowler's reaction after the roll (pose canvas, e.g. happy after a strike). */
  showReaction(canvas: HTMLCanvasElement) {
    this.reaction?.destroy();
    const s = new Sprite(Texture.from(canvas));
    s.anchor.set(0.5, 1);
    s.position.set(64, H - 4);
    s.scale.set(0);
    this.fx.addChild(s);
    this.reaction = s;
  }

  clearFx() {
    for (const c of [...this.fx.children]) c.destroy({ children: true });
    this.reaction = null;
    this.effectStep = null;
  }

  destroy() {
    this.destroyed = true;
    this.ready.then(() => this.app.destroy(true, { children: true, texture: true }));
  }

  // ------------------------------------------------------------------ frame

  tick(dt: number) {
    this.t += dt;
    // avatars repaint when selfies/gear arrive: re-upload now and then
    if (++this.texTick % 20 === 0) {
      this.charTex?.source.update();
      this.reaction?.texture.source.update();
    }
    if (this.mode === 'aim' || this.mode === 'runup') this.tickSide(dt);
    if (this.mode === 'roll' || this.mode === 'after') this.tickLane(dt);
    if (this.effectStep) {
      this.effectT += dt;
      if (!this.effectStep(this.effectT)) this.effectStep = null;
    }
    if (this.reaction) {
      const k = Math.min(1, this.reaction.scale.x + dt * 4);
      this.reaction.scale.set(k);
      this.reaction.y = H - 4 - Math.abs(Math.sin(this.t * 5)) * 6;
    }
  }

  // ------------------------------------------------------------------ side view

  drawSide() {
    const g = this.sideG;
    g.clear();
    // back wall with neon tubes and the ceiling
    g.rect(0, 0, W, FLOOR).fill(0x170a33);
    g.rect(0, 0, W, 34).fill(0x0b0420);
    for (let x = 20; x < W; x += 80) g.rect(x, 30, 40, 3).fill(NEON.cyan);
    g.rect(0, 120, W, 2).fill(NEON.pink);
    g.rect(0, 126, W, 1).fill(NEON.purple);
    // a glowing sign
    g.roundRect(300, 142, 160, 36, 4).stroke({ width: 2, color: NEON.pink });
    const sign = pixelText('PARTY LANES', 12, NEON.yellow, NEON.pink);
    sign.position.set(380, 160);
    this.side.addChild(sign);
    // floor: approach (boards) and the start of the lane
    g.rect(0, FLOOR, W, H - FLOOR).fill(0x3a1d5c);
    for (let x = 0; x < W; x += 12) g.rect(x, FLOOR, 1, H - FLOOR).fill(0x2b1447);
    g.rect(FOUL_X, FLOOR, W - FOUL_X, H - FLOOR).fill(0x4b2a73);
    g.rect(FOUL_X, FLOOR, W - FOUL_X, 2).fill(NEON.cyan);
    g.rect(FOUL_X - 2, FLOOR, 3, H - FLOOR).fill(NEON.red);
    g.rect(0, FLOOR, FOUL_X, 2).fill(NEON.purple);
    // approach dots
    for (const x of [120, 180, 240]) g.rect(x, FLOOR + 14, 3, 2).fill(NEON.yellow);
  }

  tickSide(dt: number) {
    let x = RUN_FROM;
    let bob = 0;
    let lean = 0;
    if (this.mode === 'aim') {
      // follow the phone, a bit smoothed
      this.arm += (this.armTarget - this.arm) * Math.min(1, dt * 18);
    } else {
      this.runT += dt;
      const t = this.runT;
      const run = Math.min(1, t / 1.15);
      x = RUN_FROM + (RUN_TO - RUN_FROM) * (1 - Math.pow(1 - run, 1.6));
      bob = t < 1.15 ? -Math.abs(Math.sin(t * 15)) * 5 : 0;
      lean = t > 1.0 ? Math.min(0.18, (t - 1.0) * 0.8) : 0;
      // the arm: back during the steps, forward through the bottom, release
      if (t < 0.9) this.arm = 100 - (170 * t) / 0.9;
      else this.arm = -70 + Math.min(1, (t - 0.9) / (RELEASE_AT - 0.9)) * 95;
      if (t >= RELEASE_AT && !this.released) {
        this.released = true;
        this.heldBall.visible = false;
        this.sideBall.visible = true;
        this.sideBall.position.set(this.heldBall.x, FLOOR - 8);
        audio.knock();
      }
      if (this.released) {
        this.sideBall.x += dt * 420;
        this.sideBall.rotation += dt * 14;
      }
      // the server's roll is there: cut to the lane after the run-up
      if (t * 1000 >= RUNUP && this.roll) this.startRoll();
    }
    this.charSprite.position.set(x, FLOOR + 1 + bob);
    this.charSprite.rotation = lean;
    // the throwing arm: from the shoulder, ball at the end
    const top = FLOOR + bob - AVATAR_H * 2;
    const sx = x + 9;
    const sy = top + 2 * 32;
    const a = (this.arm * Math.PI) / 180;
    const L = 34;
    const hx = sx + Math.sin(a) * L;
    const hy = sy + Math.cos(a) * L;
    const color = this.bowler ? parseInt(this.bowler.color.slice(1), 16) : NEON.pink;
    this.armG.clear();
    this.armG.moveTo(sx, sy).lineTo(hx, hy).stroke({ width: 5, color: NEON.ink });
    this.armG.moveTo(sx, sy).lineTo(hx, hy).stroke({ width: 3, color });
    this.heldBall.position.set(hx, hy);
  }

  // ------------------------------------------------------------------ lane view

  startRoll() {
    this.mode = 'roll';
    this.side.visible = false;
    this.lane.visible = true;
    this.rollT = 0;
    this.crashed = false;
    this.rumbleAt = 0;
    this.camY = -CAM_BACK;
  }

  /** The simulation frame at the current time (interpolated). */
  frameAt(t: number): number[] {
    const sim = this.roll!.sim;
    const fi = t * sim.fps;
    const i = Math.min(sim.frames.length - 1, Math.floor(fi));
    const j = Math.min(sim.frames.length - 1, i + 1);
    const k = fi - i;
    const a = sim.frames[i];
    const b = sim.frames[j];
    return a.map((v, n) => {
      // fall directions don't interpolate across ±π
      if (n >= SIM_BALL && (n - SIM_BALL) % SIM_PIN === 3) return b[n];
      return v + (b[n] - v) * k;
    });
  }

  tickLane(dt: number) {
    const r = this.roll;
    if (!r) {
      this.drawLane([0, -10, ...PINS.flatMap(([x, y], i) => [x, y, this.standing[i] ? 0 : 1, 0])]);
      return;
    }
    if (this.mode === 'roll') this.rollT += dt;
    const sim = r.sim;
    const dur = sim.frames.length / sim.fps;
    const f = this.frameAt(Math.min(this.rollT, dur));
    this.drawLane(f);
    // sounds: rumble while rolling, crash at the pins
    const fi = this.rollT * sim.fps;
    const ballOn = f[1] < PIT && this.mode === 'roll';
    if (ballOn && this.rollT >= this.rumbleAt) {
      this.rumbleAt = this.rollT + 0.09;
      audio.noise({ dur: 0.12, vol: Math.abs(f[0]) > LANE_HALF ? 0.05 : 0.08, lp: 260 });
    }
    if (!this.crashed && sim.hitAt >= 0 && fi >= sim.hitAt) {
      this.crashed = true;
      crash(r.knocked);
    }
    if (this.mode === 'roll' && this.rollT > dur + 0.3) {
      this.mode = 'after';
      this.onRollDone?.();
    }
  }

  /** Projects a world point: x across, y down the lane, z up. */
  proj(x: number, y: number, z = 0): [number, number, number] {
    const d = Math.max(0.35, y - this.camY);
    return [W / 2 + (x * F) / d, HORIZON + ((CAM_H - z) * F) / d, F / d];
  }

  drawLane(f: number[]) {
    const g = this.laneG;
    const bx = f[0];
    const by = f[1];
    // the camera follows the ball, stops in front of the pins
    const target = Math.min(HEAD_PIN - 3.4, Math.max(-CAM_BACK, by - CAM_BACK));
    this.camY += (target - this.camY) * 0.25;
    g.clear();
    // ceiling with neon tubes running towards the pins
    g.rect(0, 0, W, H).fill(0x0b0420);
    for (const x of [-2.6, 2.6]) {
      const p0 = this.proj(x, this.camY + 0.4, 2.6);
      const p1 = this.proj(x, PIT + 1, 2.6);
      g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]).stroke({ width: 2, color: NEON.purple });
    }
    // back wall (masking unit) behind the pins
    const bw0 = this.proj(-6, PIT + 0.6, 1.6);
    const bw1 = this.proj(6, PIT + 0.6, -0.1);
    g.rect(bw0[0], bw0[1], bw1[0] - bw0[0], bw1[1] - bw0[1]).fill(0x1d0d3d);
    g.rect(bw0[0], bw0[1], bw1[0] - bw0[0], 2).fill(NEON.pink);
    for (let k = -2; k <= 2; k++) {
      const m0 = this.proj(k * LANE_PITCH - 0.5, PIT + 0.6, 1.2);
      const m1 = this.proj(k * LANE_PITCH + 0.5, PIT + 0.6, 0.7);
      g.rect(m0[0], m0[1], m1[0] - m0[0], m1[1] - m0[1]).fill(k === 0 ? NEON.purple : 0x2a1550);
    }
    // the lanes (neighbours dim), back to front in 1 m slices
    const near = this.camY + 0.4;
    for (let k = -2; k <= 2; k++) {
      const ox = k * LANE_PITCH;
      const dim = k !== 0;
      for (let y = Math.floor(near); y < PIT + 0.6; y += 1) {
        const y0 = Math.max(near, y);
        const y1 = Math.min(PIT + 0.6, y + 1);
        if (y1 <= y0) continue;
        const deck = y0 >= HEAD_PIN - 0.6;
        const col = y0 < 0 ? (dim ? 0x1a0c30 : 0x2b1447) : deck ? (dim ? 0x2d1750 : 0x5a3590) : (dim ? 0x24113f : (Math.floor(y) % 2 ? 0x41206c : 0x3c1d64));
        quad(g, this, ox - LANE_HALF, ox + LANE_HALF, y0, y1, 0, col);
        // gutters and the divider
        quad(g, this, ox - WALL, ox - LANE_HALF, y0, y1, -0.04, 0x12082a);
        quad(g, this, ox + LANE_HALF, ox + WALL, y0, y1, -0.04, 0x12082a);
      }
      // neon edges of the lane
      for (const ex of [ox - LANE_HALF, ox + LANE_HALF]) {
        const a = this.proj(ex, near, 0);
        const b = this.proj(ex, PIT + 0.6, 0);
        g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ width: 1, color: dim ? 0x4b2a80 : NEON.cyan });
      }
      for (const ex of [ox - WALL, ox + WALL]) {
        const a = this.proj(ex, near, 0.05);
        const b = this.proj(ex, PIT + 0.6, 0.05);
        g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ width: 1, color: dim ? 0x3a1f66 : NEON.pink });
      }
    }
    // foul line, dots and arrows
    if (near < 0.05) {
      const a = this.proj(-LANE_HALF, 0.02);
      const b = this.proj(LANE_HALF, 0.02);
      g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ width: 2, color: NEON.red });
    }
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.13;
      const ya = 4.6 + Math.abs(i) * 0.3;
      if (ya < near + 0.1) continue;
      const tip = this.proj(x, ya + 0.25);
      const l = this.proj(x - 0.04, ya);
      const r = this.proj(x + 0.04, ya);
      g.poly([tip[0], tip[1], l[0], l[1], r[0], r[1]]).fill(NEON.yellow);
      if (2.1 > near + 0.1) {
        const d = this.proj(x, 2.1);
        g.rect(d[0] - 1, d[1], 2, 1).fill(NEON.yellow);
      }
    }
    // pins
    for (let i = 0; i < 10; i++) {
      const o = SIM_BALL + i * SIM_PIN;
      const [px, py, tilt, dir] = [f[o], f[o + 1], f[o + 2], f[o + 3]];
      const s = this.pins[i];
      if (py > PIT + 0.4 || py - this.camY < 0.4) {
        s.visible = false;
        continue;
      }
      s.visible = true;
      const [sx, sy, k] = this.proj(px, py, 0);
      const scale = (0.38 * k) / 24;
      s.position.set(sx, sy);
      s.zIndex = -py;
      // lying pins: turned to the side they fell to, foreshortened when they fell along the lane
      const side = Math.sin(dir);
      s.rotation = tilt * (Math.PI / 2) * (side >= 0 ? 1 : -1) * Math.min(1, Math.abs(side) * 1.5 + 0.35);
      s.scale.set(scale, scale * (1 - tilt * 0.55 * Math.abs(Math.cos(dir))));
      s.tint = tilt > 0.99 ? 0xb8b0d8 : 0xffffff;
    }
    // ball (in the gutter a little lower; lofted balls bounce at the start)
    const b = this.ball;
    if (by > PIT + 0.3 || by - this.camY < 0.4) b.visible = false;
    else {
      b.visible = true;
      const inGutter = Math.abs(bx) > LANE_HALF;
      const z = (inGutter ? -0.05 : 0) + (this.roll?.loft && by < 3 ? Math.abs(Math.sin(by * 1.6)) * 0.25 * (1 - by / 3) : 0);
      const [sx, sy, k] = this.proj(bx, by, z + BALL_R);
      b.position.set(sx, sy);
      b.scale.set((BALL_R * 2 * k) / 16);
      b.rotation = by * 4;
      b.zIndex = -by + 0.01;
    }
  }

  /** The effect and the reaction after the roll. */
  celebrate(effect: RollResult['effect'], label: string, pose: HTMLCanvasElement | null) {
    if (effect) {
      this.effectStep = playEffect(this.fx, effect, label);
      this.effectT = 0;
    }
    if (pose) this.showReaction(pose);
  }
}

/** A flat lane piece from x0..x1 and y0..y1 at height z. */
function quad(g: Graphics, s: BowlingStage, x0: number, x1: number, y0: number, y1: number, z: number, color: number) {
  const a = s.proj(x0, y0, z);
  const b = s.proj(x1, y0, z);
  const c = s.proj(x1, y1, z);
  const d = s.proj(x0, y1, z);
  g.poly([a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]]).fill(color);
}

/** Pins crashing: a burst of wooden knocks, more pins = more noise. */
function crash(n: number) {
  const c = audio.ctx;
  if (!c) return;
  const t0 = c.currentTime;
  audio.noise({ t: t0, dur: 0.25 + n * 0.04, vol: 0.12 + n * 0.02, hp: 1200 });
  for (let i = 0; i < Math.max(2, n); i++) {
    const t = t0 + i * 0.035 + Math.random() * 0.05;
    audio.tone({ freq: 380 + Math.random() * 500, slide: 140, t, dur: 0.08, vol: 0.12, wave: 'triangle' });
  }
}
