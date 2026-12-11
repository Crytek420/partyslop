/**
 * The Bowling stage on the TV (PixiJS, rendered at 480×270 and scaled up pixelated). One lane,
 * one camera:
 *
 * - aim:   the camera stands behind the bowler (avatar seen from behind) and looks down the lane.
 *          While the phone is held, a red line shows the current throwing direction (live from
 *          the swing); ◀ ▶ on the phone moves the bowler, the camera stays right behind.
 * - runup: the bowler steps to the foul line and lets go
 * - roll:  the camera follows the ball into the pins (replaying the server's simulation frames);
 *          the ball is shaded as a sphere: it rolls forward, spin turns it sideways
 * - after: the pins as they ended, one of the 10 pixel effects, the bowler turns around and reacts
 */
import { Application, Container, Graphics, Sprite, Texture, TextureSource } from '/vendor/pixi.mjs';
import { audio } from '/js/common/audio.js';
import {
  BALL_R,
  GUTTER,
  HEAD_PIN,
  LANE_HALF,
  PINS,
  PIT,
  SIM_BALL,
  SIM_PIN,
  aimAtPins,
  spinOf,
  type RollResult,
} from '/shared/games/bowling.js';
import { playEffect, NEON, W, H, type Step } from './effects.js';

/** the ball leaves the hand this long after the run-up starts (s) */
const RELEASE_AT = 0.85;
const HORIZON = 70;
const F = 270;
const WALL = LANE_HALF + GUTTER;
/** neighbour lanes (dim, for depth) */
const LANE_PITCH = 1.75;
/** the camera: behind the bowler while aiming, behind the ball while it rolls */
const AIM_CAM = { y: -4.6, h: 1.8 };
const ROLL_CAM = { back: 2.7, h: 1.15 };
/** where the bowler stands while aiming, and how tall the avatar is in the scene (m) */
const STAND_Y = -1.3;
const FOUL_Y = -0.3;
const BOWLER_H = 1.15;
/** the ball is held at the right side of the body (m) */
const HAND_X = 0.32;
const SHOULDER_Z = 0.8;
const ARM_L = 0.45;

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
    const rows: [number, number][] = [
      [3, 3],
      [2, 5],
      [2, 5],
      [2, 5],
      [3, 3],
      [3, 3],
      [3, 3],
      [2, 5],
      [1, 7],
      [1, 7],
      [0, 9],
      [0, 9],
      [0, 9],
      [0, 9],
      [0, 9],
      [0, 9],
      [0, 9],
      [0, 9],
      [1, 7],
      [1, 7],
      [1, 7],
      [2, 5],
      [2, 5],
      [2, 5],
    ];
    rows.forEach(([x, w], y) => px(x, y, w, 1, '#f4f1ff'));
    px(3, 5, 3, 1, '#ff3b4f');
    px(3, 7, 3, 1, '#ff3b4f');
    rows.forEach(([x], y) => px(x, y, 1, 1, '#b9b3d6'));
    px(4, 1, 1, 2, '#ffffff');
  });
}

const hexRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * The ball as a little shaded sphere, redrawn every frame for its orientation: `roll` turns it
 * about the axis across the lane (it rolls away from the camera), `spin` about the direction of
 * travel (a hook ball turns sideways). Finger holes and a neon band show the motion.
 */
export class BallSkin {
  static SIZE = 20;
  canvas = document.createElement('canvas');
  ctx: CanvasRenderingContext2D;
  img: ImageData;
  texture: Texture;
  rgb: [number, number, number] = [255, 63, 164];

  constructor() {
    const S = BallSkin.SIZE;
    this.canvas.width = S;
    this.canvas.height = S;
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(S, S);
    this.texture = Texture.from(this.canvas);
  }

  setColor(hex: string) {
    this.rgb = hexRgb(hex);
  }

  /** Paints the ball for the given angles (radians). */
  draw(roll: number, spin: number) {
    const S = BallSkin.SIZE;
    const d = this.img.data;
    // rolling away from the camera: the side we see turns upwards
    const cr = Math.cos(roll),
      sr = -Math.sin(roll),
      cs = Math.cos(spin),
      ss = Math.sin(spin);
    // three finger holes and a band, fixed on the ball
    const holes: [number, number, number][] = [
      [0.18, -0.25, 0.95],
      [-0.18, -0.25, 0.95],
      [0, 0.22, 0.97],
    ].map(([x, y, z]) => {
      const l = Math.hypot(x, y, z);
      return [x / l, y / l, z / l];
    });
    const [r0, g0, b0] = this.rgb;
    for (let py = 0; py < S; py++) {
      for (let px = 0; px < S; px++) {
        const u = (px + 0.5 - S / 2) / (S / 2);
        const v = (py + 0.5 - S / 2) / (S / 2);
        const q = u * u + v * v;
        const i = (py * S + px) * 4;
        if (q > 1) {
          d[i + 3] = 0;
          continue;
        }
        // the visible side faces the camera (world: x right, y down the lane, z up)
        const nx = u;
        const nz = -v;
        const ny = -Math.sqrt(1 - q);
        // into ball coordinates: undo the spin (about y), then the roll (about x)
        const x1 = cs * nx + ss * nz;
        const z1 = -ss * nx + cs * nz;
        const y2 = cr * ny + sr * z1;
        const z2 = -sr * ny + cr * z1;
        const bx = x1,
          by = y2,
          bz = z2;
        // light from the top left, a bit towards the camera
        const lit = 0.45 + 0.55 * Math.max(0, -0.45 * nx - 0.55 * ny + 0.7 * nz);
        let r = r0 * lit,
          g = g0 * lit,
          b = b0 * lit;
        // the neon band (a great circle)
        if (Math.abs(0.8 * bx + 0.6 * bz) < 0.16) {
          r = 255 * lit;
          g = 255 * lit;
          b = 255 * lit;
        }
        for (const [hx, hy, hz] of holes) {
          if (bx * hx + by * hy + bz * hz > 0.985) {
            r = 18;
            g = 7;
            b = 38;
          }
        }
        // highlight and outline
        if ((u + 0.35) ** 2 + (v + 0.4) ** 2 < 0.03) {
          r = g = b = 255;
        }
        if (q > 0.8) {
          r *= 0.5;
          g *= 0.5;
          b *= 0.5;
        }
        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = b;
        d[i + 3] = 255;
      }
    }
    this.ctx.putImageData(this.img, 0, 0);
    this.texture.source.update();
  }
}

// ------------------------------------------------------------------ stage

export interface Bowler {
  /** the avatar seen from behind (repainted when gear arrives) */
  back: HTMLCanvasElement;
  color: string;
}

type Mode = 'idle' | 'aim' | 'runup' | 'roll' | 'after';

export class BowlingStage {
  app = new Application();
  ready: Promise<void>;
  destroyed = false;
  mode: Mode = 'idle';
  t = 0;

  // layers
  lane = new Container();
  fx = new Container();
  laneG = new Graphics();
  aimG = new Graphics();
  objects = new Container();
  pinTex!: Texture;
  pins: Sprite[] = [];
  ballSkin = new BallSkin();
  ball = new Sprite();
  bowlerSprite = new Sprite();
  reaction: Sprite | null = null;
  reactionFront: Texture | null = null;
  reactionT = 0;
  effectStep: Step | null = null;
  effectT = 0;

  // state
  bowler: Bowler | null = null;
  bowlerTex: Texture | null = null;
  /** start position on the approach (m) and the shown one (smoothed) */
  pos = 0;
  shownPos = 0;
  holding = false;
  armTarget = 0;
  arm = 0;
  /** live direction from the phone (as SwingThrow.angle / .offset), smoothed */
  /** null: no direction yet (before the top of the backswing) – no line while swinging */
  aim: { dir: number; off: number } | null = null;
  aimShown = { dir: 0, off: 0 };
  /** the phone is held still (X0): the throw can start */
  steady = false;
  runT = 0;
  bowlerY = STAND_Y;
  released = false;
  roll: RollResult | null = null;
  rollT = 0;
  rollAngle = 0;
  spinAngle = 0;
  standing: boolean[] = Array(10).fill(true);
  cam = { x: 0, y: AIM_CAM.y, h: AIM_CAM.h };
  onRollDone: (() => void) | null = null;
  rumbleAt = 0;
  crashed = false;
  texTick = 0;

  constructor(parent: HTMLElement) {
    TextureSource.defaultOptions.scaleMode = 'nearest';
    this.ready = this.app
      .init({
        width: W,
        height: H,
        background: 0x0b0420,
        antialias: false,
        resolution: 1,
        roundPixels: true,
        preference: 'webgl',
      })
      .then(() => {
        if (this.destroyed) return;
        const cv = this.app.canvas;
        cv.classList.add('bw-canvas');
        parent.append(cv);
        this.pinTex = pinTexture();
        this.build();
        this.app.ticker.add((tk) => this.tick(tk.deltaMS / 1000));
      });
  }

  build() {
    this.lane.addChild(this.laneG, this.objects, this.aimG);
    this.objects.sortableChildren = true;
    for (let i = 0; i < 10; i++) {
      const s = new Sprite(this.pinTex);
      s.anchor.set(0.5, 1);
      this.pins.push(s);
      this.objects.addChild(s);
    }
    this.ball.texture = this.ballSkin.texture;
    this.ball.anchor.set(0.5);
    this.bowlerSprite.anchor.set(0.5, 1);
    this.objects.addChild(this.ball, this.bowlerSprite);
    this.ballSkin.draw(0, 0);
    this.app.stage.addChild(this.lane, this.fx);
  }

  // ------------------------------------------------------------------ control

  /** A player's turn: behind the bowler at the start position, pins as they stand. */
  aimAt(bowler: Bowler, standing: boolean[], pos: number) {
    this.setBowler(bowler);
    this.standing = [...standing];
    this.roll = null;
    this.mode = 'aim';
    this.clearFx();
    this.pos = pos;
    this.shownPos = pos;
    this.holding = false;
    this.runT = 0;
    this.released = false;
    this.bowlerY = STAND_Y;
    this.arm = this.armTarget = 0;
    this.aim = null;
    this.aimShown = { dir: 0, off: 0 };
    this.steady = false;
    this.cam = { x: pos, y: AIM_CAM.y, h: AIM_CAM.h };
    this.rollAngle = 0;
    this.spinAngle = 0;
    this.ballSkin.draw(0, 0);
  }

  /** The bowler stepped to another start position (◀ ▶). */
  setPos(pos: number) {
    this.pos = pos;
  }

  /** Touch down / up on the phone. */
  setHolding(on: boolean) {
    this.holding = on;
    if (!on) {
      this.armTarget = 0;
      this.aim = null;
      this.steady = false;
    }
  }

  /** Live from the phone: arm angle (0 = down, + = in front) and the current direction. */
  /** The phone is held still – or not any more. */
  setSteady(on: boolean) {
    this.steady = on;
  }

  setArm(deg: number, dir: number | null = null, off = 0) {
    if (this.mode !== 'aim') return;
    this.armTarget = Math.max(-110, Math.min(60, deg));
    if (dir === null) this.aim = null;
    else {
      // the line appears at the top of the backswing: start from its first value, then follow
      if (!this.aim) this.aimShown = { dir, off };
      this.aim = { dir, off };
    }
  }

  /** The finger lifted on the phone: the run-up starts right away. */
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
      // no live swing seen (bot, time up, a TV that joined late): the canned run-up
      this.mode = 'runup';
      this.runT = 0;
      this.released = false;
      this.bowlerY = STAND_Y;
      this.clearFx();
    }
  }

  setBowler(b: Bowler) {
    this.ballSkin.setColor(b.color);
    if (this.bowler?.back === b.back) return;
    this.bowler = b;
    this.bowlerTex?.destroy(false);
    this.bowlerTex = Texture.from(b.back);
    this.bowlerSprite.texture = this.bowlerTex;
  }

  /** After the roll: the bowler turns around (back → front) and shows the reaction pose. */
  showReaction(front: HTMLCanvasElement) {
    this.reaction?.destroy();
    const s = new Sprite(this.bowlerTex || Texture.EMPTY);
    s.anchor.set(0.5, 1);
    s.position.set(70, H - 4);
    s.scale.set(1.1);
    this.fx.addChild(s);
    this.reaction = s;
    this.reactionFront = Texture.from(front);
    this.reactionT = 0;
  }

  clearFx() {
    for (const c of [...this.fx.children]) c.destroy({ children: true });
    this.reaction = null;
    this.reactionFront = null;
    this.effectStep = null;
  }

  destroy() {
    this.destroyed = true;
    this.ready.then(() => this.app.destroy(true, { children: true, texture: true }));
  }

  /** The effect and the turn-around after the roll. */
  celebrate(effect: RollResult['effect'], label: string, pose: HTMLCanvasElement | null) {
    if (effect) {
      this.effectStep = playEffect(this.fx, effect, label);
      this.effectT = 0;
    }
    if (pose) this.showReaction(pose);
  }

  // ------------------------------------------------------------------ frame

  tick(dt: number) {
    this.t += dt;
    // avatars repaint when selfies/gear arrive: re-upload now and then
    if (++this.texTick % 20 === 0) {
      this.bowlerTex?.source.update();
      this.reactionFront?.source.update();
    }
    if (this.mode === 'idle') return;
    this.shownPos += (this.pos - this.shownPos) * Math.min(1, dt * 10);
    if (this.aim) {
      this.aimShown.dir += (this.aim.dir - this.aimShown.dir) * Math.min(1, dt * 12);
      this.aimShown.off += (this.aim.off - this.aimShown.off) * Math.min(1, dt * 12);
    }

    let ballAt: [number, number, number] | null = null;
    if (this.mode === 'aim') {
      this.arm += (this.armTarget - this.arm) * Math.min(1, dt * 18);
      // the camera stays right behind the bowler
      this.cam.x += (this.shownPos - this.cam.x) * Math.min(1, dt * 8);
      ballAt = this.handPos(this.arm);
    } else if (this.mode === 'runup') {
      this.runT += dt;
      const t = this.runT;
      const k = Math.min(1, t / RELEASE_AT);
      this.bowlerY = STAND_Y + (FOUL_Y - STAND_Y) * (1 - (1 - k) * (1 - k));
      // the arm: back, then forward through the bottom
      this.arm =
        t < RELEASE_AT * 0.55
          ? -90 * (t / (RELEASE_AT * 0.55))
          : -90 + 110 * Math.min(1, (t - RELEASE_AT * 0.55) / (RELEASE_AT * 0.45));
      if (t >= RELEASE_AT && !this.released) {
        this.released = true;
        audio.knock();
      }
      // the ball rolls when the server's roll is there (it comes ~300 ms after the release)
      if (this.released && this.roll) this.startRoll();
      else ballAt = this.handPos(this.arm);
    }

    const r = this.roll;
    let f: number[];
    if (r && (this.mode === 'roll' || this.mode === 'after')) {
      if (this.mode === 'roll') this.rollT += dt;
      const sim = r.sim;
      const dur = sim.frames.length / sim.fps;
      f = this.frameAt(Math.min(this.rollT, dur));
      this.followBall(f, dt);
      this.rollSounds(f, r);
      if (this.mode === 'roll' && this.rollT > dur + 0.3) {
        this.mode = 'after';
        this.onRollDone?.();
      }
    } else {
      f = [
        ballAt ? ballAt[0] : 0,
        ballAt ? ballAt[1] : -10,
        ...PINS.flatMap(([x, y], i) => [x, y, this.standing[i] ? 0 : 1, 0]),
      ];
    }
    this.drawLane();
    this.drawPins(f);
    this.drawBowler();
    this.drawBall(f, ballAt);
    this.drawAim();

    if (this.effectStep) {
      this.effectT += dt;
      if (!this.effectStep(this.effectT)) this.effectStep = null;
    }
    this.tickReaction(dt);
  }

  /** Where the hand (with the ball) is for an arm angle: x, y, z in the world. */
  handPos(armDeg: number): [number, number, number] {
    const a = (armDeg * Math.PI) / 180;
    return [this.shownPos, this.bowlerY + Math.sin(a) * ARM_L, SHOULDER_Z - Math.cos(a) * ARM_L];
  }

  startRoll() {
    this.mode = 'roll';
    this.rollT = 0;
    this.crashed = false;
    this.rumbleAt = 0;
    this.rollAngle = 0;
    this.spinAngle = 0;
    this.lastBall = null;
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

  followBall(f: number[], dt: number) {
    const k = Math.min(1, dt * 3.2);
    const ty = Math.min(HEAD_PIN - 3.4, Math.max(AIM_CAM.y, f[1] - ROLL_CAM.back));
    this.cam.y += (ty - this.cam.y) * k;
    this.cam.h += (ROLL_CAM.h - this.cam.h) * k;
    this.cam.x += (f[0] * 0.5 - this.cam.x) * k;
  }

  rollSounds(f: number[], r: RollResult) {
    const sim = r.sim;
    const fi = this.rollT * sim.fps;
    if (f[1] < PIT && this.mode === 'roll' && this.rollT >= this.rumbleAt) {
      this.rumbleAt = this.rollT + 0.09;
      audio.noise({ dur: 0.12, vol: Math.abs(f[0]) > LANE_HALF ? 0.05 : 0.08, lp: 260 });
    }
    if (!this.crashed && sim.hitAt >= 0 && fi >= sim.hitAt) {
      this.crashed = true;
      crash(r.knocked);
    }
  }

  /** Projects a world point (x across, y down the lane, z up): screen x, y and pixels per metre. */
  proj(x: number, y: number, z = 0): [number, number, number] {
    const d = Math.max(0.35, y - this.cam.y);
    return [W / 2 + ((x - this.cam.x) * F) / d, HORIZON + ((this.cam.h - z) * F) / d, F / d];
  }

  drawLane() {
    const g = this.laneG;
    g.clear();
    // ceiling with neon tubes running towards the pins
    g.rect(0, 0, W, H).fill(0x0b0420);
    for (const x of [-2.6, 2.6]) {
      const p0 = this.proj(x, this.cam.y + 0.4, 2.6);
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
    // the lanes (neighbours dim), back to front in 1 m slices; the approach before the foul line
    const near = this.cam.y + 0.4;
    for (let k = -2; k <= 2; k++) {
      const ox = k * LANE_PITCH;
      const dim = k !== 0;
      for (let y = Math.floor(near); y < PIT + 0.6; y += 1) {
        const y0 = Math.max(near, y);
        const y1 = Math.min(PIT + 0.6, y + 1);
        if (y1 <= y0) continue;
        const deck = y0 >= HEAD_PIN - 0.6;
        const approach = y1 <= 0;
        const col = approach
          ? dim
            ? 0x170a2b
            : 0x231040
          : deck
            ? dim
              ? 0x2d1750
              : 0x5a3590
            : dim
              ? 0x24113f
              : Math.floor(y) % 2
                ? 0x41206c
                : 0x3c1d64;
        quad(g, this, ox - LANE_HALF, ox + LANE_HALF, y0, y1, 0, col);
        quad(
          g,
          this,
          ox - WALL,
          ox - LANE_HALF,
          y0,
          y1,
          approach ? 0 : -0.04,
          approach ? (dim ? 0x170a2b : 0x231040) : 0x12082a,
        );
        quad(
          g,
          this,
          ox + LANE_HALF,
          ox + WALL,
          y0,
          y1,
          approach ? 0 : -0.04,
          approach ? (dim ? 0x170a2b : 0x231040) : 0x12082a,
        );
      }
      // neon edges of the lane (from the foul line on)
      const from = Math.max(near, 0);
      for (const ex of [ox - LANE_HALF, ox + LANE_HALF]) {
        const a = this.proj(ex, from, 0);
        const b = this.proj(ex, PIT + 0.6, 0);
        g.moveTo(a[0], a[1])
          .lineTo(b[0], b[1])
          .stroke({ width: 1, color: dim ? 0x4b2a80 : NEON.cyan });
      }
      for (const ex of [ox - WALL, ox + WALL]) {
        const a = this.proj(ex, from, 0.05);
        const b = this.proj(ex, PIT + 0.6, 0.05);
        g.moveTo(a[0], a[1])
          .lineTo(b[0], b[1])
          .stroke({ width: 1, color: dim ? 0x3a1f66 : NEON.pink });
      }
    }
    // foul line, approach dots, arrows
    if (near < 0.05) {
      const a = this.proj(-WALL, 0.02);
      const b = this.proj(WALL, 0.02);
      // darker than the aiming line
      g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ width: 1, color: 0x8a1f3c });
    }
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.13;
      for (const yd of [-1.2, -0.6]) {
        if (yd < near + 0.1) continue;
        const d = this.proj(x, yd);
        g.rect(d[0] - 1, d[1], 2, 1).fill(NEON.yellow);
      }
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
  }

  drawPins(f: number[]) {
    for (let i = 0; i < 10; i++) {
      const o = SIM_BALL + i * SIM_PIN;
      const [px, py, tilt, dir] = [f[o], f[o + 1], f[o + 2], f[o + 3]];
      const s = this.pins[i];
      if (py > PIT + 0.4 || py - this.cam.y < 0.4) {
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
      s.rotation =
        tilt * (Math.PI / 2) * (side >= 0 ? 1 : -1) * Math.min(1, Math.abs(side) * 1.5 + 0.35);
      s.scale.set(scale, scale * (1 - tilt * 0.55 * Math.abs(Math.cos(dir))));
      s.tint = tilt > 0.99 ? 0xb8b0d8 : 0xffffff;
    }
  }

  /** The bowler (from behind), standing at the start position or stepping to the foul line. */
  drawBowler() {
    const s = this.bowlerSprite;
    const y = this.bowlerY;
    if (!this.bowlerTex || y - this.cam.y < 0.5) {
      s.visible = false;
      return;
    }
    s.visible = true;
    // the ball is held at the right side of the body
    const bob =
      this.mode === 'runup' && !this.released ? Math.abs(Math.sin(this.runT * 16)) * 0.04 : 0;
    const [sx, sy, k] = this.proj(this.shownPos - HAND_X, y, bob);
    s.position.set(sx, sy);
    s.scale.set((BOWLER_H * k) / this.bowlerTex.height);
    s.zIndex = -y;
  }

  drawBall(f: number[], held: [number, number, number] | null) {
    const b = this.ball;
    if (held) {
      // in the hand: in front of the body when swung back (closer to the camera)
      const [hx, hy, hz] = held;
      const [sx, sy, k] = this.proj(hx, hy, hz);
      b.visible = hy - this.cam.y > 0.4;
      b.position.set(sx, sy);
      b.scale.set((BALL_R * 2 * k) / BallSkin.SIZE);
      b.zIndex = -hy + (hy < this.bowlerY ? 0.05 : -0.05);
      return;
    }
    const bx = f[0];
    const by = f[1];
    if (by > PIT + 0.3 || by - this.cam.y < 0.4 || !this.roll) {
      b.visible = false;
      return;
    }
    b.visible = true;
    const inGutter = Math.abs(bx) > LANE_HALF;
    const z =
      (inGutter ? -0.05 : 0) +
      (this.roll.loft && by < 3 ? Math.abs(Math.sin(by * 1.6)) * 0.25 * (1 - by / 3) : 0);
    const [sx, sy, k] = this.proj(bx, by, z + BALL_R);
    b.position.set(sx, sy);
    b.scale.set((BALL_R * 2 * k) / BallSkin.SIZE);
    b.zIndex = -by + 0.01;
    // it rolls forward (slowed down for the eye – 60 fps can't show 60 rad/s); spin turns it sideways
    const dist = Math.hypot(bx - (this.lastBall?.[0] ?? bx), by - (this.lastBall?.[1] ?? by));
    this.lastBall = [bx, by];
    if (this.mode === 'roll' && by < PIT) {
      this.rollAngle += dist * 1.6;
      this.spinAngle += spinOf(this.roll.info.spin) * (1 / 60);
      this.ballSkin.draw(this.rollAngle, this.spinAngle);
    }
  }

  lastBall: [number, number] | null = null;

  /** The aiming line: from the ball to the pins – dotted while aiming, solid red while swinging. */
  drawAim() {
    const g = this.aimG;
    g.clear();
    if (this.mode !== 'aim' && !(this.mode === 'runup' && !this.released)) return;
    const { x0, x1 } = aimAtPins(this.aimShown.dir, this.aimShown.off, this.shownPos);
    const steps = 24;
    const live = this.holding || this.mode === 'runup';
    // while swinging the line only exists from the top of the backswing on (X1)
    if (live && !this.aim) return;
    for (let i = 0; i < steps; i++) {
      if (!live && i % 2) continue;
      const y0 = (i / steps) * HEAD_PIN;
      const y1 = ((i + 1) / steps) * HEAD_PIN;
      if (y0 < this.cam.y + 0.5) continue;
      const a = this.proj(x0 + ((x1 - x0) * y0) / HEAD_PIN, y0, 0.01);
      const b = this.proj(x0 + ((x1 - x0) * y1) / HEAD_PIN, y1, 0.01);
      g.moveTo(a[0], a[1])
        .lineTo(b[0], b[1])
        .stroke({ width: live ? 2 : 1, color: NEON.red, alpha: live ? 0.95 : 0.55 });
    }
    // the target at the pins
    const t = this.proj(x1, HEAD_PIN - 0.3, 0.01);
    g.rect(t[0] - 2, t[1] - 1, 5, 3).fill({ color: NEON.red, alpha: live ? 1 : 0.6 });
  }

  /** The turn-around: the back narrows, the front widens (a quick flip), then a little hop. */
  tickReaction(dt: number) {
    const s = this.reaction;
    if (!s) return;
    this.reactionT += dt;
    const t = this.reactionT;
    const base = 1.1;
    if (t < 0.18) s.scale.set(base * (1 - t / 0.18), base);
    else {
      if (this.reactionFront && s.texture !== this.reactionFront) s.texture = this.reactionFront;
      s.scale.set(base * Math.min(1, (t - 0.18) / 0.18), base);
      if (t > 0.36) s.y = H - 4 - Math.abs(Math.sin((t - 0.36) * 5)) * 6;
    }
  }
}

/** A flat lane piece from x0..x1 and y0..y1 at height z. */
function quad(
  g: Graphics,
  s: BowlingStage,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z: number,
  color: number,
) {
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
    audio.tone({
      freq: 380 + Math.random() * 500,
      slide: 140,
      t,
      dur: 0.08,
      vol: 0.12,
      wave: 'triangle',
    });
  }
}
