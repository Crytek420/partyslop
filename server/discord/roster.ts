import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import type { OverlayOptions } from 'sharp';
import type { SnapPlayer } from './card.ts';

/**
 * The roster picture of a Discord lobby card: one PNG with a tile per player (selfie, or the
 * profile color with the initial) and the name below – Discord can't load pictures from a LAN
 * server, so the whole roster is uploaded as one image.
 *
 * Text is rendered by Pango with the bundled VT323 font: the slim Docker image has no system fonts
 * (SVG text would come out as boxes). Pango can't read WOFF, so the font is unpacked to a TTF once.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WOFF = path.join(ROOT, 'node_modules/@fontsource/vt323/files/vt323-latin-400-normal.woff');
const FAMILY = 'VT323';

export const TILE = 96;
const GAP = 16;
const PAD = 16;
const NAME_H = 26;
export const MAX_COLS = 6;
const BG = '#140c1c';
const NAME_MAX = 12;

/** WOFF 1.0 → SFNT (TrueType/OpenType): the tables are only zlib-compressed. */
export function woffToSfnt(buf: Buffer): Buffer {
  if (buf.toString('latin1', 0, 4) !== 'wOFF') throw new Error('not a WOFF file');
  const flavor = buf.readUInt32BE(4);
  const numTables = buf.readUInt16BE(12);
  let entrySelector = 0;
  while (1 << (entrySelector + 1) <= numTables) entrySelector++;
  const searchRange = (1 << entrySelector) * 16;
  const header = Buffer.alloc(12 + numTables * 16);
  header.writeUInt32BE(flavor, 0);
  header.writeUInt16BE(numTables, 4);
  header.writeUInt16BE(searchRange, 6);
  header.writeUInt16BE(entrySelector, 8);
  header.writeUInt16BE(numTables * 16 - searchRange, 10);
  const parts: Buffer[] = [header];
  let offset = header.length;
  for (let i = 0; i < numTables; i++) {
    const e = 44 + i * 20;
    const tableOffset = buf.readUInt32BE(e + 4);
    const compLength = buf.readUInt32BE(e + 8);
    const origLength = buf.readUInt32BE(e + 12);
    const raw = buf.subarray(tableOffset, tableOffset + compLength);
    const data = compLength < origLength ? zlib.inflateSync(raw) : raw;
    const o = 12 + i * 16;
    header.writeUInt32BE(buf.readUInt32BE(e), o); // tag
    header.writeUInt32BE(buf.readUInt32BE(e + 16), o + 4); // checksum
    header.writeUInt32BE(offset, o + 8);
    header.writeUInt32BE(origLength, o + 12);
    const pad = (4 - (data.length % 4)) % 4;
    parts.push(data, Buffer.alloc(pad));
    offset += data.length + pad;
  }
  return Buffer.concat(parts);
}

let fontFile: string | null | undefined;
/** The TTF for Pango (null: no font – the roster is drawn without names). */
function font(): string | null {
  if (fontFile !== undefined) return fontFile;
  try {
    const file = path.join(os.tmpdir(), `partyslop-vt323-${process.pid}.ttf`);
    fs.writeFileSync(file, woffToSfnt(fs.readFileSync(WOFF)));
    fontFile = file;
  } catch (e) {
    console.error('[discord] Schrift für das Spielerbild fehlt:', (e as Error).message);
    fontFile = null;
  }
  return fontFile;
}

const escapeMarkup = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Only Latin-1 (the font has nothing else – emoji etc. would be boxes); long names are shortened. */
export function imageName(name: string): string {
  const clean =
    [...name]
      .filter((c) => c >= ' ' && c <= 'ÿ')
      .join('')
      .trim() || '?';
  return clean.length > NAME_MAX ? `${clean.slice(0, NAME_MAX - 1)}.` : clean;
}

/** A line of text as a transparent PNG (null without font). */
async function text(
  s: string,
  size: number,
  color: string,
): Promise<{ data: Buffer; width: number; height: number } | null> {
  const fontfile = font();
  if (!fontfile) return null;
  const { data, info } = await sharp({
    text: {
      text: `<span foreground="${color}">${escapeMarkup(s)}</span>`,
      font: `${FAMILY} ${size}`,
      fontfile,
      rgba: true,
      dpi: 72,
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Light tile colors get a dark initial. */
function isLight(hex: string): boolean {
  let h = hex.slice(1, 7);
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
}

const roundMask = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="${TILE}"><rect width="${TILE}" height="${TILE}" rx="14" fill="#fff"/></svg>`,
);

async function picture(p: SnapPlayer, avatars: boolean): Promise<Buffer> {
  if (avatars && p.avatar && fs.existsSync(p.avatar)) {
    try {
      return await sharp(p.avatar)
        .resize(TILE, TILE, { fit: 'cover' })
        .ensureAlpha()
        .composite([{ input: roundMask, blend: 'dest-in' }])
        .png()
        .toBuffer();
    } catch {
      /* broken file: fall back to the color tile */
    }
  }
  const color = /^#[0-9a-f]{3,8}$/i.test(p.color) ? p.color : '#5d275d';
  const tile = sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="${TILE}"><rect width="${TILE}" height="${TILE}" rx="14" fill="${color}"/></svg>`,
    ),
  );
  const initial = await text(
    p.bot ? 'BOT' : imageName(p.name)[0].toUpperCase(),
    p.bot ? 36 : 72,
    isLight(color) ? BG : '#ffffff',
  );
  if (!initial) return tile.png().toBuffer();
  return tile
    .composite([
      {
        input: initial.data,
        left: Math.max(0, Math.round((TILE - initial.width) / 2)),
        top: Math.max(0, Math.round((TILE - initial.height) / 2)),
      },
    ])
    .png()
    .toBuffer();
}

/** Size of the roster image for n players. */
export function rosterSize(n: number): {
  width: number;
  height: number;
  cols: number;
  rows: number;
} {
  const cols = Math.max(1, Math.min(MAX_COLS, n));
  const rows = Math.max(1, Math.ceil(n / cols));
  return {
    cols,
    rows,
    width: PAD * 2 + cols * TILE + (cols - 1) * GAP,
    height: PAD * 2 + rows * (TILE + NAME_H) + (rows - 1) * GAP,
  };
}

/** The roster PNG. `avatars: false` (DISCORD_AVATARS=0): no selfies, only color tiles. */
export async function renderRoster(
  players: SnapPlayer[],
  { avatars = true } = {},
): Promise<Buffer> {
  const { width, height, cols } = rosterSize(players.length);
  const layers: OverlayOptions[] = [];
  for (const [i, p] of players.entries()) {
    const x = PAD + (i % cols) * (TILE + GAP);
    const y = PAD + Math.floor(i / cols) * (TILE + NAME_H + GAP);
    layers.push({ input: await picture(p, avatars), left: x, top: y });
    // offline players (a running game keeps them) are dimmed
    if (!p.online)
      layers.push({
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="${TILE}"><rect width="${TILE}" height="${TILE}" rx="14" fill="${BG}" fill-opacity="0.6"/></svg>`,
        ),
        left: x,
        top: y,
      });
    const name = await text(imageName(p.name), 22, p.watching || !p.online ? '#94b0c2' : '#f4f4f4');
    if (name) {
      // centered under the tile; a name wider than tile + gap is cut
      const w = Math.min(name.width, TILE + GAP);
      const input =
        w < name.width
          ? await sharp(name.data)
              .extract({ left: 0, top: 0, width: w, height: name.height })
              .png()
              .toBuffer()
          : name.data;
      layers.push({ input, left: Math.max(0, x + Math.round((TILE - w) / 2)), top: y + TILE + 2 });
    }
  }
  return sharp({ create: { width, height, channels: 4, background: BG } })
    .composite(layers)
    .png()
    .toBuffer();
}
