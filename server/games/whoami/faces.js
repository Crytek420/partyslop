import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';

const SIZE = 96;
const RETRY_MS = 24 * 3600 * 1000;
const UA = 'Partypack/1.0 (self-hosted party game)';

/**
 * Faces for "Wer bin ich?": the portrait of a figure is looked up once (Wikipedia page image,
 * or an image named in the figure file), cropped to the head and cached as a small PNG in
 * <dataDir>/cache/faces. Served at /media/faces/<id>.png. Without a face the game simply shows
 * a plain head.
 */
export class FaceCache {
  constructor({ dataDir, faceLookup = true }, fetchImpl = globalThis.fetch) {
    this.dir = path.join(dataDir, 'cache', 'faces');
    this.lookup = faceLookup;
    this.fetch = fetchImpl;
    this.pending = new Map();
    this.queue = Promise.resolve(); // one request after the other – Wikipedia rate-limits bursts
    fs.mkdirSync(this.dir, { recursive: true });
  }

  /** Stable id of a figure's face (depends on everything that changes the picture). */
  id(fig) {
    const src = JSON.stringify([fig.image || '', fig.wiki || '', fig.image ? '' : fig.name, fig.crop || null]);
    return crypto.createHash('sha1').update(src).digest('hex').slice(0, 16);
  }

  file(fig) {
    return path.join(this.dir, `${this.id(fig)}.png`);
  }

  /** URL if the face is ready, otherwise null. */
  url(fig) {
    if (fig.noImage) return null;
    return fs.existsSync(this.file(fig)) ? `/media/faces/${this.id(fig)}.png` : null;
  }

  /** Makes sure the face is available (resolves to the URL or null, never throws). */
  ensure(fig) {
    const id = this.id(fig);
    if (fig.noImage) return Promise.resolve(null);
    if (fs.existsSync(this.file(fig))) return Promise.resolve(this.url(fig));
    if (!this.pending.has(id)) {
      const job = this.queue.then(() => this.create(fig));
      this.queue = job.catch(() => {}).then(() => sleep(250));
      this.pending.set(id, job
        .then(() => this.url(fig))
        .catch((e) => {
          console.warn(`[whoami] Kein Bild für ${fig.name}: ${e.message}`);
          // remember real misses for a day (not temporary errors like rate limits)
          if (e.permanent) fs.writeFileSync(path.join(this.dir, `${id}.missing`), String(Date.now()));
          return null;
        })
        .finally(() => this.pending.delete(id)));
    }
    return this.pending.get(id);
  }

  async create(fig) {
    const missing = path.join(this.dir, `${this.id(fig)}.missing`);
    if (fs.existsSync(missing) && Date.now() - Number(fs.readFileSync(missing, 'utf8')) < RETRY_MS) throw new Error('kürzlich nicht gefunden');
    const buf = await this.source(fig);
    await crop(buf, fig.crop, this.file(fig));
    fs.rmSync(missing, { force: true });
  }

  async source(fig) {
    if (fig.image && !/^https?:\/\//i.test(fig.image)) {
      // local file next to the figure file
      const p = path.resolve(fig.dir || '.', fig.image);
      if (!p.startsWith(path.resolve(fig.dir || '.') + path.sep)) throw new Error('ungültiger Bildpfad');
      return fs.readFileSync(p);
    }
    if (!this.lookup) throw new Error('Bildsuche ist deaktiviert (FACE_LOOKUP=0)');
    if (fig.image) return this.download(fig.image);
    const [lang, title] = parseWiki(fig.wiki || fig.name);
    const res = await this.request(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw httpError('Wikipedia', res.status);
    const info = await res.json();
    const src = info.originalimage?.source && (info.originalimage.width || 0) <= 1200 ? info.originalimage.source : info.thumbnail?.source;
    if (!src) throw Object.assign(new Error('Artikel hat kein Bild'), { permanent: true });
    // ask for a ~500px rendering instead of the default 320px thumbnail
    return this.download(src.replace(/\/(\d+)px-/, (m, w) => (Number(w) < 500 ? '/500px-' : m)));
  }

  /** fetch with a few retries on rate limiting (HTTP 429) */
  async request(url, opts) {
    for (let attempt = 0; ; attempt++) {
      const res = await this.fetch(url, opts);
      if (res.status !== 429 || attempt >= 3) return res;
      const wait = Math.min(10, Number(res.headers.get('retry-after')) || 2 * (attempt + 1));
      await sleep(wait * 1000);
    }
  }

  async download(url) {
    const res = await this.request(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw httpError('Download', res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 15e6) throw new Error('Bild zu groß');
    return buf;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpError(what, status) {
  return Object.assign(new Error(`${what} ${status}`), { permanent: status === 404 });
}

export function parseWiki(s) {
  const m = String(s).match(/^([a-z]{2,3}):(.+)$/);
  return m ? [m[1], m[2].trim()] : ['en', String(s).trim()];
}

/**
 * Crops the head out of a portrait. Default: a square of 70 % of the width, horizontally
 * centred, starting a little below the top – fits most Wikipedia portraits. `c` = [cx, top, size]
 * as fractions of the image width/height overrides it.
 */
export async function crop(buf, c, out) {
  const img = sharp(buf, { limitInputPixels: 80e6 }).rotate();
  const { width: w, height: h } = await img.metadata();
  if (!w || !h) throw new Error('kein Bild');
  let size;
  let left;
  let top;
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
