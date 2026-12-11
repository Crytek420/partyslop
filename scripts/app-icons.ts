// The app's icons, all drawn from the TV buddy in shared/tvbuddy.ts:
//   public/img/favicon.svg            the 16×16 TV, transparent
//   public/img/icon-192.png, -512     the 32×32 TV on the app background, for "install as app"
//   public/img/icon-maskable-512.png  the same, small enough for the 80% safe circle
//   public/img/apple-touch-icon.png   180×180 for iOS
// PNGs scale the art by whole numbers only, so every art pixel stays a sharp square.
//
//   node scripts/app-icons.ts            writes the files
//   node scripts/app-icons.ts --check    fails if the committed favicon.svg is out of date
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { TV_PALETTE, tvFavicon, tvFrame, tvSvg, type PixelGrid } from '../shared/tvbuddy.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const IMG = path.join(ROOT, 'public/img');
const BG = '#1a1033';

/** PNG of `size`×`size`: the grid scaled by `scale`, centred on the app background. */
async function png(g: PixelGrid, size: number, scale: number, file: string) {
  const art = g.n * scale;
  const buf = Buffer.alloc(art * art * 4);
  for (let y = 0; y < art; y++) {
    for (let x = 0; x < art; x++) {
      const c = g.px[Math.floor(y / scale) * g.n + Math.floor(x / scale)];
      if (!c) continue;
      const hex = TV_PALETTE[c];
      const o = (y * art + x) * 4;
      buf[o] = parseInt(hex.slice(1, 3), 16);
      buf[o + 1] = parseInt(hex.slice(3, 5), 16);
      buf[o + 2] = parseInt(hex.slice(5, 7), 16);
      buf[o + 3] = 255;
    }
  }
  const at = Math.floor((size - art) / 2);
  await sharp({ create: { width: size, height: size, channels: 3, background: BG } })
    .composite([{ input: buf, raw: { width: art, height: art, channels: 4 }, left: at, top: at }])
    .png({ compressionLevel: 9 })
    .toFile(path.join(IMG, file));
}

const favicon = tvSvg(tvFavicon());
const faviconFile = path.join(IMG, 'favicon.svg');

if (process.argv.includes('--check')) {
  if (fs.readFileSync(faviconFile, 'utf8') !== favicon) {
    console.error(`stale: ${path.relative(ROOT, faviconFile)} (run node scripts/app-icons.ts)`);
    process.exit(1);
  }
} else {
  fs.writeFileSync(faviconFile, favicon);
  const tv = tvFrame(0);
  await png(tv, 192, 5, 'icon-192.png'); // 160px of art
  await png(tv, 512, 13, 'icon-512.png'); // 416px
  await png(tv, 512, 9, 'icon-maskable-512.png'); // 288px: its corners stay inside the 410px safe circle
  await png(tv, 180, 5, 'apple-touch-icon.png'); // 160px
  console.log('wrote favicon.svg and 4 PNG icons to public/img/');
}
