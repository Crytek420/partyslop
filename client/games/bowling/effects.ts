/**
 * The 10 pixel celebrations of Bowling (strike, double, turkey, hambone, spare, split converted,
 * split, gutter, miss, nine), drawn into the low-resolution stage. Each one returns a step
 * function `(t) => alive` (t = seconds since the start).
 */
import { Container, Graphics, Text } from '/vendor/pixi.mjs';
import type { BowlingEffect } from '/shared/games/bowling.js';

export const W = 480;
export const H = 270;

export const NEON = {
  pink: 0xff3fa4,
  cyan: 0x3ef2ff,
  yellow: 0xffe14d,
  purple: 0xa45cff,
  green: 0x5dff7a,
  orange: 0xff8a3d,
  red: 0xff3b4f,
  white: 0xffffff,
  ink: 0x120726,
};
const RAINBOW = [NEON.pink, NEON.orange, NEON.yellow, NEON.green, NEON.cyan, NEON.purple];

export type Step = (t: number) => boolean;

/** Pixel text (Press Start 2P) with a hard shadow – the neon look. */
export function pixelText(
  s: string,
  size: number,
  color: number,
  shadow: number = NEON.ink,
): Container {
  const c = new Container();
  const style = {
    fontFamily: 'PressStart',
    fontSize: size,
    fill: shadow,
    align: 'center' as const,
  };
  const back = new Text({ text: s, style, resolution: 1 });
  const front = new Text({ text: s, style: { ...style, fill: color }, resolution: 1 });
  for (const tx of [back, front]) {
    tx.anchor.set(0.5);
    tx.roundPixels = true;
  }
  back.position.set(Math.max(1, size / 8), Math.max(1, size / 8));
  c.addChild(back, front);
  return c;
}

/** One Text per letter (for waves, drips and splits). */
function letters(
  s: string,
  size: number,
  color: number,
): { c: Container; parts: Container[]; width: number } {
  const c = new Container();
  const step = size;
  const parts = [...s].map((ch, i) => {
    const p = pixelText(ch, size, color);
    p.x = (i - (s.length - 1) / 2) * step;
    c.addChild(p);
    return p;
  });
  return { c, parts, width: s.length * step };
}

const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

interface Particle {
  g: Graphics;
  vx: number;
  vy: number;
  life: number;
  spin: number;
}

function particles(
  layer: Container,
  n: number,
  x: number,
  y: number,
  colors: number[],
  { speed = 160, size = 3, gravity = 260, pins = false } = {},
) {
  const ps: Particle[] = [];
  for (let i = 0; i < n; i++) {
    const g = new Graphics();
    const col = colors[i % colors.length];
    if (pins) {
      g.rect(-1, -4, 3, 8).fill(NEON.white).rect(-1, -2, 3, 1).fill(NEON.red);
    } else g.rect(-size / 2, -size / 2, size, size).fill(col);
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.4 + Math.random() * 0.8);
    g.position.set(x, y);
    layer.addChild(g);
    ps.push({
      g,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - speed * 0.4,
      life: 1 + Math.random(),
      spin: (Math.random() - 0.5) * 12,
    });
  }
  let last = 0;
  return (t: number) => {
    const dt = Math.min(0.05, t - last);
    last = t;
    for (const p of ps) {
      p.vy += gravity * dt;
      p.g.x += p.vx * dt;
      p.g.y += p.vy * dt;
      p.g.rotation += p.spin * dt;
      p.g.alpha = Math.max(0, 1 - t / (p.life * 1.6));
    }
  };
}

/** Rays turning behind a title. */
function rays(layer: Container, x: number, y: number, colors: number[], n = 16) {
  const g = new Graphics();
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = a0 + Math.PI / n;
    g.poly([
      0,
      0,
      Math.cos(a0) * 400,
      Math.sin(a0) * 400,
      Math.cos(a1) * 400,
      Math.sin(a1) * 400,
    ]).fill({ color: colors[i % colors.length], alpha: 0.35 });
  }
  g.position.set(x, y);
  layer.addChild(g);
  return g;
}

/** A pixel bowling pin (for "so close"). */
function bigPin(scale: number): Graphics {
  const g = new Graphics();
  const px = (x: number, y: number, w: number, h: number, c: number) =>
    g.rect(x * scale, y * scale, w * scale, h * scale).fill(c);
  // outline, body, stripes, highlight
  px(-3, -16, 6, 2, NEON.ink);
  px(-2, -17, 4, 1, NEON.ink);
  px(-2, -16, 4, 5, NEON.white);
  px(-1, -11, 2, 3, NEON.white);
  px(-3, -8, 6, 1, NEON.white);
  px(-4, -7, 8, 7, NEON.white);
  px(-1, -11, 2, 1, NEON.red);
  px(-1, -10, 2, 1, NEON.red);
  px(-3, -1, 6, 1, 0xc9c9d9);
  px(-3, -6, 1, 4, 0xe6f8ff);
  return g;
}

/** Turkey made of pixels. */
function turkey(): Graphics {
  const g = new Graphics();
  const p = (x: number, y: number, w: number, h: number, c: number) =>
    g.rect(x * 3, y * 3, w * 3, h * 3).fill(c);
  // tail feathers
  [NEON.red, NEON.orange, NEON.yellow, NEON.green, NEON.cyan].forEach((c, i) =>
    p(-8 + i * 2, -14 + Math.abs(i - 2), 2, 8, c),
  );
  p(-6, -8, 10, 8, 0x8a4b2a); // body
  p(3, -12, 4, 5, 0x8a4b2a); // neck/head
  p(6, -10, 2, 1, NEON.yellow); // beak
  p(4, -11, 1, 1, NEON.ink); // eye
  p(5, -8, 1, 2, NEON.red); // wattle
  p(-3, 0, 1, 3, NEON.orange);
  p(1, 0, 1, 3, NEON.orange);
  return g;
}

function ham(s: number): Graphics {
  const g = new Graphics();
  const p = (x: number, y: number, w: number, h: number, c: number) =>
    g.rect(x * s, y * s, w * s, h * s).fill(c);
  p(-5, -4, 8, 8, 0xd2565a);
  p(-4, -3, 6, 6, 0xf08a8f);
  p(3, -1, 4, 2, 0xf3ead8);
  p(6, -2, 2, 4, 0xf3ead8);
  return g;
}

/** Starts an effect in `layer` (centered on the stage). */
export function playEffect(layer: Container, kind: BowlingEffect, label: string): Step {
  const cx = W / 2;
  const cy = H / 2 - 10;
  const root = new Container();
  layer.addChild(root);
  const done = (t: number, end: number) => {
    if (t < end) return true;
    root.destroy({ children: true });
    return false;
  };

  switch (kind) {
    case 'strike': {
      const r = rays(root, cx, cy, [NEON.yellow, NEON.pink]);
      const txt = pixelText(label, 32, NEON.yellow, NEON.pink);
      txt.position.set(cx, cy);
      root.addChild(txt);
      const ps = particles(root, 26, cx, cy, [], { pins: true, speed: 220 });
      return (t) => {
        r.rotation = t * 0.8;
        r.alpha = Math.min(1, t * 3) * (t > 2.4 ? Math.max(0, 1 - (t - 2.4) * 2) : 1);
        const s = t < 0.25 ? 3 - ease(t / 0.25) * 2 : 1 + Math.sin(t * 9) * 0.04;
        txt.scale.set(s);
        // screen shake at the impact
        root.x = t < 0.5 ? Math.round((Math.random() - 0.5) * 6 * (1 - t * 2)) : 0;
        ps(t);
        return done(t, 3);
      };
    }
    case 'double': {
      const a = pixelText('X', 48, NEON.cyan, NEON.purple);
      const b = pixelText('X', 48, NEON.pink, NEON.purple);
      const txt = pixelText(label, 28, NEON.white, NEON.cyan);
      txt.position.set(cx, cy + 50);
      root.addChild(a, b, txt);
      let ps: ((t: number) => void) | null = null;
      return (t) => {
        const k = ease(t / 0.45);
        a.position.set(-60 + (cx - 28 + 60) * k, cy - 20);
        b.position.set(W + 60 - (W + 60 - cx - 28) * k, cy - 20);
        if (t > 0.45 && !ps)
          ps = particles(root, 30, cx, cy - 20, [NEON.cyan, NEON.pink, NEON.white], { speed: 200 });
        ps?.(t - 0.45);
        txt.alpha = t > 0.45 ? 1 : 0;
        txt.scale.set(t > 0.45 ? 1 + Math.max(0, 0.6 - (t - 0.45) * 3) : 1);
        return done(t, 3);
      };
    }
    case 'turkey': {
      const tk = turkey();
      tk.position.set(-60, H - 50);
      const { c, parts } = letters(label, 24, NEON.orange);
      c.position.set(cx, cy - 10);
      root.addChild(c, tk);
      return (t) => {
        tk.x = -60 + t * 200;
        tk.y = H - 50 - Math.abs(Math.sin(t * 14)) * 8;
        tk.scale.x = 1;
        parts.forEach((p, i) => {
          p.y = Math.sin(t * 6 + i * 0.7) * 8;
          (p.children[1] as Text).style.fill = RAINBOW[(i + Math.floor(t * 8)) % RAINBOW.length];
        });
        return done(t, 3.2);
      };
    }
    case 'hambone': {
      const big = ham(6);
      big.position.set(cx, cy - 20);
      const { c, parts } = letters(label, 22, NEON.pink);
      c.position.set(cx, cy + 45);
      root.addChild(big, c);
      const rain = Array.from({ length: 14 }, (_, i) => {
        const g = ham(2);
        g.position.set((i / 14) * W + 10, -20 - Math.random() * 120);
        root.addChild(g);
        return { g, v: 90 + Math.random() * 80 };
      });
      let last = 0;
      return (t) => {
        const dt = t - last;
        last = t;
        big.rotation = t * 5;
        big.scale.set(t < 0.3 ? ease(t / 0.3) : 1);
        for (const r of rain) {
          r.g.y += r.v * dt;
          r.g.rotation += dt * 4;
        }
        parts.forEach((p, i) => {
          p.y = -Math.abs(Math.sin(t * 7 + i * 0.5)) * 10;
          (p.children[1] as Text).style.fill = RAINBOW[(i + Math.floor(t * 10)) % RAINBOW.length];
        });
        return done(t, 3.2);
      };
    }
    case 'spare': {
      const slash = new Graphics();
      root.addChild(slash);
      const txt = pixelText(label, 30, NEON.cyan, NEON.purple);
      root.addChild(txt);
      return (t) => {
        const k = ease(t / 0.4);
        slash.clear();
        // the "/" sweeps across, leaving a neon trail
        for (let i = 0; i < 6; i++) {
          const x = -80 + (W + 160) * Math.max(0, k - i * 0.04);
          slash
            .poly([x, H, x + 18, H, x + 118, 0, x + 100, 0])
            .fill({ color: i ? NEON.purple : NEON.cyan, alpha: i ? 0.5 - i * 0.07 : 0.9 });
        }
        slash.alpha = t > 2.2 ? Math.max(0, 1 - (t - 2.2) * 2) : 1;
        txt.position.set(-100 + (cx + 100) * ease((t - 0.2) / 0.4), cy + Math.sin(t * 5) * 2);
        return done(t, 2.8);
      };
    }
    case 'splitSpare': {
      const txt = pixelText(label, 20, NEON.green, NEON.purple);
      txt.position.set(cx, cy + 40);
      root.addChild(txt);
      const rockets = [0, 1, 2, 3, 4].map((i) => {
        const g = new Graphics().rect(-1, -3, 2, 6).fill(NEON.white);
        g.position.set(70 + i * 85, H + 10);
        root.addChild(g);
        return {
          g,
          at: i * 0.25,
          boom: null as ((t: number) => void) | null,
          x: 70 + i * 85,
          top: 40 + (i % 2) * 40,
        };
      });
      return (t) => {
        for (const r of rockets) {
          const lt = t - r.at;
          if (lt < 0) continue;
          if (lt < 0.6) r.g.y = H + 10 - (H + 10 - r.top) * ease(lt / 0.6);
          else if (!r.boom) {
            r.g.visible = false;
            r.boom = particles(
              root,
              28,
              r.x,
              r.top,
              [RAINBOW[Math.floor(Math.random() * 6)], NEON.white],
              { speed: 120, gravity: 60, size: 2 },
            );
          }
          r.boom?.(lt - 0.6);
        }
        txt.scale.set(1 + Math.sin(t * 8) * 0.05);
        return done(t, 3.4);
      };
    }
    case 'split': {
      const half = Math.ceil(label.length / 2);
      const left = pixelText(label.slice(0, half), 30, NEON.yellow, NEON.red);
      const right = pixelText(label.slice(half), 30, NEON.yellow, NEON.red);
      const crack = new Graphics();
      root.addChild(crack, left, right);
      return (t) => {
        const gap = t < 0.5 ? 0 : ease((t - 0.5) / 0.8) * 70;
        left.position.set(cx - half * 15 - gap, cy + (t > 0.5 ? (t - 0.5) * 4 : 0));
        right.position.set(
          cx + (label.length - half) * 15 + gap,
          cy - (t > 0.5 ? (t - 0.5) * 4 : 0),
        );
        left.rotation = -gap / 600;
        right.rotation = gap / 600;
        crack.clear();
        if (t > 0.4) {
          const pts: number[] = [];
          for (let y = 0; y <= H; y += 18) pts.push(cx + ((y / 18) % 2) * 10 - 5, y);
          crack
            .poly(pts, false)
            .stroke({ width: 2, color: NEON.red, alpha: Math.min(1, (t - 0.4) * 4) });
        }
        return done(t, 3);
      };
    }
    case 'gutter': {
      const cloud = new Graphics();
      for (const [x, y, r] of [
        [-20, 0, 16],
        [0, -8, 20],
        [22, 0, 15],
        [0, 6, 16],
      ] as const)
        cloud.circle(x, y, r).fill(0x5a5f7a);
      cloud.position.set(cx, 50);
      const { c, parts } = letters(label, 26, NEON.cyan);
      c.position.set(cx, cy + 10);
      root.addChild(cloud, c);
      const drops = Array.from({ length: 24 }, () => {
        const g = new Graphics().rect(0, 0, 1, 4).fill(NEON.cyan);
        g.position.set(cx - 30 + Math.random() * 60, 60 + Math.random() * 40);
        root.addChild(g);
        return g;
      });
      let last = 0;
      return (t) => {
        const dt = t - last;
        last = t;
        for (const d of drops) {
          d.y += 160 * dt;
          if (d.y > H) d.y = 64;
        }
        // the letters drip down one after the other
        parts.forEach((p, i) => {
          const lt = t - 0.6 - i * 0.12;
          p.y = lt > 0 ? lt * lt * 60 : 0;
          p.alpha = lt > 1.4 ? Math.max(0, 1 - (lt - 1.4) * 2) : 1;
        });
        return done(t, 3);
      };
    }
    case 'miss': {
      const txt = pixelText(label, 28, NEON.red, NEON.ink);
      txt.position.set(cx, cy);
      const x = new Graphics();
      x.poly([-30, -26, -22, -26, 30, 26, 22, 26])
        .fill(NEON.red)
        .poly([22, -26, 30, -26, -22, 26, -30, 26])
        .fill(NEON.red);
      x.position.set(cx, cy - 4);
      x.alpha = 0.5;
      const weed = new Graphics();
      for (let i = 0; i < 10; i++)
        weed
          .circle(Math.cos(i) * 6, Math.sin(i * 1.7) * 6, 4)
          .stroke({ width: 1, color: 0xc8a060 });
      weed.position.set(W + 20, H - 30);
      root.addChild(x, txt, weed);
      return (t) => {
        txt.x = cx + (t < 1 ? Math.sin(t * 40) * 8 * (1 - t) : 0);
        x.visible = Math.floor(t * 4) % 2 === 0;
        weed.x = W + 20 - t * 170;
        weed.y = H - 30 - Math.abs(Math.sin(t * 6)) * 12;
        weed.rotation = -t * 6;
        return done(t, 3);
      };
    }
    case 'nine': {
      const pin = bigPin(4);
      pin.position.set(cx, cy + 60);
      const txt = pixelText(label, 22, NEON.yellow, NEON.pink);
      txt.position.set(cx, 36);
      const sweat = [0, 1, 2].map((i) => {
        const g = new Graphics().circle(0, 0, 2).fill(NEON.cyan);
        root.addChild(g);
        return { g, i };
      });
      root.addChild(pin, txt);
      return (t) => {
        // the last pin wobbles … and stays up
        const amp = Math.max(0, 0.45 - t * 0.15);
        pin.rotation = Math.sin(t * 9) * amp;
        for (const s of sweat) {
          const lt = (t * 1.5 + s.i * 0.33) % 1;
          s.g.position.set(cx + 30 + s.i * 8, cy - 20 + lt * 30);
          s.g.alpha = 1 - lt;
        }
        txt.scale.set(1 + Math.max(0, 0.3 - t) * 2);
        return done(t, 3);
      };
    }
    default:
      root.destroy();
      return () => false;
  }
}
