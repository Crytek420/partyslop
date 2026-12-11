import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { DRAW_W, DRAW_H, rasterize, type DrawOp } from '../shared/draw-core.ts';

/** Saved pictures are scaled up (nearest neighbour – they stay crisp pixel art). */
const SCALE = 4;

const slug = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'bild';

/**
 * Saves a Kritzeln drawing as PNG in `dir` (DRAWINGS_DIR, e.g. a NAS share):
 * "2026-11-29_16-05_Giraffe_von-Anna.png". Returns the file name.
 */
export async function saveDrawing(
  dir: string,
  ops: DrawOp[],
  { word, artist }: { word: string; artist: string },
): Promise<string> {
  fs.mkdirSync(dir, { recursive: true });
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}-${p2(d.getMinutes())}`;
  const base = `${stamp}_${slug(word)}_von-${slug(artist)}`;
  let name = `${base}.png`;
  for (let i = 2; fs.existsSync(path.join(dir, name)); i++) name = `${base}_${i}.png`;
  const px = rasterize(ops);
  await sharp(Buffer.from(px.buffer), { raw: { width: DRAW_W, height: DRAW_H, channels: 4 } })
    .resize(DRAW_W * SCALE, DRAW_H * SCALE, { kernel: 'nearest' })
    .png()
    .toFile(path.join(dir, name));
  return name;
}
