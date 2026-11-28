import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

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
  }

  async prepare() {
    const t0 = Date.now();
    const gallery = await this.processDir(this.config.galleryDir, path.join(this.cacheDir, 'gallery'), 128, 'cover');
    this.gallery = gallery.map((g) => ({ id: g.id, name: g.name, url: `/media/gallery/${g.id}.png` }));
    const imgEmotes = await this.processDir(this.config.emotesDir, path.join(this.cacheDir, 'emotes'), 32, 'contain');
    this.emotes = [
      ...this.config.emotes.map((value, i) => ({ id: `e${i}`, type: 'emoji', value })),
      ...imgEmotes.map((x) => ({ id: `img-${x.id}`, type: 'img', name: x.name, url: `/media/emotes/${x.id}.png` })),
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
        out.push({ id, name: path.basename(rel) });
      } catch (e) {
        console.warn(`[media] Bild übersprungen: ${file} (${e.message})`);
      }
    }
    return out;
  }

  avatarPath(profileId) {
    return path.join(this.avatarDir, `${profileId}.png`);
  }

  async saveAvatar(profile, buffer) {
    await sharp(buffer, { limitInputPixels: 40e6 })
      .rotate()
      .resize(128, 128, { fit: 'contain', background: TRANSPARENT })
      .png()
      .toFile(this.avatarPath(profile.id));
    profile.image = (profile.image || 0) + 1;
    this.store.save();
  }

  useGallery(profile, galleryId) {
    if (!SAFE_ID.test(galleryId)) return false;
    const src = path.join(this.cacheDir, 'gallery', `${galleryId}.png`);
    if (!fs.existsSync(src)) return false;
    fs.copyFileSync(src, this.avatarPath(profile.id));
    profile.image = (profile.image || 0) + 1;
    this.store.save();
    return true;
  }

  removeAvatar(profile) {
    fs.rmSync(this.avatarPath(profile.id), { force: true });
    profile.image = 0;
    this.store.save();
  }

  /** Serves /media/{avatars|gallery|emotes|faces}/<id>.png (faces: "Wer bin ich?") */
  serve(res, pathname) {
    const m = pathname.match(/^\/media\/(avatars|gallery|emotes|faces|maps|photos)\/([\w-]+)\.png$/);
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
