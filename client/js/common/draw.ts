import { h, clear } from './dom.js';
import { DRAW_W, DRAW_H, SIZES, PALETTE, pushOp, linePixels, type DrawOp, type LineOp, type PaintOp } from '/shared/draw-core.js';
import type { emojiImg as EmojiImg } from './pixel.js';

export { DRAW_W, DRAW_H, PALETTE };

const RGBA = PALETTE.map((hex) => {
  const n = parseInt(hex.slice(1), 16);
  // little endian ImageData: ABGR
  return ((255 << 24) | ((n & 0xff) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
});

/**
 * A pixel canvas that renders drawing ops (see shared/draw-core.ts). Used for live views and replays.
 * `cls` sets the CSS class, the canvas is scaled with CSS (pixelated).
 */
export class DrawBoard {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  img: ImageData;
  /** the pixels (one 32-bit ABGR value each) */
  px: Uint32Array;
  /** the drawing so far */
  ops: PaintOp[] = [];
  dirty = false;

  constructor({ cls = 'draw-canvas' }: { cls?: string } = {}) {
    this.canvas = h(`canvas.${cls}`, { width: DRAW_W, height: DRAW_H }) as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(DRAW_W, DRAW_H);
    this.px = new Uint32Array(this.img.data.buffer);
    this.reset();
  }

  reset() {
    this.px.fill(RGBA[0]);
    this.flush();
  }

  flush() {
    this.ctx.putImageData(this.img, 0, 0);
    this.dirty = false;
  }

  /** Schedules one repaint per frame. */
  paint() {
    if (this.dirty) return;
    this.dirty = true;
    requestAnimationFrame(() => this.flush());
  }

  dot(x: number, y: number, s: number, col: number) {
    const o = s >> 1;
    const x0 = Math.max(0, x - o);
    const y0 = Math.max(0, y - o);
    const x1 = Math.min(DRAW_W, x - o + s);
    const y1 = Math.min(DRAW_H, y - o + s);
    for (let yy = y0; yy < y1; yy++) this.px.fill(col, yy * DRAW_W + x0, yy * DRAW_W + Math.max(x0, x1));
  }

  fill(x: number, y: number, col: number) {
    const px = this.px;
    const target = px[y * DRAW_W + x];
    if (target === col) return;
    const stack = [x, y];
    while (stack.length) {
      const yy = stack.pop()!;
      let xx = stack.pop()!;
      let i = yy * DRAW_W + xx;
      while (xx > 0 && px[i - 1] === target) { xx--; i--; }
      let up = false;
      let down = false;
      for (; xx < DRAW_W && px[i] === target; xx++, i++) {
        px[i] = col;
        if (yy > 0) {
          const t = px[i - DRAW_W] === target;
          if (t && !up) stack.push(xx, yy - 1);
          up = t;
        }
        if (yy < DRAW_H - 1) {
          const t = px[i + DRAW_W] === target;
          if (t && !down) stack.push(xx, yy + 1);
          down = t;
        }
      }
    }
  }

  draw(op: DrawOp) {
    if (op.t === 'l') {
      const col = RGBA[op.c];
      const p = op.p;
      if (p.length === 2) this.dot(p[0], p[1], op.s, col);
      for (let i = 2; i < p.length; i += 2) linePixels(p[i - 2], p[i - 1], p[i], p[i + 1], (x, y) => this.dot(x, y, op.s, col));
    } else if (op.t === 'f') this.fill(op.x, op.y, RGBA[op.c]);
  }

  /** Applies one op (incl. undo/clear) and repaints. */
  apply(op: DrawOp) {
    if (op.t === 'u' || op.t === 'c') {
      pushOp(this.ops, op);
      this.replay(this.ops);
      return;
    }
    pushOp(this.ops, op);
    this.draw(op);
    this.paint();
  }

  /** Replaces the drawing with the given op list. */
  replay(ops: DrawOp[]) {
    this.ops = [];
    for (const op of ops) pushOp(this.ops, op);
    this.px.fill(RGBA[0]);
    for (const op of this.ops) this.draw(op);
    this.flush();
  }

  toDataURL() {
    return this.canvas.toDataURL('image/png');
  }
}

/**
 * Drawing pad for phones: board + palette, brush sizes, fill bucket, undo and clear.
 * Every change is reported with onOp(op); strokes are streamed in chunks every ~60 ms.
 */
export interface DrawPadOptions {
  onOp?: (op: DrawOp) => void;
  t?: (key: string) => string;
  emojiImg?: typeof EmojiImg | null;
  vibrate?: (ms: number) => void;
}

export interface DrawPad {
  el: HTMLElement;
  board: DrawBoard;
  ops(): PaintOp[];
  setEnabled(on: boolean): void;
  replay(ops: DrawOp[]): void;
  destroy(): void;
}

export function drawPad({ onOp = () => {}, t = (k) => k, emojiImg = null, vibrate = () => {} }: DrawPadOptions = {}): DrawPad {
  const board = new DrawBoard();
  const cv = board.canvas;
  let color = 1;
  let size = 2;
  let tool: 'pen' | 'fill' = 'pen';
  let group = 0;
  let enabled = true;
  /** the stroke being drawn: its points and how many of them were sent already */
  let stroke: { g: number; pts: number[]; sent: number } | null = null;
  let flushTimer: ReturnType<typeof setInterval> | undefined;

  const emit = (op: DrawOp) => {
    board.apply(op);
    onOp(op);
  };

  const pos = (e: PointerEvent): [number, number] => {
    const r = cv.getBoundingClientRect();
    return [Math.floor(((e.clientX - r.left) / r.width) * DRAW_W), Math.floor(((e.clientY - r.top) / r.height) * DRAW_H)];
  };

  function flushStroke(final = false) {
    if (!stroke) return;
    const { pts } = stroke;
    // each chunk repeats the last point of the previous one so the line stays connected
    const from = Math.max(0, stroke.sent - 2);
    if (pts.length - from >= 2 && (pts.length > stroke.sent || final)) {
      const p = pts.slice(from);
      if (p.length >= 2 && (stroke.sent === 0 || p.length > 2)) {
        const op: LineOp = { t: 'l', c: color, s: size, g: stroke.g, p };
        pushLocal(op);
        onOp(op);
      }
      stroke.sent = pts.length;
    }
  }
  const pushLocal = (op: DrawOp) => board.apply(op);

  cv.addEventListener('pointerdown', (e) => {
    if (!enabled) return;
    e.preventDefault();
    cv.setPointerCapture(e.pointerId);
    const [x, y] = pos(e);
    group++;
    if (tool === 'fill') {
      if (x >= 0 && y >= 0 && x < DRAW_W && y < DRAW_H) {
        vibrate(8);
        emit({ t: 'f', c: color, x, y, g: group });
      }
      return;
    }
    stroke = { g: group, pts: [x, y], sent: 0 };
    flushStroke();
    flushTimer = setInterval(() => flushStroke(), 60);
  });
  cv.addEventListener('pointermove', (e) => {
    if (!stroke) return;
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of events.length ? events : [e]) {
      const [x, y] = pos(ev);
      const n = stroke.pts.length;
      if (stroke.pts[n - 2] === x && stroke.pts[n - 1] === y) continue;
      stroke.pts.push(x, y);
    }
    // keep chunks small
    if (stroke.pts.length - stroke.sent > 300) flushStroke();
  });
  const end = () => {
    if (!stroke) return;
    clearInterval(flushTimer);
    flushStroke(true);
    stroke = null;
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);

  // ------------------------------------------------------------ tools
  const palette = h('div.draw-palette');
  const sizes = h('div.draw-row');
  const tools = h('div.draw-row');
  const icon = (e: string, fallback: string) => (emojiImg ? emojiImg(e, 20) : fallback);
  function drawTools() {
    clear(palette);
    PALETTE.forEach((c, i) => palette.append(h(`button.draw-swatch${i === color ? '.on' : ''}`, {
      style: { background: c },
      'aria-label': c,
      onclick: () => { color = i; vibrate(5); drawTools(); },
    })));
    clear(sizes);
    for (const s of SIZES) {
      sizes.append(h(`button.btn.ghost.small${s === size && tool === 'pen' ? '.on' : ''}`, {
        onclick: () => { size = s; tool = 'pen'; drawTools(); },
      }, h('span.draw-size', { style: { width: `${s * 2 + 2}px`, height: `${s * 2 + 2}px`, color: PALETTE[color] === '#ffffff' ? '#ddd' : PALETTE[color] } })));
    }
    sizes.append(h(`button.btn.ghost.small${tool === 'fill' ? '.on' : ''}`, { onclick: () => { tool = 'fill'; drawTools(); } }, icon('🪣', '▣')));
    clear(tools).append(
      h('button.btn.ghost.small', { onclick: () => { if (enabled) { vibrate(8); emit({ t: 'u' }); } } }, icon('↩️', '↶'), t('drawing.undo')),
      h('button.btn.red.small', { onclick: () => { if (enabled && board.ops.length) { vibrate(20); emit({ t: 'c' }); } } }, icon('🗑️', '✕'), t('drawing.clear')));
  }
  drawTools();

  const el = h('div.draw-pad', cv, h('div.draw-tools', palette, sizes, tools));
  return {
    el,
    board,
    ops: () => board.ops,
    setEnabled(on: boolean) {
      enabled = on;
      if (!on) end();
      el.classList.toggle('disabled', !on);
    },
    replay: (ops: DrawOp[]) => board.replay(ops),
    destroy: () => clearInterval(flushTimer),
  };
}
