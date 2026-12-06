import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { parseEmojiEmote, imageEmoteEmotion, imageEmoteName } from './emotes.ts';
import { FACE_EMOTIONS, SLOTS, SLOT_FOLDERS, SLOT_MAX, ITEM_PRICE, customItemId, type FaceEmotion, type Item } from '../shared/items.ts';
import type { ServerResponse } from 'node:http';
import type { Config } from './config.ts';
import type { Store } from './store.ts';
import type { Profile } from './types.ts';
import type { Emote } from '../shared/protocol.ts';

export interface GalleryImage {
  id: string;
  name: string;
  url: string;
}

const IMG_EXT = /\.(png|jpe?g|webp|gif|avif|tiff?)$/i;
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };
const SAFE_ID = /^[\w-]{1,80}$/;

function walk(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (IMG_EXT.test(e.name)) out.push(p);
  }
  return out.sort();
}

function slug(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'img';
}

/**
 * Handles all images: avatar uploads, the preselected avatar gallery and custom emote images.
 * Gallery and emote images are downscaled once on startup into <dataDir>/cache.
 */
export class Media {
  config: Config;
  store: Store;
  avatarDir: string;
  cacheDir: string;
  gallery: GalleryImage[] = [];
  emotes: Emote[] = [];
  /** custom shop items (see prepareItems) */
  items: Item[] = [];

  constructor(config: Config, store: Store) {
    this.config = config;
    this.store = store;
    this.avatarDir = path.join(config.dataDir, 'avatars');
    this.cacheDir = path.join(config.dataDir, 'cache');
    fs.mkdirSync(this.avatarDir, { recursive: true });
  }

  async prepare() {
    const t0 = Date.now();
    await this.prepareItems();
    const gallery = await this.processDir(this.config.galleryDir, path.join(this.cacheDir, 'gallery'), 128, 'cover');
    this.gallery = gallery.map((g) => ({ id: g.id, name: g.name, url: `/media/gallery/${g.id}.png` }));
    const imgEmotes = await this.processDir(this.config.emotesDir, path.join(this.cacheDir, 'emotes'), 32, 'contain');
    this.emotes = [
      // an emotion makes the sender's avatar act it out on the TV (see server/emotes.ts)
      ...this.config.emotes.map((spec, i): Emote => ({ id: `e${i}`, type: 'emoji', ...parseEmojiEmote(spec) })),
      ...imgEmotes.map((x): Emote => ({ id: `img-${x.id}`, type: 'img', name: imageEmoteName(x.rel), emotion: imageEmoteEmotion(x.rel), url: `/media/emotes/${x.id}.png` })),
    ];
    console.log(`[media] ${this.gallery.length} Galerie-Bilder, ${imgEmotes.length} Bild-Emotes vorbereitet (${Date.now() - t0} ms)`);
  }

  async processDir(src: string, dest: string, size: number, fit: 'cover' | 'contain'): Promise<{ id: string; name: string; rel: string }[]> {
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(dest, { recursive: true });
    const out: { id: string; name: string; rel: string }[] = [];
    const used = new Set<string>();
    for (const file of walk(src)) {
      const rel = path.relative(src, file).replace(/\.[^.]+$/, '');
      let id = slug(rel);
      while (used.has(id)) id += '_';
      used.add(id);
      try {
        await sharp(file, { animated: false, limitInputPixels: 80e6 })
          .rotate()
          .resize(size, size, { fit, background: TRANSPARENT })
          .png()
          .toFile(path.join(dest, `${id}.png`));
        out.push({ id, name: path.basename(rel), rel });
      } catch (e) {
        console.warn(`[media] Bild übersprungen: ${file} (${(e as Error).message})`);
      }
    }
    return out;
  }

  /** Picture file of a profile: the normal face, or the selfie for an emotion (see FACE_EMOTIONS). */
  avatarPath(profileId: string, emotion: FaceEmotion | null = null): string {
    return path.join(this.avatarDir, `${profileId}${emotion ? `-${emotion}` : ''}.png`);
  }

  /**
   * New picture version (the ?v= of its URL). Never reuses a value – removing a picture resets
   * the counter to 0, so a plain +1 would hand out ?v=1 again and browsers (max-age, plus the
   * client's in-memory image cache) would keep showing the old picture.
   */
  bump(profile: Profile, emotion: FaceEmotion | null) {
    const next = (prev = 0) => Math.max(Date.now(), prev + 1);
    if (emotion) {
      profile.faces ??= {};
      profile.faces[emotion] = next(profile.faces[emotion]);
    } else profile.image = next(profile.image);
    this.store.save();
  }

  async saveAvatar(profile: Profile, buffer: Buffer, emotion: FaceEmotion | null = null) {
    await sharp(buffer, { limitInputPixels: 40e6 })
      .rotate()
      .resize(128, 128, { fit: 'contain', background: TRANSPARENT })
      .png()
      .toFile(this.avatarPath(profile.id, emotion || null));
    this.bump(profile, emotion || null);
  }

  useGallery(profile: Profile, galleryId: string, emotion: FaceEmotion | null = null): boolean {
    if (!SAFE_ID.test(galleryId)) return false;
    const src = path.join(this.cacheDir, 'gallery', `${galleryId}.png`);
    if (!fs.existsSync(src)) return false;
    fs.copyFileSync(src, this.avatarPath(profile.id, emotion || null));
    this.bump(profile, emotion || null);
    return true;
  }

  /** Removes one picture (emotion) or – with all = true – every picture of the profile. */
  removeAvatar(profile: Profile, emotion: FaceEmotion | null = null, { all = false } = {}) {
    if (all || !emotion) {
      fs.rmSync(this.avatarPath(profile.id), { force: true });
      profile.image = 0;
    }
    if (all) {
      for (const e of FACE_EMOTIONS) fs.rmSync(this.avatarPath(profile.id, e), { force: true });
      profile.faces = {};
    } else if (emotion) {
      fs.rmSync(this.avatarPath(profile.id, emotion), { force: true });
      if (profile.faces) delete profile.faces[emotion];
    }
    this.store.save();
  }

  /**
   * Custom shop items: PNG/JPG files in <content>/shop/<hut|brille|umhang|schuhe>/ are scaled
   * down (nearest neighbour, pixel look) to the slot's maximum size and cached in cache/items.
   * Files in a sub folder "ab18" (or "nsfw") are adult items: hidden in SFW lobbies.
   * Returns [{ id, slot, name, url, price, unlock }].
   */
  async prepareItems() {
    const dest = path.join(this.cacheDir, 'items');
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(dest, { recursive: true });
    const items: Item[] = [];
    for (const slot of SLOTS) {
      const dir = path.join(this.config.contentDir, 'shop', SLOT_FOLDERS[slot]);
      const files = walk(dir);
      // "<name>.back.png" is the back side of "<name>.png" (seen from behind, see shared/items.ts)
      const isBack = (f: string) => /\.back$/i.test(path.basename(f).replace(/\.[^.]+$/, ''));
      for (const file of files.filter((f) => !isBack(f))) {
        const name = path.basename(file).replace(/\.[^.]+$/, '');
        const id = customItemId(slot, slug(name).toLowerCase());
        if (items.some((x) => x.id === id)) continue;
        const [mw, mh] = SLOT_MAX[slot];
        const scaled = (src: string) => sharp(src, { animated: false, limitInputPixels: 20e6 })
          .trim({ threshold: 0 })
          .resize(mw, mh, { fit: 'inside', kernel: 'nearest', withoutEnlargement: true });
        try {
          await scaled(file).png().toFile(path.join(dest, `${id}.png`));
          // the back side: its own picture, else the mirrored front (glasses: not visible from behind)
          const backFile = files.find((f) => isBack(f) && path.basename(f).replace(/\.[^.]+$/, '').slice(0, -5).toLowerCase() === name.toLowerCase());
          const backPath = path.join(dest, `${id}--back.png`);
          if (backFile) await scaled(backFile).png().toFile(backPath);
          else if (slot === 'glasses') await sharp({ create: { width: 1, height: 1, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toFile(backPath);
          else await scaled(file).flop().png().toFile(backPath);
          // a sub folder "ab18" / "nsfw" marks adult items (hidden in SFW lobbies)
          const nsfw = path.relative(dir, path.dirname(file)).split(path.sep).some((d) => /^(ab ?18|nsfw|18\+?)$/i.test(d));
          items.push({ id, slot, name: name.replace(/[_-]+/g, ' '), url: `/media/items/${id}.png`, price: ITEM_PRICE, unlock: null, custom: true, ...(nsfw ? { nsfw: true } : {}) });
        } catch (e) {
          console.warn(`[media] Shop-Bild übersprungen: ${file} (${(e as Error).message})`);
        }
      }
    }
    this.items = items;
    if (items.length) console.log(`[media] ${items.length} eigene Shop-Artikel vorbereitet`);
    return items;
  }

  /** Serves /media/{avatars|gallery|emotes|faces}/<id>.png (faces: "Wer bin ich?") */
  serve(res: ServerResponse, pathname: string): boolean {
    const m = pathname.match(/^\/media\/(avatars|gallery|emotes|faces|maps|photos|items)\/([\w-]+)\.png$/);
    if (!m || !SAFE_ID.test(m[2])) return false;
    const file = m[1] === 'avatars'
      ? this.avatarPath(m[2])
      : path.join(this.cacheDir, m[1], `${m[2]}.png`);
    if (!fs.existsSync(file)) return false;
    res.writeHead(200, {
      'Content-Type': 'image/png',
      // avatar URLs carry a ?v= version, so they can be cached
      'Cache-Control': 'public, max-age=86400',
    });
    fs.createReadStream(file).pipe(res);
    return true;
  }
}
