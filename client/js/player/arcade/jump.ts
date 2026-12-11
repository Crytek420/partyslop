/**
 * Hüpfer – jump from platform to platform, always higher. Hold the left or right half of the
 * screen to steer (arrow keys on a keyboard). The higher you get, the wider the gaps, and more
 * platforms move or crumble. Falling off the screen ends the run.
 */
import { t } from '../../common/i18n.js';
import { W, H, clamp, rand, text, textBlock, type ArcadeHooks, type MiniGame } from './engine.js';

const G = 900;
const JUMP = 470;
const SPRING = 780;
const PW = 32;
const PH = 6;
const SIZE = 14;
/** pixels of height per point */
const PER_POINT = 10;

type Kind = 'normal' | 'moving' | 'crumble';
type Platform = {
  x: number;
  y: number;
  kind: Kind;
  vx: number;
  spring: boolean;
  broken: boolean;
  vy: number;
};

export function jump(hooks: ArcadeHooks): MiniGame {
  let state: 'ready' | 'play' | 'over' = 'ready';
  let px = 0;
  let py = 0;
  let vx = 0;
  let vy = 0;
  let camY = 0;
  let score = 0;
  let topY = 0;
  let overT = 0;
  let record = false;
  let squash = 0;
  let face = 1;
  let platforms: Platform[] = [];
  const held = new Map<number | string, number>();
  const stars = Array.from({ length: 40 }, () => ({
    x: rand(0, W),
    y: rand(0, H),
    d: rand(0.1, 0.5),
  }));

  function reset() {
    platforms = [];
    px = W / 2 - SIZE / 2;
    py = 280 - SIZE;
    vx = 0;
    vy = 0;
    camY = 0;
    score = 0;
    record = false;
    platforms.push(platform(W / 2 - PW / 2, 280, 'normal'));
    topY = 280;
    generate();
  }

  function platform(x: number, y: number, kind: Kind, spring = false): Platform {
    return {
      x,
      y,
      kind,
      vx: kind === 'moving' ? rand(30, 60) * (Math.random() < 0.5 ? -1 : 1) : 0,
      spring,
      broken: false,
      vy: 0,
    };
  }

  /** 0 at the start, 1 from 1.000 points */
  const difficulty = () => clamp(score / 1000, 0, 1);

  /** adds platforms up to above the top of the screen; the normal ones are always reachable */
  function generate() {
    while (topY > camY - 60) {
      const d = difficulty();
      const gap = rand(26 + 34 * d, 48 + 56 * d);
      const y = topY - gap;
      const kind: Kind = score > 40 && Math.random() < 0.08 + 0.4 * d ? 'moving' : 'normal';
      platforms.push(platform(rand(0, W - PW), y, kind, Math.random() < 0.05));
      // crumbling decoys in between
      if (score > 60 && Math.random() < 0.12 + 0.3 * d)
        platforms.push(platform(rand(0, W - PW), y + gap / 2, 'crumble'));
      topY = y;
    }
    platforms = platforms.filter((p) => p.y < camY + H + 40);
  }

  function steer(): number {
    let dir = 0;
    for (const v of held.values()) dir = v;
    return dir;
  }

  function gameOver() {
    state = 'over';
    overT = 0;
    hooks.vibrate([80, 40, 80]);
    record = score > hooks.best();
    if (score > 0) hooks.report(score);
  }

  reset();

  return {
    score: () => score,

    update(dt) {
      if (state === 'over') {
        overT += dt;
        return;
      }
      for (const p of platforms) {
        if (p.kind === 'moving') {
          p.x += p.vx * dt * (1 + difficulty());
          if (p.x < 0 || p.x > W - PW) {
            p.vx = -p.vx;
            p.x = clamp(p.x, 0, W - PW);
          }
        }
        if (p.broken) {
          p.vy += G * dt;
          p.y += p.vy * dt;
        }
      }
      if (state !== 'play') return;
      squash = Math.max(0, squash - dt * 5);
      const dir = steer();
      if (dir) face = dir;
      vx += (dir * 170 - vx) * Math.min(1, dt * 10);
      px += vx * dt;
      // leaving one side brings you in on the other
      if (px > W) px -= W + SIZE;
      if (px < -SIZE) px += W + SIZE;
      const prevBottom = py + SIZE;
      vy += G * dt;
      py += vy * dt;
      if (vy > 0) {
        for (const p of platforms) {
          if (p.broken) continue;
          const bottom = py + SIZE;
          if (prevBottom <= p.y + 1 && bottom >= p.y && px + SIZE - 3 > p.x && px + 3 < p.x + PW) {
            if (p.kind === 'crumble') {
              p.broken = true;
              continue;
            }
            py = p.y - SIZE;
            vy = p.spring ? -SPRING : -JUMP;
            squash = 1;
            if (p.spring) hooks.vibrate(20);
            break;
          }
        }
      }
      // the camera only moves up
      if (py < camY + H * 0.4) camY = py - H * 0.4;
      score = Math.max(score, Math.floor((280 - SIZE - py) / PER_POINT));
      generate();
      if (py > camY + H + 10) gameOver();
    },

    draw(ctx) {
      // night sky that gets darker higher up
      const d = clamp(score / 2000, 0, 1);
      ctx.fillStyle = `rgb(${Math.round(36 - 20 * d)}, ${Math.round(22 - 12 * d)}, ${Math.round(69 - 30 * d)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#52408f';
      for (const s of stars) {
        const y = (((s.y - camY * s.d) % H) + H) % H;
        ctx.fillRect(Math.round(s.x), Math.round(y), 1, 1);
      }

      for (const p of platforms) {
        const x = Math.round(p.x);
        const y = Math.round(p.y - camY);
        if (y < -10 || y > H + 10) continue;
        const [top, side] =
          p.kind === 'moving'
            ? ['#4a8cff', '#2a4f9a']
            : p.kind === 'crumble'
              ? ['#a0703f', '#6a4422']
              : ['#6fdc4a', '#2f8a2a'];
        ctx.fillStyle = side;
        ctx.fillRect(x, y, PW, PH);
        ctx.fillStyle = top;
        ctx.fillRect(x, y, PW, 3);
        if (p.kind === 'crumble') {
          ctx.fillStyle = '#3a2410';
          ctx.fillRect(x + 10, y, 1, PH);
          ctx.fillRect(x + 21, y + 2, 1, PH - 2);
        }
        if (p.spring) {
          ctx.fillStyle = '#d0d0e0';
          ctx.fillRect(x + PW / 2 - 4, y - 5, 8, 1);
          ctx.fillRect(x + PW / 2 - 3, y - 4, 6, 1);
          ctx.fillRect(x + PW / 2 - 4, y - 3, 8, 1);
          ctx.fillRect(x + PW / 2 - 3, y - 2, 6, 1);
          ctx.fillRect(x + PW / 2 - 4, y - 1, 8, 1);
        }
      }

      drawFrog(ctx, px, py - camY);
      // wrapping: also draw the part that is already on the other side
      if (px > W - SIZE) drawFrog(ctx, px - W - SIZE, py - camY);
      if (px < 0) drawFrog(ctx, px + W + SIZE, py - camY);

      if (state === 'ready') {
        text(ctx, t('arcade.jump.name'), W / 2, 120, { size: 12, color: '#6fdc4a' });
        textBlock(ctx, t('arcade.jump.help'), W / 2, 160, { size: 8 });
        ctx.fillStyle = 'rgba(244, 240, 255, .15)';
        ctx.fillRect(0, 190, W / 2 - 1, 60);
        ctx.fillRect(W / 2 + 1, 190, W / 2 - 1, 60);
        text(ctx, '◀', W / 4, 220, { size: 16 });
        text(ctx, '▶', (3 * W) / 4, 220, { size: 16 });
      }
      if (state === 'over') {
        ctx.fillStyle = 'rgba(13, 8, 32, .7)';
        ctx.fillRect(0, 100, W, 110);
        text(ctx, t('arcade.gameOver'), W / 2, 122, { size: 12, color: '#ff4057' });
        text(ctx, String(score), W / 2, 150, { size: 16, color: '#ffd23f' });
        if (record) text(ctx, t('arcade.newRecord'), W / 2, 174, { size: 8, color: '#3ee0d0' });
        if (overT > 0.7) text(ctx, `▶ ${t('arcade.again')}`, W / 2, 196, { size: 8 });
      }
    },

    down(x, _y, id) {
      if (state === 'ready') state = 'play';
      else if (state === 'over') {
        if (overT < 0.7) return;
        reset();
        state = 'play';
      }
      held.delete(id);
      held.set(id, x < W / 2 ? -1 : 1);
    },
    move(x, _y, id) {
      if (held.has(id)) held.set(id, x < W / 2 ? -1 : 1);
    },
    up(_x, _y, id) {
      held.delete(id);
    },
    key(key, down) {
      const dir =
        key === 'ArrowLeft' || key === 'a' ? -1 : key === 'ArrowRight' || key === 'd' ? 1 : 0;
      if (!dir) return;
      if (down) {
        if (state === 'ready') state = 'play';
        else if (state === 'over' && overT >= 0.7) {
          reset();
          state = 'play';
        }
        held.delete(key);
        held.set(key, dir);
      } else held.delete(key);
    },
    leave() {
      // a run that is cut short still counts
      if (state === 'play' && score > hooks.best()) hooks.report(score);
    },
  };

  function drawFrog(ctx: CanvasRenderingContext2D, fx: number, fy: number) {
    const x = Math.round(fx);
    const s = Math.round(squash * 3);
    const y = Math.round(fy) + s;
    const h = SIZE - s;
    ctx.fillStyle = '#0d0820';
    ctx.fillRect(x - 1, y - 1, SIZE + 2, h + 2);
    ctx.fillStyle = '#6fdc4a';
    ctx.fillRect(x, y, SIZE, h);
    ctx.fillStyle = '#b8f59a';
    ctx.fillRect(x + 2, y + h - 4, SIZE - 4, 3);
    // eyes look where it's going
    const e = face > 0 ? 2 : 0;
    ctx.fillStyle = '#f4f0ff';
    ctx.fillRect(x + 2 + e, y + 2, 4, 4);
    ctx.fillRect(x + 8 + e, y + 2, 4, 4);
    ctx.fillStyle = '#0d0820';
    ctx.fillRect(x + 4 + e, y + 3, 2, 2);
    ctx.fillRect(x + 10 + e, y + 3, 2, 2);
    ctx.fillStyle = '#ff4f9a';
    ctx.fillRect(x + 5, y + 8, 4, 1);
  }
}
