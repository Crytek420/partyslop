/**
 * Pixel drawing – shared by the phone (drawing pad), the TV (live view) and the server
 * (validation). No DOM in here.
 *
 * A drawing is a list of operations on a W×H pixel canvas:
 *   { t: 'l', c, s, g, p: [x0, y0, x1, y1, …] }  line strip, color index c, brush size s, stroke group g
 *   { t: 'f', c, x, y, g }                        flood fill
 *   { t: 'u' }                                    undo the last stroke group
 *   { t: 'c' }                                    clear
 * Strokes are streamed in small chunks (several 'l' ops with the same g), so watchers see them live.
 */
export const DRAW_W = 192;
export const DRAW_H = 144;
export const SIZES = [1, 2, 4, 8];
export const PALETTE = [
  '#ffffff', '#000000', '#7f7f7f', '#c3c3c3', '#ff4057', '#ff9a3c', '#ffd23f', '#6fdc4a',
  '#1f8f3a', '#3ee0d0', '#4a8cff', '#2a3ab8', '#b36bff', '#ff4f9a', '#8b5a2b', '#f2c79b',
];
export const MAX_POINTS = 400;
export const MAX_OPS = 6000;

export type LineOp = { t: 'l'; c: number; s: number; g: number; p: number[] };
export type FillOp = { t: 'f'; c: number; x: number; y: number; g: number };
export type DrawOp = LineOp | FillOp | { t: 'u' } | { t: 'c' };
/** Ops that stay in the drawing (undo and clear only change the list). */
export type PaintOp = LineOp | FillOp;

const int = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null);

/** Returns a clean copy of an op, or null if it is invalid. */
export function sanitizeOp(op: any): DrawOp | null {
  if (!op || typeof op !== 'object') return null;
  if (op.t === 'u' || op.t === 'c') return { t: op.t };
  const c = int(op.c, 0, PALETTE.length - 1);
  const g = int(op.g, 0, 1e9);
  if (c === null || g === null) return null;
  if (op.t === 'f') {
    const x = int(op.x, 0, DRAW_W - 1);
    const y = int(op.y, 0, DRAW_H - 1);
    return x === null || y === null ? null : { t: 'f', c, x, y, g };
  }
  if (op.t === 'l') {
    const s = SIZES.includes(op.s) ? op.s : null;
    if (s === null || !Array.isArray(op.p) || op.p.length < 2 || op.p.length % 2 || op.p.length > MAX_POINTS * 2) return null;
    const p: number[] = [];
    for (let i = 0; i < op.p.length; i += 2) {
      const x = int(op.p[i], -16, DRAW_W + 16);
      const y = int(op.p[i + 1], -16, DRAW_H + 16);
      if (x === null || y === null) return null;
      p.push(x, y);
    }
    return { t: 'l', c, s, g, p };
  }
  return null;
}

/** Applies an op to a list of drawing ops (handles undo/clear). Returns the list. */
export function pushOp(list: PaintOp[], op: DrawOp): PaintOp[] {
  if (op.t === 'c') list.length = 0;
  else if (op.t === 'u') {
    const g = list.length ? list[list.length - 1].g : null;
    while (list.length && list[list.length - 1].g === g) list.pop();
  } else if (list.length < MAX_OPS) list.push(op);
  return list;
}

/** Calls plot(x, y) for every pixel of the line (Bresenham). */
export function linePixels(x0: number, y0: number, x1: number, y1: number, plot: (x: number, y: number) => void) {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    plot(x0, y0);
    if (x0 === x1 && y0 === y1) return;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
