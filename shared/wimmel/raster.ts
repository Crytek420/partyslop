/**
 * Wimmelbild: a tiny RGBA pixel buffer with the drawing primitives the scenes are painted with.
 * Pure TypeScript (no canvas), so the server renders the scene PNG with it (sharp encodes the
 * buffer) and the browser can paint the poster sprite and the preview fixtures the same way.
 */

/** 0xRRGGBB */
export type Color = number;

export class Raster {
  w: number;
  h: number;
  data: Uint8ClampedArray;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }

  clone(): Raster {
    const r = new Raster(this.w, this.h);
    r.data.set(this.data);
    return r;
  }

  /** One opaque pixel (outside: ignored). */
  px(x: number, y: number, c: Color) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.data[i] = c >> 16;
    this.data[i + 1] = (c >> 8) & 255;
    this.data[i + 2] = c & 255;
    this.data[i + 3] = 255;
  }

  /** Blends `c` over the pixel with opacity `a` (0..1) – shadows, water shine, snow on roofs. */
  blend(x: number, y: number, c: Color, a: number) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    const d = this.data;
    d[i] += ((c >> 16) - d[i]) * a;
    d[i + 1] += (((c >> 8) & 255) - d[i + 1]) * a;
    d[i + 2] += ((c & 255) - d[i + 2]) * a;
    d[i + 3] = Math.max(d[i + 3], Math.round(a * 255));
  }

  rect(x: number, y: number, w: number, h: number, c: Color) {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.w, Math.floor(x + w));
    const y1 = Math.min(this.h, Math.floor(y + h));
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.px(xx, yy, c);
  }

  /** A translucent rectangle (shadows). */
  shade(x: number, y: number, w: number, h: number, c: Color, a: number) {
    for (let yy = Math.floor(y); yy < y + h; yy++)
      for (let xx = Math.floor(x); xx < x + w; xx++) this.blend(xx, yy, c, a);
  }

  /** Filled ellipse around (cx, cy), pixel centres inside. */
  ellipse(cx: number, cy: number, rx: number, ry: number, c: Color) {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
      const t = (y + 0.5 - cy) / ry;
      if (t * t > 1) continue;
      const hw = rx * Math.sqrt(1 - t * t);
      for (let x = Math.ceil(cx - hw - 0.5); x + 0.5 <= cx + hw; x++) this.px(x, y, c);
    }
  }

  disk(cx: number, cy: number, r: number, c: Color) {
    this.ellipse(cx, cy, r, r, c);
  }

  /** A line `t` pixels thick. */
  line(x0: number, y0: number, x1: number, y1: number, c: Color, t = 1) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++)
      this.rect(
        Math.round(x0 + ((x1 - x0) * i) / n),
        Math.round(y0 + ((y1 - y0) * i) / n),
        t,
        t,
        c,
      );
  }

  /** Filled triangle (roofs, flags, tents). */
  tri(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, c: Color) {
    this.poly(
      [
        [ax, ay],
        [bx, by],
        [cx, cy],
      ],
      c,
    );
  }

  /** Filled polygon (even-odd, pixel centres). */
  poly(pts: [number, number][], c: Color) {
    const ys = pts.map((p) => p[1]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
      const cy = y + 0.5;
      const xs: number[] = [];
      pts.forEach(([ax, ay], i) => {
        const [bx, by] = pts[(i + 1) % pts.length];
        if ((ay <= cy && by > cy) || (by <= cy && ay > cy))
          xs.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
      });
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2)
        for (let x = Math.ceil(xs[i] - 0.5); x + 0.5 <= xs[i + 1]; x++) this.px(x, y, c);
    }
  }

  /**
   * Copies the non-transparent pixels of `src` to (x, y). `flip` mirrors it left ↔ right, `rotate`
   * turns it a quarter clockwise, `clip` only paints inside that box (people in windows).
   */
  blit(
    src: Raster,
    x: number,
    y: number,
    {
      flip = false,
      rotate = false,
      clip,
    }: {
      flip?: boolean;
      rotate?: boolean;
      clip?: { x: number; y: number; w: number; h: number };
    } = {},
  ) {
    const s = src.data;
    for (let sy = 0; sy < src.h; sy++) {
      for (let sx = 0; sx < src.w; sx++) {
        const i = (sy * src.w + sx) * 4;
        if (!s[i + 3]) continue;
        const fx = flip ? src.w - 1 - sx : sx;
        // rotate: a quarter turn clockwise (lying people: the head ends up on the right)
        const dx = rotate ? src.h - 1 - sy : fx;
        const dy = rotate ? fx : sy;
        if (
          clip &&
          (x + dx < clip.x ||
            y + dy < clip.y ||
            x + dx >= clip.x + clip.w ||
            y + dy >= clip.y + clip.h)
        )
          continue;
        if (s[i + 3] === 255) this.px(x + dx, y + dy, (s[i] << 16) | (s[i + 1] << 8) | s[i + 2]);
        else this.blend(x + dx, y + dy, (s[i] << 16) | (s[i + 1] << 8) | s[i + 2], s[i + 3] / 255);
      }
    }
  }

  /** The colour at (x, y) (transparent and outside: -1). */
  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return -1;
    const i = (y * this.w + x) * 4;
    return this.data[i + 3]
      ? (this.data[i] << 16) | (this.data[i + 1] << 8) | this.data[i + 2]
      : -1;
  }
}

/** Seeded random numbers (mulberry32): the same seed paints the same scene. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random helpers around one generator. */
export interface Rnd {
  (): number;
  int(a: number, b: number): number;
  pick<T>(arr: readonly T[]): T;
  chance(p: number): boolean;
}

export function rnd(seed: number): Rnd {
  const r = rng(seed) as Rnd;
  r.int = (a, b) => a + Math.floor(r() * (b - a + 1));
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  r.chance = (p) => r() < p;
  return r;
}

/** A string → a stable seed (the fixed base maps). */
export function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Lighter (f > 0) or darker (f < 0) version of a colour. */
export function tint(c: Color, f: number): Color {
  const ch = (v: number) =>
    Math.max(0, Math.min(255, Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f))));
  return (ch(c >> 16) << 16) | (ch((c >> 8) & 255) << 8) | ch(c & 255);
}
