/**
 * Low-poly geometry for PixiJS 3D: collect triangles with flat normals and vertex colours, then
 * turn them into one Geometry3D (one draw call for a whole static scene).
 *
 * Axes: x right, y up, z towards the viewer at yaw 0 … in the games: map x → x, map y → z.
 */
import { Geometry3D } from './pixi3d.js';

export type RGB = [number, number, number];

/** 0xrrggbb → [r, g, b] in 0…1 */
export const rgbOf = (n: number): RGB => [
  ((n >> 16) & 255) / 255,
  ((n >> 8) & 255) / 255,
  (n & 255) / 255,
];
/** darker (k < 1) or lighter (k > 1) */
export const shade = (c: RGB, k: number): RGB => [
  Math.min(1, c[0] * k),
  Math.min(1, c[1] * k),
  Math.min(1, c[2] * k),
];

/** Collects triangles with normals and colours, then becomes one Geometry3D. */
export class Geo {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  idx: number[] = [];

  get count() {
    return this.pos.length / 3;
  }

  vert(x: number, y: number, z: number, n: number[], c: RGB, u = 0, v = 0) {
    this.pos.push(x, y, z);
    this.nor.push(n[0], n[1], n[2]);
    this.col.push(c[0], c[1], c[2], 1);
    this.uv.push(u, v);
    return this.count - 1;
  }

  /** A flat polygon (convex, counter-clockwise seen from the front), normal from its first corners. */
  poly(pts: number[][], c: RGB) {
    const [a, b, d] = pts;
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2];
    const vx = d[0] - a[0],
      vy = d[1] - a[1],
      vz = d[2] - a[2];
    let nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const i0 = this.count;
    for (const p of pts) this.vert(p[0], p[1], p[2], [nx, ny, nz], c);
    for (let i = 1; i < pts.length - 1; i++) this.idx.push(i0, i0 + i, i0 + i + 1);
  }

  /** An axis-aligned box (no bottom); the sides are shaded a little differently. */
  box(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    side: RGB,
    top: RGB = side,
  ) {
    this.poly(
      [
        [x0, y1, z0],
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
      ],
      top,
    );
    this.poly(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      side,
    ); // +z
    this.poly(
      [
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z0],
        [x1, y1, z0],
      ],
      shade(side, 0.92),
    ); // -z
    this.poly(
      [
        [x1, y0, z1],
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
      ],
      shade(side, 0.85),
    ); // +x
    this.poly(
      [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
      ],
      shade(side, 0.8),
    ); // -x
  }

  /** An upright cone or truncated cone (closed bottom optional), lit from one side by its colours. */
  cone(
    x: number,
    y: number,
    z: number,
    rBottom: number,
    rTop: number,
    h: number,
    sides: number,
    c: RGB,
    phase = 0,
    bottom = false,
  ) {
    for (let i = 0; i < sides; i++) {
      const a0 = phase + (i / sides) * Math.PI * 2,
        a1 = phase + ((i + 1) / sides) * Math.PI * 2;
      const k = 0.78 + 0.22 * Math.cos(a0 - 2.2);
      const p = (a: number, r: number, yy: number) => [
        x + Math.cos(a) * r,
        yy,
        z + Math.sin(a) * r,
      ];
      if (rTop <= 0.001)
        this.poly([p(a0, rBottom, y), [x, y + h, z], p(a1, rBottom, y)], shade(c, k));
      else
        this.poly(
          [p(a0, rBottom, y), p(a0, rTop, y + h), p(a1, rTop, y + h), p(a1, rBottom, y)],
          shade(c, k),
        );
    }
    if (bottom)
      this.poly(
        Array.from({ length: sides }, (_, i) => [
          x + Math.cos(phase + (i / sides) * Math.PI * 2) * rBottom,
          y,
          z + Math.sin(phase + (i / sides) * Math.PI * 2) * rBottom,
        ]),
        shade(c, 0.5),
      );
  }

  /** A tube along +z from 0 to 1 (scale z for the length), with a coloured cap at the far end. */
  tube(r: number, sides: number, c: RGB, cap?: RGB) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2,
        a1 = ((i + 1) / sides) * Math.PI * 2;
      this.poly(
        [
          [Math.cos(a0) * r, Math.sin(a0) * r, 0],
          [Math.cos(a1) * r, Math.sin(a1) * r, 0],
          [Math.cos(a1) * r, Math.sin(a1) * r, 1],
          [Math.cos(a0) * r, Math.sin(a0) * r, 1],
        ],
        shade(c, 0.8 + 0.3 * Math.cos(a0 - 1)),
      );
    }
    if (cap)
      this.poly(
        Array.from({ length: sides }, (_, i) => [
          Math.cos((-i / sides) * Math.PI * 2) * r * 0.9,
          Math.sin((-i / sides) * Math.PI * 2) * r * 0.9,
          1.01,
        ]),
        cap,
      );
  }

  build(): Geometry3D {
    return new Geometry3D({
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.nor),
      colors: new Float32Array(this.col),
      uvs: new Float32Array(this.uv),
      indices: new Uint32Array(this.idx),
    });
  }
}

export interface HeightGrid {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** cell size (m), default 1 */
  step?: number;
  height(x: number, z: number): number;
  /** texture coordinates of a point (default: 0…1 over the grid) */
  uv?(x: number, z: number): [number, number];
}

/** A terrain mesh over a height function, with smooth normals and texture coordinates. */
export function heightGrid(o: HeightGrid): Geometry3D {
  const step = o.step ?? 1;
  const nx = Math.round((o.x1 - o.x0) / step) + 1,
    nz = Math.round((o.z1 - o.z0) / step) + 1;
  const pos = new Float32Array(nx * nz * 3);
  const uv = new Float32Array(nx * nz * 2);
  const nor = new Float32Array(nx * nz * 3);
  const uvOf =
    o.uv ?? ((x: number, z: number) => [(x - o.x0) / (o.x1 - o.x0), (z - o.z0) / (o.z1 - o.z0)]);
  const h = o.height;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = o.x0 + i * step,
        z = o.z0 + j * step;
      const k = j * nx + i;
      pos[k * 3] = x;
      pos[k * 3 + 1] = h(x, z);
      pos[k * 3 + 2] = z;
      const [u, v] = uvOf(x, z);
      uv[k * 2] = u;
      uv[k * 2 + 1] = v;
      const gx = h(x + step / 2, z) - h(x - step / 2, z),
        gz = h(x, z + step / 2) - h(x, z - step / 2);
      const l = Math.hypot(gx, step, gz);
      nor[k * 3] = -gx / l;
      nor[k * 3 + 1] = step / l;
      nor[k * 3 + 2] = -gz / l;
    }
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let n = 0;
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i,
        b = a + 1,
        c = a + nx,
        d = c + 1;
      idx.set([a, c, b, b, c, d], n);
      n += 6;
    }
  }
  return new Geometry3D({ positions: pos, uvs: uv, normals: nor, indices: idx });
}
