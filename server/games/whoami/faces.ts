import path from 'node:path';
import sharp from 'sharp';
import { WikiImageCache } from '../../wikiimg.ts';
import type { Figure } from './figures.ts';

/** What the face cache needs of a figure. */
export type FaceItem = Pick<Figure, 'name' | 'wiki' | 'image' | 'crop' | 'noImage' | 'dir'>;

export { parseWiki } from '../../wikiimg.ts';

const SIZE = 96;

/**
 * Faces for "Wer bin ich?": the portrait of a figure is looked up once (Wikipedia page image,
 * or an image named in the figure file), cropped to the head and cached as a small PNG in
 * <dataDir>/cache/faces. Served at /media/faces/<id>.png. Without a face the game simply shows
 * a plain head.
 */
export class FaceCache extends WikiImageCache<FaceItem> {
  constructor(
    { dataDir, faceLookup = true }: { dataDir: string; faceLookup?: boolean },
    fetchImpl = globalThis.fetch,
  ) {
    super(
      {
        dir: path.join(dataDir, 'cache', 'faces'),
        urlBase: '/media/faces',
        lookup: faceLookup,
        tag: 'whoami',
        render: (buf, fig, out) => crop(buf, fig.crop, out),
        key: (fig) => [
          fig.image || '',
          fig.wiki || '',
          fig.image ? '' : fig.name,
          fig.crop || null,
        ],
      },
      fetchImpl,
    );
  }
}

/**
 * Crops the head out of a portrait. Default: a square of 70 % of the width, horizontally
 * centred, starting a little below the top – fits most Wikipedia portraits. `c` = [cx, top, size]
 * as fractions of the image width/height overrides it.
 */
export async function crop(buf: Buffer, c: number[] | null, out: string) {
  const img = sharp(buf, { limitInputPixels: 80e6 }).rotate();
  const { width: w, height: h } = await img.metadata();
  if (!w || !h) throw new Error('kein Bild');
  let size: number;
  let left: number;
  let top: number;
  if (c) {
    size = Math.round(c[2] * w);
    left = Math.round(c[0] * w - size / 2);
    top = Math.round(c[1] * h);
  } else if (h >= w) {
    size = Math.round(w * 0.7);
    left = Math.round((w - size) / 2);
    top = Math.round(h * 0.06);
  } else {
    // landscape: square from the middle
    size = Math.round(h * 0.85);
    left = Math.round((w - size) / 2);
    top = Math.round(h * 0.04);
  }
  size = Math.max(8, Math.min(size, w, h));
  left = Math.max(0, Math.min(left, w - size));
  top = Math.max(0, Math.min(top, h - size));
  await img
    .extract({ left, top, width: size, height: size })
    .resize(SIZE, SIZE)
    .flatten({ background: '#d8d0f0' })
    .png()
    .toFile(out);
}
