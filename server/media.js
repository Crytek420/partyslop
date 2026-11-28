import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { parseEmojiEmote, imageEmoteEmotion, imageEmoteName } from './emotes.js';
import { FACE_EMOTIONS, SLOTS, SLOT_FOLDERS, SLOT_MAX, customItemId } from '../public/js/common/items.js';

const IMG_EXT = /\.(png|jpe?g|webp|gif|avif|tiff?)$/i;
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };
const SAFE_ID = /^[\w-]{1,80}$/;

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (IMG_EXT.test(e.name)) out.push(p);
  }
  return out.sort();
}

function slug(s) {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'img';
}

/**
 * Handles all images: avatar uploads, the preselected avatar gallery and custom emote images.
 * Gallery and emote images are downscaled once on startup into <dataDir>/cache.
 */
export class Media {
  constructor(config, store) {
    this.config = config;
    this.store = store;
    this.avatarDir = path.join(config.dataDir, 'avatars');
    this.cacheDir = path.join(config.dataDir, 'cache');
    fs.mkdirSync(this.avatarDir, { recursive: true });
    this.gallery = [];
    this.emotes = [];
    this.items = [];
  }

  async prepare() {
    const t0 = Date.now();
    await this.prepareItems();
    const gallery = await this.processDir(this.config.galleryDir, path.join(this.cacheDir, 'gallery'), 128, 'cover');
    this.gallery = gallery.map((g) => ({ id: g.id, name: g.name, url: `/media/gallery/${g.id}.png` }));
    const imgEmotes = await this.processDir(this.config.emotesDir, path.join(this.cacheDir, 'emotes'), 32, 'contain');
    this.emotes = [
      // an emotion makes the sender's avatar act it out on the TV (see server/emotes.js)
      ...this.config.emotes.map((spec, i) => ({ id: `e${i}`, type: 'emoji', ...parseEmojiEmote(spec) })),
      ...imgEmotes.map((x) => ({ id: `img-${x.id}`, type: 'img', name: imageEmoteName(x.rel), emotion: imageEmoteEmotion(x.rel), url: `/media/emotes/${x.id}.png` })),
    ];
    console.log(`[media] ${this.gallery.length} Galerie-Bilder, ${imgEmotes.length} Bild-Emotes vorbereitet (${Date.now() - t0} ms)`);
  }

  async processDir(src, dest, size, fit) {
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(dest, { recursive: true });
    const out = [];
    const used = new Set();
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
        console.warn(`[media] Bild übersprungen: ${file} (${e.message})`);
      }
    }
    return out;
  }

  /** Picture file of a profile: the normal face, or the selfie for an emotion (see FACE_EMOTIONS). */
  avatarPath(profileId, emotion = null) {
    return path.join(this.avatarDir, `${profileId}${emotion ? `-${emotion}` : ''}.png`);
  }

  static validEmotion(emotion) {
    return emotion == null || emotion === '' || FACE_EMOTIONS.includes(emotion);
  }

  bump(profile, emotion) {
    if (emotion) {
      profile.faces ??= {};
      profile.faces[emotion] = (profile.faces[emotion] || 0) + 1;
    } else profile.image = (profile.image || 0) + 1;
    this.store.save();
  }

  async saveAvatar(profile, buffer, emotion = null) {
    await sharp(buffer, { limitInputPixels: 40e6 })
      .rotate()
      .resize(128, 128, { fit: 'contain', background: TRANSPARENT })
      .png()
      .toFile(this.avatarPath(profile.id, emotion || null));
    this.bump(profile, emotion || null);
  }

  useGallery(profile, galleryId, emotion = null) {
    if (!SAFE_ID.test(galleryId)) return false;
    const src = path.join(this.cacheDir, 'gallery', `${galleryId}.png`);
    if (!fs.existsSync(src)) return false;
    fs.copyFileSync(src, this.avatarPath(profile.id, emotion || null));
    this.bump(profile, emotion || null);
    return true;
  }

  /** Removes one picture (emotion) or – with all = true – every picture of the profile. */
  removeAvatar(profile, emotion = null, { all = false } = {}) {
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
   * Returns [{ id, slot, name, url, price, unlock }].
   */
  async prepareItems() {
    const dest = path.join(this.cacheDir, 'items');
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(dest, { recursive: true });
    const items = [];
    for (const slot of SLOTS) {
      const dir = path.join(this.config.contentDir, 'shop', SLOT_FOLDERS[slot]);
      for (const file of walk(dir)) {
        const name = path.basename(file).replace(/\.[^.]+$/, '');
        const id = customItemId(slot, slug(name).toLowerCase());
        if (items.some((x) => x.id === id)) continue;
        const [mw, mh] = SLOT_MAX[slot];
        try {
          await sharp(file, { animated: false, limitInputPixels: 20e6 })
            .trim({ threshold: 0 })
            .resize(mw, mh, { fit: 'inside', kernel: 'nearest', withoutEnlargement: true })
            .png()
            .toFile(path.join(dest, `${id}.png`));
          items.push({ id, slot, name: name.replace(/[_-]+/g, ' '), url: `/media/items/${id}.png`, price: 0, unlock: null, custom: true });
        } catch (e) {
          console.warn(`[media] Shop-Bild übersprungen: ${file} (${e.message})`);
        }
      }
    }
    this.items = items;
    if (items.length) console.log(`[media] ${items.length} eigene Shop-Artikel vorbereitet`);
    return items;
  }

  /** Serves /media/{avatars|gallery|emotes|faces}/<id>.png (faces: "Wer bin ich?") */
  serve(res, pathname) {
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
