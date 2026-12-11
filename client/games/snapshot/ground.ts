/**
 * The ground of Schnappschuss Spektakel as one texture (4 px per metre): height colours, hill
 * shading, contour lines, paths, water, gardens and the shadows of the firs. The TV map shows it from
 * above, the 3D forest of the phones lays it over the terrain mesh.
 */
import { heightAt, MAP_W, MAP_H, POND, type SnapMap } from '/shared/games/snapshot.js';

const Q = 4;

export const hex = (s: string) => parseInt(s.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
export const rgb = (n: number): [number, number, number] => [
  (n >> 16) & 255,
  (n >> 8) & 255,
  n & 255,
];
export const mix = (a: number, b: number, t: number) => {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  return (
    (Math.round(r1 + (r2 - r1) * t) << 16) |
    (Math.round(g1 + (g2 - g1) * t) << 8) |
    Math.round(b1 + (b2 - b1) * t)
  );
};
export const css = (n: number, a = 1) => `rgba(${rgb(n).join(',')},${a})`;

// ------------------------------------------------------------------ the ground

/** The ground as one texture: height colours, hill shading, contour lines, paths, water, gardens. */
export function groundCanvas(map: SnapMap): HTMLCanvasElement {
  const w = MAP_W * Q;
  const hgt = MAP_H * Q;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = hgt;
  const g = c.getContext('2d')!;
  const hs = new Float32Array((w + 1) * (hgt + 1));
  for (let y = 0; y <= hgt; y++)
    for (let x = 0; x <= w; x++) hs[y * (w + 1) + x] = heightAt(x / Q, y / Q, map.seed);
  const img = g.createImageData(w, hgt);
  const d = img.data;
  const low = 0x1d3a24,
    high = 0x5b8a3c;
  let seed = map.seed | 1;
  const rnd = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) | 0;
    return ((seed >>> 8) & 0xffff) / 0xffff;
  };
  for (let y = 0; y < hgt; y++) {
    for (let x = 0; x < w; x++) {
      const h0 = hs[y * (w + 1) + x];
      const hx = hs[y * (w + 1) + x + 1];
      const hy = hs[(y + 1) * (w + 1) + x];
      // light from the north-west
      const nx = (h0 - hx) * Q;
      const ny = (h0 - hy) * Q;
      const lit = Math.max(0.55, Math.min(1.35, 1 + (-nx - ny) * 0.22));
      const col = mix(low, high, Math.max(0, Math.min(1, (h0 + 2.5) / 11)));
      const contour =
        Math.floor(h0 / 1.25) !== Math.floor(hx / 1.25) ||
        Math.floor(h0 / 1.25) !== Math.floor(hy / 1.25);
      let [r, gg, b] = rgb(col);
      const k = lit * (contour ? 0.78 : 1) * (0.95 + rnd() * 0.1);
      r = Math.min(255, r * k);
      gg = Math.min(255, gg * k);
      b = Math.min(255, b * k);
      const i = (y * w + x) * 4;
      d[i] = r;
      d[i + 1] = gg;
      d[i + 2] = b;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  g.scale(Q, Q);

  // gardens and the lawn (on top, a bit see-through so the shading stays)
  for (const p of map.patches) {
    const pw = p.x1 - p.x0,
      ph = p.y1 - p.y0;
    if (p.kind === 'lawn') {
      g.fillStyle = css(0x6fae4c, 0.45);
      g.beginPath();
      g.ellipse((p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, pw / 2, ph / 2, 0, 0, Math.PI * 2);
      g.fill();
      // mowing stripes
      g.fillStyle = css(0x8cc864, 0.12);
      for (let x = p.x0; x < p.x1; x += 2) g.fillRect(x, p.y0 + 2, 1, ph - 4);
    } else if (p.kind === 'court') {
      g.fillStyle = css(0xcbb994, 0.9);
      g.fillRect(p.x0, p.y0, pw, ph);
    } else if (p.kind === 'flowers') {
      g.fillStyle = css(0x4f8f3a, 0.6);
      g.fillRect(p.x0, p.y0, pw, ph);
      const cols = [0xff5a7a, 0xffd23f, 0xffffff, 0xb36bff, 0xff8a3d];
      for (let y = p.y0 + 1; y < p.y1 - 0.5; y += 2) {
        for (let x = p.x0 + 0.5; x < p.x1 - 0.5; x += 0.75) {
          g.fillStyle = css(cols[Math.floor(rnd() * cols.length)], 0.95);
          g.fillRect(x + rnd() * 0.3, y + rnd() * 0.6, 0.5, 0.5);
        }
      }
    } else {
      // vegetable rows / beds: dark soil with green rows
      g.fillStyle = css(0x5a3e26, 0.9);
      g.fillRect(p.x0, p.y0, pw, ph);
      for (let y = p.y0 + 0.5; y < p.y1; y += 1.25) {
        g.fillStyle = css(p.kind === 'veg' ? 0x7fc04a : 0x9ad35a, 0.9);
        for (let x = p.x0 + 0.4; x < p.x1 - 0.3; x += 0.7) g.fillRect(x, y, 0.5, 0.5);
      }
    }
  }

  // paths: a dark edge, then the dirt
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const [wid, col] of [
    [2.6, css(0x4a3520, 0.8)],
    [2.0, css(0x8b6b45, 0.95)],
    [0.6, css(0xa88458, 0.6)],
  ] as const) {
    g.strokeStyle = col;
    g.lineWidth = wid;
    for (const p of map.paths) {
      g.beginPath();
      p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    }
  }
  // the creek and the pond
  for (const [wid, col] of [
    [1.8, css(0x1d4a6e)],
    [1.2, css(0x3a7bbf)],
    [0.4, css(0x8fd0f0, 0.8)],
  ] as const) {
    g.strokeStyle = col;
    g.lineWidth = wid;
    g.beginPath();
    map.creek.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  }
  g.fillStyle = css(0x1d4a6e);
  g.beginPath();
  g.ellipse(POND.x, POND.y, POND.r + 0.5, POND.r + 0.3, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = css(0x2f6fa8);
  g.beginPath();
  g.ellipse(POND.x, POND.y, POND.r, POND.r - 0.2, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = css(0x9fd8f5, 0.6);
  g.fillRect(POND.x - 2, POND.y - 2, 1.5, 0.3);
  g.fillRect(POND.x + 0.5, POND.y + 1, 2, 0.3);
  // water lilies
  g.fillStyle = css(0x5fae4c);
  for (const [lx, ly] of [
    [-1.8, 1.2],
    [1.6, -1.6],
    [0.4, 2.4],
  ])
    g.fillRect(POND.x + lx, POND.y + ly, 0.7, 0.6);

  // shadows of the trees (the forest floor gets darker in the thickets)
  for (const cc of map.circles) {
    if (cc.kind !== 'tree') continue;
    g.fillStyle = 'rgba(8, 20, 10, 0.35)';
    g.beginPath();
    g.ellipse(cc.x + 0.5, cc.y + 0.3, 1.5, 0.9, 0, 0, Math.PI * 2);
    g.fill();
    // needles on the ground
    g.fillStyle = 'rgba(70, 52, 30, 0.25)';
    g.fillRect(cc.x - 1.2, cc.y - 0.2, 2.4, 0.8);
  }
  return c;
}
