/**
 * The tiny engine behind the arcade minigames: a low-res canvas (W×H logical pixels, scaled up
 * pixelated to fit the screen), a frame loop that pauses while the page is hidden, and pointer /
 * keyboard input in logical coordinates.
 */
import { h } from '../../common/dom.js';

export const W = 180;
export const H = 320;

export interface ArcadeHooks {
  /** a run produced a score worth reporting (new personal best or the end of a run) */
  report(score: number): void;
  /** the best score known so far */
  best(): number;
  /** short buzz on the phone */
  vibrate(p: number | number[]): void;
}

export interface MiniGame {
  /** the current score (shown in the top bar) */
  score(): number;
  update(dt: number): void;
  draw(ctx: CanvasRenderingContext2D): void;
  down?(x: number, y: number, id: number): void;
  move?(x: number, y: number, id: number): void;
  up?(x: number, y: number, id: number): void;
  key?(key: string, down: boolean): void;
  /** the arcade closes: a running run may still be reported */
  leave?(): void;
}

export interface Stage {
  el: HTMLElement;
  destroy(): void;
}

/** Mounts a game on a fresh canvas; `onScore` is called whenever the shown score changes. */
export function runGame(game: MiniGame, onScore: (n: number) => void): Stage {
  const canvas = h('canvas.arcade-canvas', { width: W, height: H });
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const el = h('div.arcade-stage', canvas);

  const fit = () => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const s = Math.min(r.width / W, r.height / H);
    canvas.style.width = `${Math.floor(W * s)}px`;
    canvas.style.height = `${Math.floor(H * s)}px`;
  };
  const ro = new ResizeObserver(fit);
  ro.observe(el);

  const pos = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    game.down?.(...pos(e), e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => game.move?.(...pos(e), e.pointerId));
  const up = (e: PointerEvent) => game.up?.(...pos(e), e.pointerId);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  const onKey = (e: KeyboardEvent) => {
    if (!game.key || e.repeat) return;
    game.key(e.key, e.type === 'keydown');
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);

  let raf = 0;
  let last = 0;
  let shown = -1;
  const frame = (ts: number) => {
    raf = requestAnimationFrame(frame);
    // long gaps (tab in the background, phone locked) don't make the game jump ahead
    const dt = last ? Math.min((ts - last) / 1000, 1 / 30) : 0;
    last = ts;
    game.update(dt);
    game.draw(ctx);
    const s = game.score();
    if (s !== shown) onScore((shown = s));
  };
  raf = requestAnimationFrame(frame);
  const onVis = () => {
    cancelAnimationFrame(raf);
    last = 0;
    if (document.visibilityState === 'visible') raf = requestAnimationFrame(frame);
  };
  document.addEventListener('visibilitychange', onVis);

  return {
    el,
    destroy() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      document.removeEventListener('visibilitychange', onVis);
      game.leave?.();
    },
  };
}

// ------------------------------------------------------------------ drawing helpers

export const font = (px = 8) => `${px}px PressStart, monospace`;

/** Centered pixel text with a hard drop shadow. */
export function text(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  { size = 8, color = '#f4f0ff', shadow = '#0d0820' } = {},
) {
  ctx.font = font(size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = shadow;
  ctx.fillText(s, Math.round(x) + 1, Math.round(y) + 1);
  ctx.fillStyle = color;
  ctx.fillText(s, Math.round(x), Math.round(y));
}

/** Long text broken into lines that fit the canvas. */
export function textBlock(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  opts: { size?: number; color?: string; width?: number } = {},
) {
  const size = opts.size ?? 8;
  ctx.font = font(size);
  const lines: string[] = [];
  let cur = '';
  for (const word of s.split(/\s+/)) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && ctx.measureText(next).width > (opts.width ?? W - 16)) {
      lines.push(cur);
      cur = word;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  lines.forEach((l, i) => text(ctx, l, x, y + (i - (lines.length - 1) / 2) * (size + 4), opts));
}

export function disc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(Math.round(x), Math.round(y), r, 0, Math.PI * 2);
  ctx.fill();
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
