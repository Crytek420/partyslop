import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp, { type Metadata } from 'sharp';
import { parseEmojiEmote, imageEmoteEmotion, imageEmoteName } from './emotes.ts';
import { isEmotion, type Emotion } from '../shared/items.ts';
import type { AdminEmote, AdminEmotes, Emote, EmoteCrop } from '../shared/protocol.ts';

/** Emote images are this many pixels square (the pixel look; the clients scale them up crisp). */
export const EMOTE_SIZE = 32;
/** An animated emote keeps at most this many frames (a GIF with more is cut off). */
export const MAX_FRAMES = 150;
/** Uploads from the admin page: the file itself (the JSON body carries it as base64). */
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
/** Pixels sharp may decode for one emote (all frames together). */
const PIXEL_LIMIT = 80e6;
/** Colours of an animated emote (GIF): few colours, no dithering – flat pixel-art areas. */
const GIF_COLOURS = 64;

const IMG_EXT = /\.(png|jpe?g|webp|gif|avif|tiff?)$/i;
const FORMATS: Record<string, string> = {
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
  gif: 'gif',
  avif: 'avif',
  heif: 'avif',
  tiff: 'tiff',
};
const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };
const UPLOAD_ID = /^up-[0-9a-f]{12}$/;

/**
 * What the admin changed about one emote. The NAS folder may be mounted read-only, so these
 * overrides live in <dataDir>/emotes.json and never touch the picture itself.
 */
interface EmoteMeta {
  /** display name (else the file name) */
  name?: string;
  /** null: no emotion; missing: from the NAS path (folder / @suffix) */
  emotion?: Emotion | null;
  /** not in the emote bar */
  hidden?: boolean;
  /** the part of the picture that becomes the emote (else the whole picture) */
  crop?: EmoteCrop;
  /** an animated picture as a still emote (its first frame) */
  still?: boolean;
  /** uploads: the stored file (in <dataDir>/emote-uploads) and the original file name */
  file?: string;
  original?: string;
  added?: number;
}

interface EmoteDb {
  version: 1;
  /** keys (see Entry.key) in the order of the emote bar; the rest follows */
  order: string[];
  emotes: Record<string, EmoteMeta>;
}

interface Entry {
  id: string;
  /** NAS: "nas:<path in the folder>", uploads: their id – the key in emotes.json */
  key: string;
  source: 'nas' | 'upload';
  /** the source picture */
  abs: string;
  /** NAS: path in the folder; uploads: the original file name */
  file: string;
  defaultName: string;
  defaultEmotion: Emotion | null;
  width: number;
  height: number;
  frames: number;
  /** the prepared emote: png (still) or gif (animated) */
  ext: 'png' | 'gif';
  /** changes with every new rendering (the ?v= of the URL – browsers cache emotes for a day) */
  rev: number;
  error?: string;
}

export class EmoteError extends Error {
  status: number;
  constructor(code: string, status = 400) {
    super(code);
    this.status = status;
  }
}

function walk(dir: string, skip: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (p === skip) continue;
    if (e.isDirectory()) out.push(...walk(p, skip));
    else if (IMG_EXT.test(e.name)) out.push(p);
  }
  return out.sort();
}

export function slug(s: string): string {
  return (
    s
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\w-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'img'
  );
}

const cleanEmoteName = (s: unknown) =>
  String(s ?? '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .trim()
    .slice(0, 40);

/** A crop from the admin page, checked and fitted into the picture (null: the whole picture). */
export function fitCrop(c: unknown, width: number, height: number): EmoteCrop | null {
  if (!c || typeof c !== 'object') return null;
  const n = (v: unknown) => Math.round(Number(v));
  const { x, y, w, h } = c as Record<string, unknown>;
  if (![x, y, w, h].every((v) => Number.isFinite(Number(v)))) return null;
  const left = Math.min(Math.max(0, n(x)), width - 1);
  const top = Math.min(Math.max(0, n(y)), height - 1);
  const cw = Math.min(Math.max(1, n(w)), width - left);
  const ch = Math.min(Math.max(1, n(h)), height - top);
  if (left === 0 && top === 0 && cw === width && ch === height) return null;
  return { x: left, y: top, w: cw, h: ch };
}

/** "data:image/gif;base64,…" or plain base64 → bytes */
function decodeUpload(data: unknown): Buffer {
  const s = String(data ?? '');
  const b64 = s.startsWith('data:') ? s.slice(s.indexOf(',') + 1) : s;
  if (!b64 || !/^[A-Za-z0-9+/=\s]+$/.test(b64)) throw new EmoteError('bad_image');
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length) throw new EmoteError('bad_image');
  if (buf.length > MAX_UPLOAD_BYTES) throw new EmoteError('too_large', 413);
  return buf;
}

/**
 * The image emotes: pictures from the emotes folder (EMOTES_DIR, often a read-only NAS share) and
 * pictures uploaded on the admin page (<dataDir>/emote-uploads). The admin page can rename them,
 * give them an emotion, hide them, crop them and sort them – stored in <dataDir>/emotes.json.
 * Each one is rendered once into <dataDir>/cache/emotes: a 32×32 PNG, or a 32×32 GIF for
 * animated pictures (GIF / animated WebP) – the pixel look of the game.
 */
export class EmoteLibrary {
  emojiSpecs: string[];
  nasDir: string;
  uploadDir: string;
  cacheDir: string;
  dbFile: string;
  db: EmoteDb = { version: 1, order: [], emotes: {} };
  entries: Entry[] = [];
  /** what phones and TVs get (emoji first, then the visible pictures) */
  list: Emote[] = [];
  /** called after every change (the open lobbies send the new list) */
  onChange: (() => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(opts: { emojis: string[]; nasDir: string; dataDir: string; cacheDir: string }) {
    this.emojiSpecs = opts.emojis;
    this.nasDir = opts.nasDir;
    this.uploadDir = path.join(opts.dataDir, 'emote-uploads');
    this.cacheDir = path.join(opts.cacheDir, 'emotes');
    this.dbFile = path.join(opts.dataDir, 'emotes.json');
    fs.mkdirSync(this.uploadDir, { recursive: true });
    try {
      const raw = JSON.parse(fs.readFileSync(this.dbFile, 'utf8'));
      if (raw && typeof raw === 'object' && raw.emotes && typeof raw.emotes === 'object')
        this.db = {
          version: 1,
          order: Array.isArray(raw.order)
            ? raw.order.filter((k: unknown) => typeof k === 'string')
            : [],
          emotes: raw.emotes,
        };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        console.warn(`[emotes] ${this.dbFile} unlesbar – starte leer (${(e as Error).message})`);
    }
  }

  /** One change at a time (a rescan while an upload renders would mix up the list). */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  private save() {
    const tmp = `${this.dbFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.db, null, 1));
    fs.renameSync(tmp, this.dbFile);
  }

  private meta(e: Entry): EmoteMeta {
    return this.db.emotes[e.key] ?? {};
  }

  private setMeta(e: Entry, m: EmoteMeta) {
    // drop empty overrides, so a reset NAS emote leaves nothing behind
    const clean = Object.fromEntries(
      Object.entries(m).filter(([, v]) => v !== undefined),
    ) as EmoteMeta;
    if (Object.keys(clean).length) this.db.emotes[e.key] = clean;
    else delete this.db.emotes[e.key];
  }

  /** Reads all pictures (startup and "rescan"): new NAS files appear, removed ones go. */
  load(): Promise<void> {
    return this.serial(async () => {
      fs.rmSync(this.cacheDir, { recursive: true, force: true });
      fs.mkdirSync(this.cacheDir, { recursive: true });
      const entries: Entry[] = [];
      const used = new Set<string>();
      for (const abs of walk(this.nasDir, this.uploadDir)) {
        const relExt = path.relative(this.nasDir, abs).split(path.sep).join('/');
        const rel = relExt.replace(/\.[^.]+$/, '');
        let id = slug(rel);
        while (used.has(id)) id += '_';
        used.add(id);
        entries.push(
          this.blank({
            id: `img-${id}`,
            key: `nas:${relExt}`,
            source: 'nas',
            abs,
            file: relExt,
            defaultName: imageEmoteName(rel),
            defaultEmotion: imageEmoteEmotion(rel),
          }),
        );
      }
      for (const [key, m] of Object.entries(this.db.emotes)) {
        if (!UPLOAD_ID.test(key) || !m.file) continue;
        const abs = path.join(this.uploadDir, path.basename(m.file));
        if (!fs.existsSync(abs)) {
          console.warn(`[emotes] hochgeladenes Bild fehlt: ${abs}`);
          continue;
        }
        entries.push(
          this.blank({
            id: key,
            key,
            source: 'upload',
            abs,
            file: m.original || m.file,
            defaultName: (m.original || key).replace(/\.[^.]+$/, ''),
            defaultEmotion: null,
          }),
        );
      }
      for (const e of entries) await this.render(e);
      this.entries = entries;
      this.publish();
      const anim = entries.filter((e) => e.ext === 'gif').length;
      console.log(
        `[emotes] ${entries.filter((e) => !e.error).length} Bild-Emotes vorbereitet` +
          (anim ? ` (${anim} animiert)` : ''),
      );
    });
  }

  private blank(e: Omit<Entry, 'width' | 'height' | 'frames' | 'ext' | 'rev'>): Entry {
    return { ...e, width: 0, height: 0, frames: 1, ext: 'png', rev: 0 };
  }

  /** Renders the emote picture: crop, 32×32, PNG – or an animated GIF for animated pictures. */
  private async render(e: Entry) {
    const m = this.meta(e);
    delete e.error;
    try {
      const info = await sharp(e.abs, { limitInputPixels: PIXEL_LIMIT }).metadata();
      e.frames = Math.max(1, info.pages ?? 1);
      e.width = info.width ?? 0;
      // animated pictures: height is the height of one frame
      e.height = info.pageHeight ?? info.height ?? 0;
      if (!e.width || !e.height) throw new Error('no size');
      // EXIF rotation (photos) swaps the sides – the crop editor sees the rotated picture
      if ((info.orientation ?? 1) >= 5) [e.width, e.height] = [e.height, e.width];
      const anim = e.frames > 1 && !m.still;
      // big animations lose their last frames rather than failing the pixel limit
      const fit = Math.max(1, Math.floor(PIXEL_LIMIT / (e.width * e.height)));
      const pages = anim ? Math.min(e.frames, MAX_FRAMES, fit) : 1;
      let img = sharp(e.abs, { pages, limitInputPixels: PIXEL_LIMIT });
      if (!anim) img = img.rotate();
      const crop = fitCrop(m.crop, e.width, e.height);
      if (crop) img = img.extract({ left: crop.x, top: crop.y, width: crop.w, height: crop.h });
      img = img.resize(EMOTE_SIZE, EMOTE_SIZE, { fit: 'contain', background: TRANSPARENT });
      e.ext = anim ? 'gif' : 'png';
      const out = path.join(this.cacheDir, `${e.id}.${e.ext}`);
      for (const ext of ['png', 'gif'])
        fs.rmSync(path.join(this.cacheDir, `${e.id}.${ext}`), { force: true });
      await (
        anim ? img.gif({ colours: GIF_COLOURS, dither: 0, loop: 0, effort: 7 }) : img.png()
      ).toFile(out);
      e.rev = Math.max(Date.now(), e.rev + 1);
    } catch (err) {
      e.error = (err as Error).message;
      console.warn(`[emotes] Bild übersprungen: ${e.abs} (${e.error})`);
    }
  }

  private sorted(): Entry[] {
    const pos = new Map(this.db.order.map((k, i) => [k, i]));
    const added = (e: Entry) => this.meta(e).added ?? 0;
    return [...this.entries].sort((a, b) => {
      const pa = pos.get(a.key) ?? Infinity;
      const pb = pos.get(b.key) ?? Infinity;
      if (pa !== pb) return pa - pb;
      if (a.source !== b.source) return a.source === 'nas' ? -1 : 1;
      return a.source === 'nas' ? a.file.localeCompare(b.file) : added(a) - added(b);
    });
  }

  private emotionOf(e: Entry): Emotion | null {
    const m = this.meta(e);
    return m.emotion === undefined ? e.defaultEmotion : m.emotion;
  }

  url(e: Entry) {
    return `/media/emotes/${e.id}.${e.ext}?v=${e.rev}`;
  }

  /** Rebuilds the public list and tells the lobbies. */
  private publish() {
    this.list = [
      // an emotion makes the sender's avatar act it out on the TV (see server/emotes.ts)
      ...this.emojiSpecs.map(
        (spec, i): Emote => ({ id: `e${i}`, type: 'emoji', ...parseEmojiEmote(spec) }),
      ),
      ...this.sorted()
        .filter((e) => !e.error && !this.meta(e).hidden)
        .map(
          (e): Emote => ({
            id: e.id,
            type: 'img',
            name: this.meta(e).name || e.defaultName,
            emotion: this.emotionOf(e),
            url: this.url(e),
            ...(e.ext === 'gif' ? { animated: true } : {}),
          }),
        ),
    ];
    this.onChange?.();
  }

  // ---------------------------------------------------------------- admin page

  admin(): AdminEmotes {
    return {
      emojis: this.list.filter((e) => e.type === 'emoji'),
      dir: this.nasDir,
      maxBytes: MAX_UPLOAD_BYTES,
      size: EMOTE_SIZE,
      emotes: this.sorted().map((e): AdminEmote => {
        const m = this.meta(e);
        return {
          id: e.id,
          source: e.source,
          file: e.file,
          name: m.name || e.defaultName,
          defaultName: e.defaultName,
          emotion: this.emotionOf(e),
          emotionSet: m.emotion !== undefined,
          defaultEmotion: e.defaultEmotion,
          hidden: !!m.hidden,
          frames: e.frames,
          still: !!m.still,
          crop: fitCrop(m.crop, e.width, e.height),
          width: e.width,
          height: e.height,
          url: e.error ? null : this.url(e),
          sourceUrl: `/api/admin/emotes/${e.id}/source`,
          ...(e.error ? { error: e.error } : {}),
        };
      }),
    };
  }

  private entry(id: string): Entry {
    const e = this.entries.find((x) => x.id === id);
    if (!e) throw new EmoteError('not_found', 404);
    return e;
  }

  /** The original picture (for the crop editor). */
  source(id: string): { file: string; type: string } | null {
    const e = this.entries.find((x) => x.id === id);
    if (!e || !fs.existsSync(e.abs)) return null;
    const ext = path.extname(e.abs).slice(1).toLowerCase();
    return { file: e.abs, type: MIME[ext] || 'application/octet-stream' };
  }

  /** The prepared emote file (/media/emotes/<id>.<png|gif>). */
  cached(id: string, ext: string): string | null {
    const e = this.entries.find((x) => x.id === id);
    if (!e || e.error || e.ext !== ext) return null;
    const file = path.join(this.cacheDir, `${e.id}.${e.ext}`);
    return fs.existsSync(file) ? file : null;
  }

  /** A new picture from the admin page: { data (base64 / data URL), name?, emotion?, crop?, still? }. */
  upload(body: Record<string, unknown>): Promise<AdminEmote> {
    return this.serial(async () => {
      const buf = decodeUpload(body.data);
      let info: Metadata;
      try {
        info = await sharp(buf, { limitInputPixels: PIXEL_LIMIT }).metadata();
      } catch {
        throw new EmoteError('bad_image');
      }
      const ext = FORMATS[info.format ?? ''];
      if (!ext || !info.width || !info.height) throw new EmoteError('bad_image');
      const id = `up-${crypto.randomBytes(6).toString('hex')}`;
      const file = `${id}.${ext}`;
      fs.writeFileSync(path.join(this.uploadDir, file), buf);
      const original = cleanEmoteName(path.basename(String(body.filename || ''))) || file;
      const e = this.blank({
        id,
        key: id,
        source: 'upload',
        abs: path.join(this.uploadDir, file),
        file: original,
        defaultName: original.replace(/\.[^.]+$/, '') || id,
        defaultEmotion: null,
      });
      this.setMeta(e, { file, original, added: Date.now() });
      // first the size, then the edits (the crop is checked against it)
      await this.render(e);
      if (e.error) {
        fs.rmSync(e.abs, { force: true });
        delete this.db.emotes[id];
        throw new EmoteError('bad_image');
      }
      this.entries.push(e);
      this.applyEdit(e, body);
      await this.render(e);
      this.save();
      this.publish();
      return this.admin().emotes.find((x) => x.id === id)!;
    });
  }

  private applyEdit(e: Entry, body: Record<string, unknown>) {
    const m = { ...this.meta(e) };
    if ('name' in body) {
      const name = cleanEmoteName(body.name);
      m.name = name && name !== e.defaultName ? name : undefined;
    }
    if ('emotion' in body) {
      // 'auto': back to the emotion of the NAS path
      if (body.emotion === 'auto') m.emotion = undefined;
      else if (body.emotion === null || body.emotion === 'none') m.emotion = null;
      else if (isEmotion(String(body.emotion))) m.emotion = body.emotion as Emotion;
      else throw new EmoteError('bad_emotion');
    }
    if ('hidden' in body) m.hidden = body.hidden ? true : undefined;
    if ('still' in body) m.still = body.still && e.frames > 1 ? true : undefined;
    if ('crop' in body) m.crop = fitCrop(body.crop, e.width, e.height) ?? undefined;
    this.setMeta(e, m);
  }

  /** Changes name, emotion, hidden, crop or still of one emote. */
  edit(id: string, body: Record<string, unknown>): Promise<AdminEmote> {
    return this.serial(async () => {
      const e = this.entry(id);
      const before = JSON.stringify([this.meta(e).crop, this.meta(e).still]);
      this.applyEdit(e, body);
      if (JSON.stringify([this.meta(e).crop, this.meta(e).still]) !== before || e.error)
        await this.render(e);
      this.save();
      this.publish();
      return this.admin().emotes.find((x) => x.id === id)!;
    });
  }

  /** Uploads: gone for good. NAS pictures can't be deleted here – their changes are reset. */
  remove(id: string): Promise<void> {
    return this.serial(async () => {
      const e = this.entry(id);
      const m = this.meta(e);
      delete this.db.emotes[e.key];
      this.db.order = this.db.order.filter((k) => k !== e.key);
      if (e.source === 'upload') {
        fs.rmSync(e.abs, { force: true });
        for (const ext of ['png', 'gif'])
          fs.rmSync(path.join(this.cacheDir, `${e.id}.${ext}`), { force: true });
        this.entries = this.entries.filter((x) => x !== e);
      } else if (m.crop || m.still) await this.render(e);
      this.save();
      this.publish();
    });
  }

  /** The order of the emote bar (ids; unknown ones are ignored, missing ones follow). */
  reorder(ids: unknown): Promise<void> {
    return this.serial(async () => {
      if (!Array.isArray(ids)) throw new EmoteError('bad_order');
      const byId = new Map(this.entries.map((e) => [e.id, e]));
      const keys = ids.map((id) => byId.get(String(id))?.key).filter((k): k is string => !!k);
      // keep the place of NAS pictures that are offline right now
      const known = new Set(this.entries.map((e) => e.key));
      this.db.order = [...new Set([...keys, ...this.db.order.filter((k) => !known.has(k))])];
      this.save();
      this.publish();
    });
  }
}
