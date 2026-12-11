/**
 * Hühnerschreck – a shooting gallery on a farm at night: chickens flap across the sky at three
 * depths, tap them to shoot. The farther away, the smaller, faster and more points; one shot hits
 * every chicken under the crosshair. Now and then a golden one shoots across the screen at high
 * speed. 60 seconds per run, six shells – tap the reload button at the bottom.
 */
import { t } from '../../common/i18n.js';
import {
  W,
  H,
  clamp,
  disc,
  rand,
  text,
  textBlock,
  type ArcadeHooks,
  type MiniGame,
} from './engine.js';

/** seconds per run */
const TIME = 60;
const SHELLS = 6;
const RELOAD = 0.55;
/** the strip at the bottom: ammo and reloading */
const AMMO_Y = 290;
/** extra pixels around a chicken that still count as a hit (fingers are fat) */
const TOLERANCE = 3;
/** the reload button in the ammo strip (the whole strip reloads, the button shows where) */
const BTN = { x: 92, y: AMMO_Y + 4, w: 82, h: 22 };
/** the golden chicken: seconds between two, its speed (px/s) and what it is worth */
const GOLD_EVERY: [number, number] = [8, 15];
const GOLD_SPEED: [number, number] = [230, 280];
const GOLD_POINTS = 5;

// the chicken, facing right; two wing frames. o is the outline (added when the sprite is built)
const SPRITE_DOWN = [
  '.........rr..',
  '........rwwo.',
  '........wwkyy',
  'ww......wwwy.',
  'wwwwwwwwwww..',
  '.wwwgggwwww..',
  '.wwwwggwwww..',
  '..wwwwwwww...',
  '....y..y.....',
  '...yy.yy.....',
];
const SPRITE_UP = [
  '.........rr..',
  '...gg...rwwo.',
  '...ggg..wwkyy',
  'ww..ggg.wwwy.',
  'wwwwwwwwwww..',
  '.wwwwwwwwww..',
  '.wwwwwwwwww..',
  '..wwwwwwww...',
  '....y..y.....',
  '...yy.yy.....',
];
const SW = 13;
const SH = 10;

type Look = 'white' | 'brown' | 'gold';
const PALETTES: Record<Look, Record<string, string>> = {
  white: { w: '#f4f0ff', g: '#c9bfe6', r: '#ff4057', y: '#ffb02e', k: '#0d0820', o: '#0d0820' },
  brown: { w: '#c9824a', g: '#8f5a33', r: '#ff4057', y: '#ffd23f', k: '#0d0820', o: '#0d0820' },
  gold: { w: '#ffd23f', g: '#e09a1a', r: '#ff4f9a', y: '#fff3b0', k: '#0d0820', o: '#5a3a00' },
};

/** pre-rendered sprites: [look][frame] at 1 pixel per sprite pixel, with a 1px outline */
const sprites = new Map<string, HTMLCanvasElement>();
function sprite(look: Look, frame: number): HTMLCanvasElement {
  const key = `${look}${frame}`;
  let c = sprites.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = SW + 2;
  c.height = SH + 2;
  const ctx = c.getContext('2d')!;
  const rows = frame ? SPRITE_UP : SPRITE_DOWN;
  const pal = PALETTES[look];
  const each = (fn: (x: number, y: number, ch: string) => void) =>
    rows.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        if (ch !== '.') fn(x, y, ch);
      }),
    );
  // outline: every filled pixel, shifted in all four directions
  ctx.fillStyle = pal.o;
  each((x, y) => {
    ctx.fillRect(x, y + 1, 3, 1);
    ctx.fillRect(x + 1, y, 1, 3);
  });
  each((x, y, ch) => {
    ctx.fillStyle = pal[ch];
    ctx.fillRect(x + 1, y + 1, 1, 1);
  });
  sprites.set(key, c);
  return c;
}

type Depth = { scale: number; points: number; speed: [number, number]; y: [number, number] };
const DEPTHS: Depth[] = [
  { scale: 1, points: 25, speed: [48, 68], y: [34, 120] },
  { scale: 2, points: 10, speed: [38, 56], y: [50, 180] },
  { scale: 3, points: 5, speed: [28, 42], y: [90, 220] },
];

type Chicken = {
  x: number;
  y: number;
  baseY: number;
  vx: number;
  scale: number;
  points: number;
  look: Look;
  wave: number;
  amp: number;
  freq: number;
  flap: number;
  /** shot: tumbling down */
  hit: boolean;
  vy: number;
  spin: number;
};
type Feather = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  sway: number;
  life: number;
  color: string;
};
type Popup = { x: number; y: number; text: string; color: string; t: number };

export function chickens(hooks: ArcadeHooks): MiniGame {
  let state: 'ready' | 'play' | 'over' = 'ready';
  let score = 0;
  let time = TIME;
  let shells = SHELLS;
  let reloading = 0;
  let shots = 0;
  let hits = 0;
  let spawnIn = 0;
  let goldIn = 0;
  let pressT = 0;
  let overT = 0;
  let record = false;
  let flashT = 0;
  let shake = 0;
  let shot: { x: number; y: number; t: number } | null = null;
  let flock: Chicken[] = [];
  let feathers: Feather[] = [];
  let popups: Popup[] = [];
  const stars = Array.from({ length: 36 }, () => ({
    x: Math.floor(rand(0, W)),
    y: Math.floor(rand(0, 150)),
    tw: rand(0, 6),
  }));
  let clock = 0;

  function reset() {
    score = 0;
    time = TIME;
    shells = SHELLS;
    reloading = 0;
    shots = 0;
    hits = 0;
    spawnIn = 0.4;
    goldIn = rand(...GOLD_EVERY);
    record = false;
    flock = [];
    feathers = [];
    popups = [];
  }

  /** 0 at the start of a run, 1 at its end */
  const progress = () => clamp(1 - time / TIME, 0, 1);

  function spawn(gold = false) {
    const r = Math.random();
    const d = gold ? DEPTHS[1] : DEPTHS[r < 0.22 ? 0 : r < 0.62 ? 1 : 2];
    const dir = Math.random() < 0.5 ? 1 : -1;
    const speed = gold ? rand(...GOLD_SPEED) : rand(...d.speed) * (1 + 0.6 * progress());
    const w = SW * d.scale;
    const y = rand(...d.y);
    flock.push({
      x: dir > 0 ? -w : W,
      y,
      baseY: y,
      vx: speed * dir,
      scale: d.scale,
      points: gold ? GOLD_POINTS : d.points,
      look: gold ? 'gold' : Math.random() < 0.3 ? 'brown' : 'white',
      wave: rand(0, Math.PI * 2),
      amp: gold ? rand(2, 5) : rand(3, 14),
      freq: rand(1.5, 3.2),
      flap: rand(0, 1),
      hit: false,
      vy: 0,
      spin: 0,
    });
    // far ones are drawn first
    flock.sort((a, b) => a.scale - b.scale);
  }

  function reload() {
    if (state !== 'play') return;
    pressT = 0.12;
    if (reloading > 0 || shells === SHELLS) return;
    reloading = RELOAD;
    hooks.vibrate([15, 60, 15]);
  }

  function fire(x: number, y: number) {
    if (reloading > 0) return;
    if (shells === 0) {
      // empty: only a click – and a hint at the shells
      popups.push({
        x: W / 2,
        y: AMMO_Y - 14,
        text: t('arcade.chickens.reload'),
        color: '#ff4057',
        t: 0.6,
      });
      return;
    }
    shells--;
    shots++;
    flashT = 0.06;
    shake = 0.12;
    shot = { x, y, t: 0.18 };
    hooks.vibrate(12);
    // every chicken under the crosshair takes the shot – a flock that overlaps goes down together
    let downed = 0;
    for (let i = flock.length - 1; i >= 0; i--) {
      const c = flock[i];
      if (c.hit) continue;
      const w = SW * c.scale;
      const h = SH * c.scale;
      if (
        x < c.x - TOLERANCE ||
        x > c.x + w + TOLERANCE ||
        y < c.y - TOLERANCE ||
        y > c.y + h + TOLERANCE
      )
        continue;
      c.hit = true;
      c.vy = -40;
      c.spin = c.vx > 0 ? 1 : -1;
      hits++;
      downed++;
      score += c.points;
      const gold = c.look === 'gold';
      popups.push({
        x: c.x + w / 2,
        y: c.y,
        text: `+${c.points}`,
        color: gold ? '#ffd23f' : c.scale === 1 ? '#3ee0d0' : '#f4f0ff',
        t: 0.8,
      });
      const colors = [PALETTES[c.look].w, PALETTES[c.look].g, gold ? '#fff3b0' : '#f4f0ff'];
      for (let k = 0; k < 6 + c.scale * 3; k++) {
        feathers.push({
          x: c.x + w / 2 + rand(-w / 3, w / 3),
          y: c.y + h / 2 + rand(-h / 3, h / 3),
          vx: rand(-50, 50),
          vy: rand(-70, 10),
          sway: rand(0, Math.PI * 2),
          life: rand(0.8, 1.6),
          color: colors[k % colors.length],
        });
      }
    }
    if (downed) hooks.vibrate(downed > 1 ? [30, 30, 30] : 30);
    if (downed > 1) popups.push({ x, y: y - 14, text: `${downed}x!`, color: '#ff4f9a', t: 0.9 });
  }

  function gameOver() {
    state = 'over';
    overT = 0;
    hooks.vibrate([80, 40, 80]);
    record = score > hooks.best();
    if (score > 0) hooks.report(score);
  }

  function start() {
    reset();
    state = 'play';
  }

  return {
    score: () => score,

    update(dt) {
      clock += dt;
      pressT = Math.max(0, pressT - dt);
      flashT = Math.max(0, flashT - dt);
      shake = Math.max(0, shake - dt);
      if (shot && (shot.t -= dt) <= 0) shot = null;
      for (let i = popups.length - 1; i >= 0; i--) {
        popups[i].y -= 18 * dt;
        if ((popups[i].t -= dt) <= 0) popups.splice(i, 1);
      }
      for (let i = feathers.length - 1; i >= 0; i--) {
        const f = feathers[i];
        f.vx *= 1 - 2.5 * dt;
        f.vy = Math.min(f.vy + 120 * dt, 28);
        f.sway += dt * 6;
        f.x += (f.vx + Math.sin(f.sway) * 14) * dt;
        f.y += f.vy * dt;
        if ((f.life -= dt) <= 0) feathers.splice(i, 1);
      }
      if (state === 'over') overT += dt;
      // the chickens keep flying in the menu and after the run, there just are no new ones then
      if (state === 'play') {
        time -= dt;
        if (reloading > 0 && (reloading -= dt) <= 0) {
          reloading = 0;
          shells = SHELLS;
        }
        if ((spawnIn -= dt) <= 0) {
          spawn();
          spawnIn = rand(0.6, 1.2) / (1 + 1.3 * progress());
        }
        if ((goldIn -= dt) <= 0) {
          spawn(true);
          goldIn = rand(...GOLD_EVERY);
        }
      } else if (state === 'ready' && flock.length < 4 && Math.random() < dt) spawn();
      for (let i = flock.length - 1; i >= 0; i--) {
        const c = flock[i];
        if (c.hit) {
          c.vy += 520 * dt;
          c.y += c.vy * dt;
          c.x += c.vx * 0.25 * dt;
          if (c.y > H) flock.splice(i, 1);
          continue;
        }
        // the golden one leaves a trail of sparkles
        if (c.look === 'gold' && Math.random() < dt * 40) {
          feathers.push({
            x: c.x + (c.vx > 0 ? 0 : SW * c.scale),
            y: c.y + rand(2, SH * c.scale - 2),
            vx: -c.vx * 0.05,
            vy: rand(-10, 10),
            sway: rand(0, Math.PI * 2),
            life: rand(0.3, 0.6),
            color: Math.random() < 0.5 ? '#ffd23f' : '#fff3b0',
          });
        }
        c.wave += dt * c.freq;
        c.flap += dt * (5 + 3 / c.scale);
        c.x += c.vx * dt;
        c.y = c.baseY + Math.sin(c.wave) * c.amp;
        if (c.x < -SW * c.scale - 4 || c.x > W + 4) flock.splice(i, 1);
      }
      if (state === 'play' && time <= 0) {
        time = 0;
        gameOver();
      }
    },

    draw(ctx) {
      ctx.save();
      if (shake > 0) ctx.translate(Math.round(rand(-1, 1)), Math.round(rand(-1, 1)));
      drawScene(ctx);
      for (const c of flock) drawChicken(ctx, c);
      for (const f of feathers) {
        ctx.fillStyle = f.color;
        ctx.fillRect(Math.round(f.x), Math.round(f.y), 2, 1);
      }
      drawForeground(ctx);
      ctx.restore();

      if (flashT > 0) {
        ctx.fillStyle = 'rgba(255, 243, 176, .18)';
        ctx.fillRect(0, 0, W, H);
      }
      if (shot) {
        const k = shot.t / 0.18;
        ctx.strokeStyle = `rgba(255, 210, 63, ${k})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(
          Math.round(shot.x) + 0.5,
          Math.round(shot.y) + 0.5,
          3 + (1 - k) * 6,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
        disc(ctx, shot.x, shot.y, 1, '#fff3b0');
      }
      // popups stay on the screen, also for chickens shot right at the edge
      for (const p of popups)
        text(ctx, p.text, clamp(p.x, 22, W - 22), p.y, { size: 8, color: p.color });
      drawHud(ctx);

      if (state === 'ready') {
        ctx.fillStyle = 'rgba(13, 8, 32, .7)';
        ctx.fillRect(0, 96, W, 120);
        text(ctx, t('arcade.chickens.name'), W / 2, 116, { size: 12, color: '#ffd23f' });
        textBlock(ctx, t('arcade.chickens.help'), W / 2, 156, { size: 8 });
        if (Math.floor(clock * 2) % 2 === 0)
          text(ctx, `▶ ${t('arcade.chickens.start')}`, W / 2, 198, { size: 8, color: '#3ee0d0' });
      }
      if (state === 'over') {
        ctx.fillStyle = 'rgba(13, 8, 32, .75)';
        ctx.fillRect(0, 96, W, 124);
        text(ctx, t('arcade.chickens.timeUp'), W / 2, 116, { size: 12, color: '#ff4057' });
        text(ctx, String(score), W / 2, 142, { size: 16, color: '#ffd23f' });
        text(ctx, t('arcade.chickens.hits', { hits, shots }), W / 2, 164, { size: 8 });
        if (record) text(ctx, t('arcade.newRecord'), W / 2, 182, { size: 8, color: '#3ee0d0' });
        if (overT > 0.9) text(ctx, `▶ ${t('arcade.again')}`, W / 2, 204, { size: 8 });
      }
    },

    down(x, y) {
      if (state === 'ready') return start();
      if (state === 'over') {
        if (overT >= 0.9) start();
        return;
      }
      if (y >= AMMO_Y) reload();
      else fire(x, y);
    },
    key(key, down) {
      if (!down) return;
      if (state !== 'play') {
        if (key === ' ' || key === 'Enter') {
          if (state === 'ready' || overT >= 0.9) start();
        }
        return;
      }
      if (key === 'r' || key === 'R' || key === ' ') reload();
    },
    leave() {
      // a run that is cut short still counts
      if (state === 'play' && score > hooks.best()) hooks.report(score);
    },
  };

  function drawChicken(ctx: CanvasRenderingContext2D, c: Chicken) {
    const img = sprite(c.look, c.hit ? 1 : Math.floor(c.flap) % 2);
    const w = (SW + 2) * c.scale;
    const h = (SH + 2) * c.scale;
    ctx.save();
    ctx.translate(Math.round(c.x + w / 2), Math.round(c.y + h / 2));
    if (c.vx < 0) ctx.scale(-1, 1);
    // shot: upside down, legs in the air
    if (c.hit) ctx.scale(1, -1);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    if (c.hit) {
      // crossed-out eye
      ctx.fillStyle = PALETTES[c.look].k;
      const ex = -w / 2 + 11 * c.scale;
      const ey = -h / 2 + 3 * c.scale;
      ctx.fillRect(ex - c.scale, ey - c.scale, c.scale, c.scale);
      ctx.fillRect(ex + c.scale, ey - c.scale, c.scale, c.scale);
      ctx.fillRect(ex - c.scale, ey + c.scale, c.scale, c.scale);
      ctx.fillRect(ex + c.scale, ey + c.scale, c.scale, c.scale);
    }
    ctx.restore();
  }

  function drawScene(ctx: CanvasRenderingContext2D) {
    // night sky in bands
    const bands = ['#160d33', '#1c1240', '#241645', '#2e1b52', '#3a1f5c'];
    bands.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(0, i * 48, W, 48);
    });
    for (const s of stars) {
      ctx.fillStyle = Math.sin(clock * 2 + s.tw) > 0.6 ? '#f4f0ff' : '#8a7cc0';
      ctx.fillRect(s.x, s.y, 1, 1);
    }
    // moon with craters
    disc(ctx, 138, 42, 15, '#fff3b0');
    disc(ctx, 133, 38, 3, '#efdc8a');
    disc(ctx, 143, 48, 2, '#efdc8a');
    // far hills
    ctx.fillStyle = '#2b1d55';
    for (let x = 0; x < W; x += 2) {
      const y = 218 - Math.round(10 + Math.sin(x / 23) * 8 + Math.sin(x / 9) * 2);
      ctx.fillRect(x, y, 2, H - y);
    }
    // barn with a lit window and a silo
    ctx.fillStyle = '#1a1036';
    ctx.fillRect(20, 196, 40, 34);
    for (let i = 0; i < 12; i++) ctx.fillRect(20 + i * 2 - 2, 196 - i, 44 - i * 4, 1);
    ctx.fillRect(62, 184, 12, 46);
    disc(ctx, 68, 184, 6, '#1a1036');
    ctx.fillStyle = '#ff4f9a';
    ctx.fillRect(36, 202, 8, 6);
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(38, 214, 4, 16);
    // near hill with grass
    ctx.fillStyle = '#1f5a3a';
    for (let x = 0; x < W; x += 2) {
      const y = 232 - Math.round(4 + Math.sin(x / 31 + 1) * 5);
      ctx.fillRect(x, y, 2, H - y);
    }
  }

  function drawForeground(ctx: CanvasRenderingContext2D) {
    // fence
    ctx.fillStyle = '#7a4a2a';
    ctx.fillRect(0, 250, W, 3);
    ctx.fillRect(0, 262, W, 3);
    for (let x = 6; x < W; x += 22) {
      ctx.fillRect(x, 244, 5, 30);
      ctx.fillStyle = '#a0683e';
      ctx.fillRect(x, 244, 5, 2);
      ctx.fillStyle = '#7a4a2a';
    }
    // grass in front
    ctx.fillStyle = '#2f7a46';
    ctx.fillRect(0, 272, W, H - 272);
    ctx.fillStyle = '#3e9a58';
    for (let x = 0; x < W; x += 5) ctx.fillRect(x, 270 - ((x * 7) % 4), 1, 4);
  }

  function drawHud(ctx: CanvasRenderingContext2D) {
    // time bar at the top
    const left = state === 'play' ? time / TIME : state === 'over' ? 0 : 1;
    ctx.fillStyle = 'rgba(13, 8, 32, .6)';
    ctx.fillRect(6, 6, W - 12, 6);
    ctx.fillStyle = left < 0.2 ? '#ff4057' : '#3ee0d0';
    ctx.fillRect(7, 7, Math.round((W - 14) * left), 4);
    if (state === 'play')
      text(ctx, String(Math.ceil(time)), W / 2, 22, {
        size: 8,
        color: time < 10 ? '#ff4057' : '#f4f0ff',
      });

    // shells at the bottom (tap to reload)
    ctx.fillStyle = 'rgba(13, 8, 32, .55)';
    ctx.fillRect(0, AMMO_Y, W, H - AMMO_Y);
    const filling = reloading > 0 ? Math.floor((1 - reloading / RELOAD) * SHELLS) : shells;
    for (let i = 0; i < SHELLS; i++) {
      const x = 12 + i * 12;
      const full = i < filling;
      ctx.fillStyle = full ? '#ff4057' : '#3e2d72';
      ctx.fillRect(x, AMMO_Y + 8, 6, 10);
      ctx.fillStyle = full ? '#ffd23f' : '#2e2157';
      ctx.fillRect(x, AMMO_Y + 18, 6, 4);
    }
    drawReloadButton(ctx);
  }

  /** a big red arcade button – it pulses when the gun is empty */
  function drawReloadButton(ctx: CanvasRenderingContext2D) {
    const empty = state === 'play' && shells === 0 && reloading === 0;
    const pulse = empty && Math.floor(clock * 4) % 2 === 0;
    const pressed = pressT > 0;
    const { x, w, h } = BTN;
    const y = BTN.y + (pressed ? 2 : 0);
    // the button's edge below it
    if (!pressed) {
      ctx.fillStyle = '#5a0f1f';
      ctx.fillRect(x + 1, BTN.y + 3, w - 2, h);
    }
    // outline with rounded corners
    ctx.fillStyle = pulse ? '#fff3b0' : '#0d0820';
    ctx.fillRect(x + 1, y, w - 2, h);
    ctx.fillRect(x, y + 1, w, h - 2);
    // body with a highlight
    ctx.fillStyle = pulse ? '#ff6a7e' : state === 'play' && shells < SHELLS ? '#ff4057' : '#b8324a';
    ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
    ctx.fillStyle = 'rgba(255, 255, 255, .25)';
    ctx.fillRect(x + 2, y + 2, w - 4, 2);
    // reloading: a bar fills up along the bottom of the button
    if (reloading > 0) {
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(x + 2, y + h - 5, Math.round((w - 4) * (1 - reloading / RELOAD)), 3);
    }
    text(ctx, t('arcade.chickens.reloadShort'), x + w / 2, y + h / 2 - 1, {
      size: 8,
      color: '#fff3b0',
    });
  }
}
