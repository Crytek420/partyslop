import fs from 'node:fs';
import path from 'node:path';
import sharp, { type Metadata } from 'sharp';
import {
  DEFAULT_EMOJIS,
  defaultEmojiEmotion,
  isEmoji,
  parseEmojiEmote,
  imageEmoteEmotion,
  imageEmoteName,
} from './emotes.ts';
import { isEmotion, type Emotion } from '../shared/items.ts';
import {
  EMOTE_SIZES,
  EMOTE_SCALE,
  type AdminEmote,
  type AdminEmotes,
  type Emote,
  type EmoteSettings,
  type EmoteSize,
  type EmoteStorage,
} from '../shared/protocol.ts';

/** Emote images are this many pixels square (the pixel look; the clients scale them up crisp). */
export const EMOTE_SIZE = 32;
/** An animated emote keeps at most this many frames (a GIF with more is cut off). */
export const MAX_FRAMES = 150;
/** Uploads from the admin page: the file itself (the JSON body carries it as base64). */
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
/** The sticker editor's result: a PNG strip of square frames, each at most this big. */
export const MAX_EDIT_SIZE = 512;
/** The editor's project (layers as data URLs) – to edit an emote again. */
const MAX_PROJECT_BYTES = 6 * 1024 * 1024;
/** Pixels sharp may decode for one emote (all frames together). */
const PIXEL_LIMIT = 80e6;
/** Colours of an animated emote (GIF): few colours, no dithering – flat pixel-art areas. */
const GIF_COLOURS = 64;

const SETTINGS = 'emotes.json';
const EDITS = '.edits';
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
/** how long an emote stays on the TV (GIFs: at least `loops` times their animation) */
export const EMOTE_HOLD = 2000;
export const DEFAULT_SETTINGS: EmoteSettings = { loops: 2, cooldowns: { S: 0, M: 5000, L: 10000 } };
const isSize = (v: unknown): v is EmoteSize => EMOTE_SIZES.includes(v as EmoteSize);

/** What an edit in the sticker editor left: the rendered frames in EMOTES_DIR/.edits/<id>.png. */
interface EditInfo {
  frames: number;
  /** ms per frame */
  delays: number[];
  /** side of one frame in the strip */
  size: number;
}

interface ItemBase {
  /** missing: the default (emoji: common emojis, pictures: folder / @suffix); null: none */
  emotion?: Emotion | null;
  /** not in the emote bar */
  hidden?: boolean;
  /** missing: S (animated pictures: M) */
  size?: EmoteSize;
  /** 18+: not in SFW lobbies */
  nsfw?: boolean;
}
interface EmojiItem extends ItemBase {
  type: 'emoji';
  value: string;
}
interface ImgItem extends ItemBase {
  type: 'img';
  /** path in the emotes folder ("laughing/lol.png") */
  file: string;
  /** display name (else the file name) */
  name?: string;
  edit?: EditInfo;
}
type Item = EmojiItem | ImgItem;

/**
 * EMOTES_DIR/emotes.json: the emote bar in its order. It lives next to the pictures, so a NAS
 * share keeps the emotes over container rebuilds.
 */
interface Settings {
  version: 2;
  settings: EmoteSettings;
  items: Item[];
}

/** A picture of the folder, as read and rendered. */
interface Img {
  id: string;
  abs: string;
  defaultName: string;
  defaultEmotion: Emotion | null;
  width: number;
  height: number;
  frames: number;
  /** ms of one loop of the prepared emote (animated) */
  duration: number;
  /** the prepared emote: png (still) or gif (animated) */
  ext: 'png' | 'gif';
  /** its edge length in pixels (32 × the scale of its size) */
  px: number;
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

function walk(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    // hidden: .edits, .DS_Store, @eaDir (Synology) …
    if (e.name.startsWith('.') || e.name.startsWith('@')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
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

/** The id of an emoji emote: its code points ("😂" → "emoji-1f602"). */
export const emojiId = (value: string) =>
  `emoji-${[...value].map((c) => c.codePointAt(0)!.toString(16)).join('-')}`;

const cleanName = (s: unknown) =>
  String(s ?? '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .trim()
    .slice(0, 40);

/** "data:image/gif;base64,…" or plain base64 → bytes */
function decodeData(data: unknown, max: number): Buffer {
  const s = String(data ?? '');
  const b64 = s.startsWith('data:') ? s.slice(s.indexOf(',') + 1) : s;
  if (!b64 || !/^[A-Za-z0-9+/=\s]+$/.test(b64)) throw new EmoteError('bad_image');
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length) throw new EmoteError('bad_image');
  if (buf.length > max) throw new EmoteError('too_large', 413);
  return buf;
}

/** Settings from emotes.json or the admin page, within sane limits. */
export function cleanSettings(raw: unknown): EmoteSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<EmoteSettings>;
  const int = (v: unknown, d: number, min: number, max: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
  };
  const cd = (r.cooldowns ?? {}) as Partial<Record<EmoteSize, unknown>>;
  return {
    loops: int(r.loops, DEFAULT_SETTINGS.loops, 1, 10),
    cooldowns: Object.fromEntries(
      EMOTE_SIZES.map((sz) => [sz, int(cd[sz], DEFAULT_SETTINGS.cooldowns[sz], 0, 600_000)]),
    ) as Record<EmoteSize, number>,
  };
}

function parseEmotion(v: unknown): Emotion | null | undefined {
  if (v === 'auto' || v === undefined) return undefined;
  if (v === null || v === 'none') return null;
  if (isEmotion(String(v))) return v as Emotion;
  throw new EmoteError('bad_emotion');
}

/**
 * Can the server write the folder, and does it survive a rebuild of the container? In a container
 * a folder that is no mount (and not inside one) is part of the container – gone with it.
 */
export function storageInfo(dir: string): EmoteStorage {
  let writable = false;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, '');
    fs.rmSync(probe);
    writable = true;
  } catch {
    /* read-only mount, no rights */
  }
  const container = fs.existsSync('/.dockerenv') || fs.existsSync('/run/.containerenv');
  if (!container) return { writable, mounted: null };
  let mounted = false;
  try {
    const real = fs.realpathSync(dir);
    // field 5 of mountinfo is the mount point (spaces etc. octal escaped)
    for (const line of fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n')) {
      const mp = (line.split(' ')[4] || '').replace(/\\(\d{3})/g, (_, o) =>
        String.fromCharCode(parseInt(o, 8)),
      );
      if (mp && mp !== '/' && (real === mp || real.startsWith(`${mp}/`))) mounted = true;
    }
  } catch {
    return { writable, mounted: null };
  }
  return { writable, mounted };
}

/**
 * All emotes: emojis and pictures in EMOTES_DIR (a NAS share, say). The admin page adds emojis,
 * uploads pictures (into the folder), edits them in the sticker editor, sorts and hides them.
 * Everything is stored in the folder itself (emotes.json, .edits/) – so it needs to be writable
 * and, in Docker, mounted. Each picture is rendered once into <dataDir>/cache/emotes: a 32×32
 * PNG, or a 32×32 GIF for animated pictures (GIF / animated WebP) – the pixel look of the game.
 */
export class EmoteLibrary {
  dir: string;
  editDir: string;
  cacheDir: string;
  legacy: string[] | null;
  items: Item[] = [];
  settings: EmoteSettings = structuredClone(DEFAULT_SETTINGS);
  imgs = new Map<string, Img>();
  storage: EmoteStorage = { writable: false, mounted: null };
  /** what phones and TVs get */
  list: Emote[] = [];
  /** called after every change (the open lobbies send the new list) */
  onChange: (() => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(opts: { dir: string; cacheDir: string; legacyEmojis?: string[] | null }) {
    this.dir = opts.dir;
    this.editDir = path.join(opts.dir, EDITS);
    this.cacheDir = path.join(opts.cacheDir, 'emotes');
    this.legacy = opts.legacyEmojis ?? null;
  }

  /** One change at a time (a rescan while an upload renders would mix up the list). */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  private readSettings(): Item[] {
    const file = path.join(this.dir, SETTINGS);
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(raw?.items)) throw new Error('no items');
      this.settings = cleanSettings(raw.settings);
      const items: Item[] = [];
      for (const it of raw.items) {
        if (!it || typeof it !== 'object') continue;
        const base: ItemBase = {};
        if (it.emotion === null || isEmotion(String(it.emotion))) base.emotion = it.emotion;
        if (it.hidden) base.hidden = true;
        if (isSize(it.size)) base.size = it.size;
        if (it.nsfw) base.nsfw = true;
        if (it.type === 'emoji' && isEmoji(it.value))
          items.push({ type: 'emoji', value: it.value, ...base });
        else if (it.type === 'img' && typeof it.file === 'string' && !it.file.includes('..')) {
          const img: ImgItem = { type: 'img', file: it.file, ...base };
          if (typeof it.name === 'string' && it.name) img.name = cleanName(it.name);
          const e = it.edit;
          if (
            e &&
            Number.isInteger(e.frames) &&
            Number.isInteger(e.size) &&
            Array.isArray(e.delays)
          )
            img.edit = { frames: e.frames, size: e.size, delays: e.delays.map(Number) };
          items.push(img);
        }
      }
      return items;
    } catch (e) {
      this.settings = structuredClone(DEFAULT_SETTINGS);
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        console.warn(`[emotes] ${file} unlesbar – Standard-Emojis (${(e as Error).message})`);
      // first start: the emojis of the old EMOTES setting, else the defaults
      if (this.legacy?.length)
        console.warn(
          '[emotes] EMOTES ist veraltet: die Emojis werden jetzt auf der Admin-Seite bearbeitet ' +
            `(gespeichert in ${file}). EMOTES wird einmalig übernommen.`,
        );
      return (this.legacy?.length ? this.legacy : DEFAULT_EMOJIS)
        .map((spec) => parseEmojiEmote(spec))
        .filter((e) => isEmoji(e.value))
        .map((e): EmojiItem => {
          const it: EmojiItem = { type: 'emoji', value: e.value };
          if (e.emotion !== defaultEmojiEmotion(e.value)) it.emotion = e.emotion;
          return it;
        });
    }
  }

  private save() {
    this.writable();
    // pictures that are gone from the folder keep their entry only if something was changed
    const items = this.items.filter(
      (it) =>
        it.type === 'emoji' ||
        this.imgs.has(it.file) ||
        Object.keys(it).some((k) => !['type', 'file'].includes(k)),
    );
    const file = path.join(this.dir, SETTINGS);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify({ version: 2, settings: this.settings, items } satisfies Settings, null, 1),
    );
    fs.renameSync(tmp, file);
  }

  private writable() {
    if (!this.storage.writable) throw new EmoteError('read_only', 409);
  }

  /** Reads all pictures (startup and "rescan"): new files appear, removed ones go. */
  load(): Promise<void> {
    return this.serial(async () => {
      this.storage = storageInfo(this.dir);
      fs.rmSync(this.cacheDir, { recursive: true, force: true });
      fs.mkdirSync(this.cacheDir, { recursive: true });
      this.items = this.readSettings();
      const imgs = new Map<string, Img>();
      const used = new Set<string>();
      for (const abs of walk(this.dir)) {
        const file = path.relative(this.dir, abs).split(path.sep).join('/');
        const rel = file.replace(/\.[^.]+$/, '');
        let id = slug(rel);
        while (used.has(id)) id += '_';
        used.add(id);
        imgs.set(file, {
          id: `img-${id}`,
          abs,
          defaultName: imageEmoteName(rel),
          defaultEmotion: imageEmoteEmotion(rel),
          width: 0,
          height: 0,
          frames: 1,
          duration: 0,
          ext: 'png',
          px: 0,
          rev: 0,
        });
        // new pictures go to the end of the bar
        if (!this.items.some((it) => it.type === 'img' && it.file === file))
          this.items.push({ type: 'img', file });
      }
      this.imgs = imgs;
      for (const it of this.items)
        if (it.type === 'img' && imgs.has(it.file)) await this.render(it);
      this.publish();
      const ok = [...imgs.values()].filter((x) => !x.error);
      const anim = ok.filter((x) => x.ext === 'gif').length;
      console.log(
        `[emotes] ${this.items.filter((i) => i.type === 'emoji').length} Emojis, ` +
          `${ok.length} Bild-Emotes${anim ? ` (${anim} animiert)` : ''}` +
          (this.storage.writable ? '' : ' – Ordner schreibgeschützt, Admin-Seite nur lesend') +
          (this.storage.mounted === false
            ? ` – ${this.dir} ist kein Volume: Änderungen gehen beim Neuerstellen des Containers verloren`
            : ''),
      );
    });
  }

  private editFile(img: Img, ext: 'png' | 'json') {
    return path.join(this.editDir, `${img.id}.${ext}`);
  }

  /** Renders the emote picture: the edit (sticker editor) or the whole picture, PNG or GIF, as
   *  many pixels as its size needs (S 32×32, M 64×64, L 128×128 – same pixel size on the TV). */
  private async render(it: ImgItem) {
    const img = this.imgs.get(it.file)!;
    delete img.error;
    try {
      const info = await sharp(img.abs, { limitInputPixels: PIXEL_LIMIT }).metadata();
      img.frames = Math.max(1, info.pages ?? 1);
      img.width = info.width ?? 0;
      // animated pictures: height is the height of one frame
      img.height = info.pageHeight ?? info.height ?? 0;
      if (!img.width || !img.height) throw new Error('no size');
      if ((info.orientation ?? 1) >= 5) [img.width, img.height] = [img.height, img.width];
      for (const ext of ['png', 'gif'])
        fs.rmSync(path.join(this.cacheDir, `${img.id}.${ext}`), { force: true });

      const strip = this.editFile(img, 'png');
      const edit = it.edit && fs.existsSync(strip) ? it.edit : null;
      const anim = edit ? edit.frames > 1 : img.frames > 1;
      img.ext = anim ? 'gif' : 'png';
      const px = (img.px = this.pxOf(it));
      if (edit) await this.renderEdit(img, edit, strip, px);
      else {
        // big animations lose their last frames rather than failing the pixel limit
        const fit = Math.max(1, Math.floor(PIXEL_LIMIT / (img.width * img.height)));
        const pages = anim ? Math.min(img.frames, MAX_FRAMES, fit) : 1;
        // browsers play frames without a delay (or a tiny one) at 100 ms
        img.duration = anim
          ? (info.delay ?? []).slice(0, pages).reduce((a, d) => a + (d > 10 ? d : 100), 0) ||
            pages * 100
          : 0;
        let s = sharp(img.abs, { pages, limitInputPixels: PIXEL_LIMIT });
        if (!anim) s = s.rotate();
        s = s.resize(px, px, { fit: 'contain', background: TRANSPARENT });
        await (
          anim ? s.gif({ colours: GIF_COLOURS, dither: 0, loop: 0, effort: 7 }) : s.png()
        ).toFile(path.join(this.cacheDir, `${img.id}.${img.ext}`));
      }
      img.rev = Math.max(Date.now(), img.rev + 1);
    } catch (err) {
      img.error = (err as Error).message;
      console.warn(`[emotes] Bild übersprungen: ${img.abs} (${img.error})`);
    }
  }

  /** The sticker editor's frames → px×px PNG, or a GIF with the frame delays. */
  private async renderEdit(img: Img, edit: EditInfo, strip: string, px: number) {
    const frame = (i: number) =>
      sharp(strip, { limitInputPixels: PIXEL_LIMIT })
        .extract({ left: 0, top: i * edit.size, width: edit.size, height: edit.size })
        .resize(px, px, { fit: 'contain', background: TRANSPARENT })
        .ensureAlpha();
    img.duration = edit.frames > 1 ? edit.delays.reduce((a, d) => a + d, 0) : 0;
    if (edit.frames <= 1) {
      await frame(0)
        .png()
        .toFile(path.join(this.cacheDir, `${img.id}.png`));
      return;
    }
    const frames: Buffer[] = [];
    for (let i = 0; i < edit.frames; i++) frames.push(await frame(i).raw().toBuffer());
    await sharp(Buffer.concat(frames), {
      raw: { width: px, height: px * edit.frames, channels: 4, pageHeight: px },
    })
      .gif({ colours: GIF_COLOURS, dither: 0, loop: 0, effort: 7, delay: edit.delays })
      .toFile(path.join(this.cacheDir, `${img.id}.gif`));
  }

  private itemId(it: Item): string | null {
    return it.type === 'emoji' ? emojiId(it.value) : (this.imgs.get(it.file)?.id ?? null);
  }

  private emotionOf(it: Item): Emotion | null {
    if (it.emotion !== undefined) return it.emotion;
    return it.type === 'emoji'
      ? defaultEmojiEmotion(it.value)
      : (this.imgs.get(it.file)?.defaultEmotion ?? null);
  }

  url(img: Img) {
    return `/media/emotes/${img.id}.${img.ext}?v=${img.rev}`;
  }

  /** S, or M for animated pictures (they need room to be seen). */
  private sizeOf(it: Item): EmoteSize {
    if (it.size) return it.size;
    return it.type === 'img' && this.imgs.get(it.file)?.ext === 'gif' ? 'M' : 'S';
  }

  /** Edge length of the rendered picture: more pixels for bigger sizes. */
  private pxOf(it: Item) {
    return EMOTE_SIZE * EMOTE_SCALE[this.sizeOf(it)];
  }

  /** size, cooldown, time on the TV, 18+ */
  private show(it: Item, img?: Img): Pick<Emote, 'size' | 'cooldown' | 'hold' | 'nsfw'> {
    const size = this.sizeOf(it);
    const loop = img?.ext === 'gif' ? img.duration : 0;
    return {
      size,
      cooldown: this.settings.cooldowns[size],
      hold: Math.max(EMOTE_HOLD, Math.min(20_000, loop * this.settings.loops)),
      ...(it.nsfw ? { nsfw: true } : {}),
    };
  }

  /** Rebuilds the public list and tells the lobbies. */
  private publish() {
    const list: Emote[] = [];
    for (const it of this.items) {
      if (it.hidden) continue;
      // an emotion makes the sender's avatar act it out on the TV (see server/emotes.ts)
      if (it.type === 'emoji') {
        list.push({
          id: emojiId(it.value),
          type: 'emoji',
          value: it.value,
          emotion: this.emotionOf(it),
          ...this.show(it),
        });
        continue;
      }
      const img = this.imgs.get(it.file);
      if (!img || img.error) continue;
      list.push({
        id: img.id,
        type: 'img',
        name: it.name || img.defaultName,
        emotion: this.emotionOf(it),
        url: this.url(img),
        ...(img.ext === 'gif' ? { animated: true } : {}),
        ...this.show(it, img),
      });
    }
    this.list = list;
    this.onChange?.();
  }

  // ---------------------------------------------------------------- admin page

  admin(): AdminEmotes {
    const emotes: AdminEmote[] = [];
    for (const it of this.items) {
      const base = {
        emotion: this.emotionOf(it),
        emotionSet: it.emotion !== undefined,
        hidden: !!it.hidden,
        size: this.sizeOf(it),
        sizeSet: !!it.size,
        nsfw: !!it.nsfw,
      };
      if (it.type === 'emoji') {
        emotes.push({
          id: emojiId(it.value),
          type: 'emoji',
          value: it.value,
          name: it.value,
          defaultEmotion: defaultEmojiEmotion(it.value),
          ...base,
        });
        continue;
      }
      const img = this.imgs.get(it.file);
      if (!img) continue;
      emotes.push({
        id: img.id,
        type: 'img',
        file: it.file,
        name: it.name || img.defaultName,
        defaultName: img.defaultName,
        defaultEmotion: img.defaultEmotion,
        ...base,
        frames: img.frames,
        edited: !!it.edit,
        width: img.width,
        height: img.height,
        url: img.error ? null : this.url(img),
        sourceUrl: `/api/admin/emotes/${img.id}/source`,
        ...(img.error ? { error: img.error } : {}),
      });
    }
    return {
      emotes,
      dir: this.dir,
      storage: this.storage,
      settings: this.settings,
      maxBytes: MAX_UPLOAD_BYTES,
      size: EMOTE_SIZE,
    };
  }

  private find(id: string): Item {
    const it = this.items.find((x) => this.itemId(x) === id);
    if (!it) throw new EmoteError('not_found', 404);
    return it;
  }

  /** The original picture (for the sticker editor). */
  source(id: string): { file: string; type: string } | null {
    const img = [...this.imgs.values()].find((x) => x.id === id);
    if (!img || !fs.existsSync(img.abs)) return null;
    const ext = path.extname(img.abs).slice(1).toLowerCase();
    return { file: img.abs, type: MIME[ext] || 'application/octet-stream' };
  }

  /** The sticker editor's project of an edited picture (to edit it again). */
  project(id: string): string | null {
    const img = [...this.imgs.values()].find((x) => x.id === id);
    if (!img) return null;
    const f = this.editFile(img, 'json');
    return fs.existsSync(f) ? f : null;
  }

  /** The prepared emote file (/media/emotes/<id>.<png|gif>). */
  cached(id: string, ext: string): string | null {
    const img = [...this.imgs.values()].find((x) => x.id === id);
    if (!img || img.error || img.ext !== ext) return null;
    const file = path.join(this.cacheDir, `${img.id}.${ext}`);
    return fs.existsSync(file) ? file : null;
  }

  /** A new emoji: { value, emotion? }. */
  addEmoji(body: Record<string, unknown>): Promise<AdminEmote> {
    return this.serial(async () => {
      this.writable();
      const value = String(body.value ?? '').trim();
      if (!isEmoji(value)) throw new EmoteError('bad_emoji');
      if (this.items.some((it) => it.type === 'emoji' && it.value === value))
        throw new EmoteError('duplicate', 409);
      const it: EmojiItem = { type: 'emoji', value };
      const emotion = parseEmotion(body.emotion);
      if (emotion !== undefined) it.emotion = emotion;
      this.items.push(it);
      this.save();
      this.publish();
      return this.admin().emotes.find((x) => x.id === emojiId(value))!;
    });
  }

  /** A new picture into the folder: { data (base64 / data URL), filename, name?, emotion?, edit? }. */
  upload(body: Record<string, unknown>): Promise<AdminEmote> {
    return this.serial(async () => {
      this.writable();
      const buf = decodeData(body.data, MAX_UPLOAD_BYTES);
      let info: Metadata;
      try {
        info = await sharp(buf, { limitInputPixels: PIXEL_LIMIT }).metadata();
      } catch {
        throw new EmoteError('bad_image');
      }
      const ext = FORMATS[info.format ?? ''];
      if (!ext || !info.width || !info.height) throw new EmoteError('bad_image');
      const base =
        slug(cleanName(path.basename(String(body.filename || '')).replace(/\.[^.]+$/, ''))) ||
        'emote';
      // a name no picture has yet, whatever its extension (the emote id comes from it)
      const taken = (b: string) =>
        fs.existsSync(path.join(this.dir, `${b}.${ext}`)) ||
        [...this.imgs.values()].some((x) => x.id === `img-${slug(b)}`);
      let stem = base;
      for (let n = 2; taken(stem); n++) stem = `${base}-${n}`;
      const file = `${stem}.${ext}`;
      const abs = path.join(this.dir, file);
      fs.writeFileSync(abs, buf);
      let id = `img-${slug(file.replace(/\.[^.]+$/, ''))}`;
      while ([...this.imgs.values()].some((x) => x.id === id)) id += '_';
      const name = file.replace(/\.[^.]+$/, '');
      this.imgs.set(file, {
        id,
        abs,
        defaultName: name,
        defaultEmotion: null,
        width: 0,
        height: 0,
        frames: 1,
        duration: 0,
        ext: 'png',
        px: 0,
        rev: 0,
      });
      const it: ImgItem = { type: 'img', file };
      this.items.push(it);
      await this.render(it);
      if (this.imgs.get(file)!.error) {
        fs.rmSync(abs, { force: true });
        this.imgs.delete(file);
        this.items = this.items.filter((x) => x !== it);
        throw new EmoteError('bad_image');
      }
      await this.applyEdit(it, body);
      this.save();
      this.publish();
      return this.admin().emotes.find((x) => x.id === id)!;
    });
  }

  /** name, emotion, hidden – and for pictures the sticker editor's result (edit; null: original). */
  private async applyEdit(it: Item, body: Record<string, unknown>) {
    if ('emotion' in body) {
      const emotion = parseEmotion(body.emotion);
      if (emotion === undefined) delete it.emotion;
      else it.emotion = emotion;
    }
    if ('hidden' in body) {
      if (body.hidden) it.hidden = true;
      else delete it.hidden;
    }
    if ('nsfw' in body) {
      if (body.nsfw) it.nsfw = true;
      else delete it.nsfw;
    }
    if ('size' in body) {
      if (body.size === 'auto' || body.size === null) delete it.size;
      else if (isSize(body.size)) it.size = body.size;
      else throw new EmoteError('bad_size');
    }
    if (it.type !== 'img') return;
    const img = this.imgs.get(it.file)!;
    if ('name' in body) {
      const name = cleanName(body.name);
      if (name && name !== img.defaultName) it.name = name;
      else delete it.name;
    }
    if (!('edit' in body)) {
      // a new size needs a new resolution
      if (!img.error && img.px !== this.pxOf(it)) await this.render(it);
      return;
    }
    const strip = this.editFile(img, 'png');
    const project = this.editFile(img, 'json');
    if (!body.edit) {
      delete it.edit;
      fs.rmSync(strip, { force: true });
      fs.rmSync(project, { force: true });
    } else {
      const e = body.edit as Record<string, unknown>;
      const buf = decodeData(e.data, MAX_UPLOAD_BYTES * 2);
      let meta: Metadata;
      try {
        meta = await sharp(buf, { limitInputPixels: PIXEL_LIMIT }).metadata();
      } catch {
        throw new EmoteError('bad_edit');
      }
      const size = meta.width ?? 0;
      const frames = Math.round((meta.height ?? 0) / Math.max(1, size));
      if (
        meta.format !== 'png' ||
        !size ||
        size > MAX_EDIT_SIZE ||
        frames < 1 ||
        frames > MAX_FRAMES ||
        frames * size !== meta.height
      )
        throw new EmoteError('bad_edit');
      const raw = Array.isArray(e.delays) ? e.delays : [];
      const delays = Array.from({ length: frames }, (_, i) =>
        Math.min(10000, Math.max(20, Math.round(Number(raw[i]) || 100))),
      );
      let json: string | null = null;
      if (e.project && typeof e.project === 'object') {
        json = JSON.stringify(e.project);
        if (json.length > MAX_PROJECT_BYTES) throw new EmoteError('too_large', 413);
      }
      fs.mkdirSync(this.editDir, { recursive: true });
      fs.writeFileSync(strip, buf);
      if (json) fs.writeFileSync(project, json);
      else fs.rmSync(project, { force: true });
      it.edit = { frames, delays, size };
    }
    await this.render(it);
  }

  /** Changes one emote (see applyEdit). */
  edit(id: string, body: Record<string, unknown>): Promise<AdminEmote> {
    return this.serial(async () => {
      this.writable();
      const it = this.find(id);
      await this.applyEdit(it, body);
      this.save();
      this.publish();
      return this.admin().emotes.find((x) => x.id === this.itemId(it))!;
    });
  }

  /** Emojis leave the list; pictures are deleted from the folder (with their edit). */
  remove(id: string): Promise<void> {
    return this.serial(async () => {
      this.writable();
      const it = this.find(id);
      if (it.type === 'img') {
        const img = this.imgs.get(it.file);
        if (img) {
          fs.rmSync(img.abs, { force: true });
          for (const ext of ['png', 'json'] as const)
            fs.rmSync(this.editFile(img, ext), { force: true });
          for (const ext of ['png', 'gif'])
            fs.rmSync(path.join(this.cacheDir, `${img.id}.${ext}`), { force: true });
          this.imgs.delete(it.file);
        }
      }
      this.items = this.items.filter((x) => x !== it);
      this.save();
      this.publish();
    });
  }

  /** GIF loops on the TV, cooldowns of the sizes (seconds on the admin page, ms here). */
  setSettings(body: Record<string, unknown>): Promise<EmoteSettings> {
    return this.serial(async () => {
      this.writable();
      this.settings = cleanSettings({ ...this.settings, ...body });
      this.save();
      this.publish();
      return this.settings;
    });
  }

  /** The order of the emote bar (ids; unknown ones are ignored, missing ones follow). */
  reorder(ids: unknown): Promise<void> {
    return this.serial(async () => {
      this.writable();
      if (!Array.isArray(ids)) throw new EmoteError('bad_order');
      const byId = new Map(this.items.map((it) => [this.itemId(it), it]));
      const first = [...new Set(ids.map(String))]
        .map((id) => byId.get(id))
        .filter((it): it is Item => !!it);
      this.items = [...first, ...this.items.filter((it) => !first.includes(it))];
      this.save();
      this.publish();
    });
  }
}
