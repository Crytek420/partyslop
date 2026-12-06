/**
 * Korbwurf – arcade basketball: flick the ball up into the basket. The basket swings left and
 * right, the faster the higher the score. One miss and the score is back to 0.
 */
import { t } from '../../common/i18n.js';
import { W, H, clamp, disc, rand, text, textBlock, type ArcadeHooks, type MiniGame } from './engine.js';

const G = 1100;
const BALL_X = W / 2;
const BALL_Y = 288;
/** physics radius of the ball (it is drawn bigger while it is close) */
const R = 9;
const RIM_Y = 112;
/** half the width of the rim (to the middle of the rim edges) */
const RIM_HALF = 21;
const EDGE_R = 2;
/** how far the basket swings from the middle */
const SWING = 52;
/** launch speed whose arc peaks a bit above the rim – every throw is pulled towards it */
const IDEAL_VY = 705;
/** how much of the difference to the ideal launch speed is kept (lower = more forgiving power) */
const POWER_KEEP = 0.45;
/** how hard the rim edges push the ball back (1 = dead, 2 = fully elastic) */
const RIM_BOUNCE = 1.35;

type Ball = { x: number; y: number; vx: number; vy: number; t: number; flying: boolean; scored: boolean; rimHits: number };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; color: string };
type Sample = { x: number; y: number; t: number };

export function hoops(hooks: ArcadeHooks): MiniGame {
  let score = 0;
  let phase = 0;
  let hoopX = W / 2;
  let ball: Ball = newBall();
  let samples: Sample[] = [];
  let aiming: number | null = null;
  let flash: { text: string; color: string; t: number } | null = null;
  let net = 0;
  let thrown = false;
  const sparks: Spark[] = [];

  function newBall(): Ball {
    return { x: BALL_X, y: BALL_Y, vx: 0, vy: 0, t: 0, flying: false, scored: false, rimHits: 0 };
  }

  function throwBall() {
    aiming = null;
    if (samples.length < 2) return;
    // the speed of the last part of the swipe
    const end = samples[samples.length - 1];
    let start = samples[0];
    for (const s of samples) if (end.t - s.t <= 90) { start = s; break; }
    const dt = Math.max((end.t - start.t) / 1000, 1 / 120);
    const vx = (end.x - start.x) / dt;
    const vy = (end.y - start.y) / dt;
    samples = [];
    if (vy > -150) return;
    // pull the power towards the ideal arc, so over- and underthrows are forgiven (a weak flick still falls short)
    const power = clamp(-vy * 0.75, 380, 900);
    ball.vy = -(IDEAL_VY + (power - IDEAL_VY) * POWER_KEEP);
    ball.vx = clamp(vx * 0.45, -230, 230);
    ball.flying = true;
    thrown = true;
  }

  function burst(x: number, y: number, n: number, colors: string[]) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const s = rand(30, 120);
      sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, life: rand(0.4, 0.8), color: colors[i % colors.length] });
    }
  }

  function scoreBasket() {
    ball.scored = true;
    score++;
    net = 1;
    hooks.vibrate(30);
    const swish = ball.rimHits === 0;
    flash = { text: swish ? 'SWISH!' : `+1`, color: swish ? '#3ee0d0' : '#ffd23f', t: 0.9 };
    burst(hoopX, RIM_Y + 8, swish ? 18 : 10, ['#ffd23f', '#ff4f9a', '#3ee0d0']);
    if (score > hooks.best()) hooks.report(score);
  }

  function miss() {
    if (score > 0) {
      flash = { text: t('arcade.miss'), color: '#ff4057', t: 1.2 };
      hooks.vibrate([80, 40, 80]);
    }
    score = 0;
  }

  /** bounce off one rim edge */
  function rimEdge(ex: number) {
    const dx = ball.x - ex;
    const dy = ball.y - RIM_Y;
    const d = Math.hypot(dx, dy);
    if (d >= R + EDGE_R || d === 0) return;
    const nx = dx / d;
    const ny = dy / d;
    ball.x = ex + nx * (R + EDGE_R);
    ball.y = RIM_Y + ny * (R + EDGE_R);
    const vn = ball.vx * nx + ball.vy * ny;
    if (vn < 0) {
      ball.vx -= RIM_BOUNCE * vn * nx;
      ball.vy -= RIM_BOUNCE * vn * ny;
      ball.rimHits++;
    }
  }

  return {
    score: () => score,

    update(dt) {
      phase += dt * (0.6 + 0.13 * score);
      hoopX = W / 2 + Math.sin(phase) * SWING;
      net = Math.max(0, net - dt * 2.5);
      if (flash && (flash.t -= dt) <= 0) flash = null;
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy += 300 * dt;
        if ((s.life -= dt) <= 0) sparks.splice(i, 1);
      }
      if (!ball.flying) return;
      // small steps so the ball can't tunnel through the rim
      const steps = 4;
      for (let i = 0; i < steps; i++) {
        const h = dt / steps;
        const prevY = ball.y;
        ball.vy += G * h;
        ball.x += ball.vx * h;
        ball.y += ball.vy * h;
        ball.t += h;
        // the rim only counts on the way down (on the way up the ball flies "into" the picture)
        if (ball.vy > 0 && !ball.scored) {
          rimEdge(hoopX - RIM_HALF);
          rimEdge(hoopX + RIM_HALF);
          if (prevY < RIM_Y && ball.y >= RIM_Y && Math.abs(ball.x - hoopX) < RIM_HALF - EDGE_R) scoreBasket();
        }
      }
      if (ball.y > H + 30 || ball.x < -40 || ball.x > W + 40) {
        if (!ball.scored) miss();
        ball = newBall();
      }
    },

    draw(ctx) {
      // gym wall and floor
      ctx.fillStyle = '#241645';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#2e2157';
      for (let y = 8; y < 230; y += 16) for (let x = (y / 16) % 2 ? 0 : 12; x < W; x += 24) ctx.fillRect(x, y, 20, 12);
      ctx.fillStyle = '#7a4a2a';
      ctx.fillRect(0, 230, W, H - 230);
      ctx.fillStyle = '#8f5a33';
      for (let x = 0; x < W; x += 30) ctx.fillRect(x, 230, 2, H - 230);
      ctx.fillStyle = '#e8d8c0';
      ctx.fillRect(0, 230, W, 2);
      ctx.fillRect(40, 300, W - 80, 2);

      const hx = Math.round(hoopX);
      // backboard and its pole
      ctx.fillStyle = '#3e2d72';
      ctx.fillRect(hx - 2, 0, 4, 66);
      ctx.fillStyle = '#f4f0ff';
      ctx.fillRect(hx - 36, 64, 72, 46);
      ctx.fillStyle = '#ff4057';
      ctx.fillRect(hx - 15, 84, 30, 2);
      ctx.fillRect(hx - 15, 84, 2, 22);
      ctx.fillRect(hx + 13, 84, 2, 22);
      // back part of the rim
      ctx.fillStyle = '#b8401f';
      ctx.fillRect(hx - RIM_HALF, RIM_Y - 3, RIM_HALF * 2, 2);

      const behind = ball.flying && ball.vy > 0 && ball.y < RIM_Y + 34;
      if (behind) drawBall(ctx);
      // net (stretches when the ball goes through)
      ctx.fillStyle = '#f4f0ff';
      const depth = 18 + net * 8;
      for (let i = 0; i <= 4; i++) {
        const top = hx - RIM_HALF + i * (RIM_HALF / 2);
        const bottom = hx - RIM_HALF / 2 + i * (RIM_HALF / 4);
        for (let k = 0; k < depth; k += 2) ctx.fillRect(Math.round(top + ((bottom - top) * k) / depth), RIM_Y + k, 1, 1);
      }
      for (let k = 4; k < depth; k += 6) {
        const w = RIM_HALF - (RIM_HALF / 2) * (k / depth);
        ctx.fillRect(Math.round(hx - w), RIM_Y + k, Math.round(w * 2), 1);
      }
      // front of the rim
      ctx.fillStyle = '#ff6a2c';
      ctx.fillRect(hx - RIM_HALF - EDGE_R, RIM_Y - 1, (RIM_HALF + EDGE_R) * 2, 3);
      if (!behind) drawBall(ctx);

      for (const s of sparks) {
        ctx.fillStyle = s.color;
        ctx.fillRect(Math.round(s.x), Math.round(s.y), 2, 2);
      }

      text(ctx, String(score), W / 2, 30, { size: 16, color: '#ffd23f' });
      if (flash) text(ctx, flash.text, W / 2, 180, { size: 12, color: flash.color });
      if (!thrown) textBlock(ctx, t('arcade.hoops.help'), W / 2, 200, { size: 8, color: '#f4f0ff' });
    },

    down(x, y, id) {
      if (ball.flying || aiming !== null || y < 150) return;
      aiming = id;
      samples = [{ x, y, t: performance.now() }];
    },
    move(x, y, id) {
      if (id !== aiming) return;
      samples.push({ x, y, t: performance.now() });
      if (samples.length > 30) samples.shift();
      // a long flick throws without waiting for the finger to lift
      if (samples[0].y - y > 80) throwBall();
    },
    up(x, y, id) {
      if (id !== aiming) return;
      samples.push({ x, y, t: performance.now() });
      throwBall();
    },
  };

  function drawBall(ctx: CanvasRenderingContext2D) {
    // the ball gets smaller while it flies away from the player
    const r = R + 5 * (1 - clamp(ball.t / 0.45, 0, 1));
    const { x, y } = ball;
    if (!ball.flying) {
      ctx.fillStyle = 'rgba(13, 8, 32, .45)';
      ctx.fillRect(Math.round(x - r), Math.round(y + r - 1), Math.round(r * 2), 3);
    }
    disc(ctx, x, y, r, '#0d0820');
    disc(ctx, x, y, r - 1, '#ff8a2c');
    ctx.fillStyle = '#7a2e0e';
    const rx = Math.round(x);
    const ry = Math.round(y);
    const k = Math.round(r - 1);
    ctx.fillRect(rx - k, ry, k * 2, 1);
    ctx.fillRect(rx, ry - k, 1, k * 2);
    ctx.fillStyle = '#ffc07a';
    ctx.fillRect(rx - Math.round(r / 2), ry - Math.round(r / 2), 2, 2);
  }
}
