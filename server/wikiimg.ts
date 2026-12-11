import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const RETRY_MS = 24 * 3600 * 1000;
const UA = 'PartySlop/1.0 (self-hosted party game)';

/** Something with a picture: a figure, a place … */
export interface ImageItem {
  name: string;
  /** "de:Titel" */
  wiki?: string | null;
  /** "file.png" next to the content file, or "https://…" */
  image?: string | null;
  /** folder of the content file */
  dir?: string;
  noImage?: boolean;
}

export interface WikiImageOptions<T extends ImageItem> {
  dir: string;
  urlBase: string;
  lookup?: boolean;
  tag?: string;
  /** converts the downloaded picture and writes it to outFile */
  render: (buf: Buffer, item: T, outFile: string) => Promise<unknown>;
  /** what identifies the picture (default: image, wiki, name) */
  key?: ((it: T) => unknown) | null;
}

type LookupError = Error & { permanent?: boolean };

/**
 * Looks up pictures once (Wikipedia page image, a URL or a local file next to the content
 * file), converts them with `render(buf, item, outFile)` and caches the result as PNG in `dir`.
 * Served at `${urlBase}/<id>.png`. Used for the faces of "Wer bin ich?" and the photos of
 * "Kartenraten". Requests run one after the other – Wikipedia rate-limits bursts.
 *
 * Items: { name, wiki?: "de:Titel", image?: "file.png" | "https://…", dir?, noImage? }
 */
export class WikiImageCache<T extends ImageItem = ImageItem> {
  dir: string;
  urlBase: string;
  lookup: boolean;
  tag: string;
  render: WikiImageOptions<T>['render'];
  key: (it: T) => unknown;
  fetch: typeof globalThis.fetch;
  pending = new Map<string, Promise<string | null>>();
  queue: Promise<unknown> = Promise.resolve();

  constructor(
    { dir, urlBase, lookup = true, tag = 'images', render, key = null }: WikiImageOptions<T>,
    fetchImpl = globalThis.fetch,
  ) {
    this.dir = dir;
    this.urlBase = urlBase;
    this.lookup = lookup;
    this.tag = tag;
    this.render = render;
    this.key = key || ((it) => [it.image || '', it.wiki || '', it.image ? '' : it.name]);
    this.fetch = fetchImpl;
    fs.mkdirSync(this.dir, { recursive: true });
  }

  /** Stable id of an item's picture (depends on everything that changes the picture). */
  id(it: T): string {
    return crypto
      .createHash('sha1')
      .update(JSON.stringify(this.key(it)))
      .digest('hex')
      .slice(0, 16);
  }

  file(it: T): string {
    return path.join(this.dir, `${this.id(it)}.png`);
  }

  /** URL if the picture is ready, otherwise null. */
  url(it: T): string | null {
    if (it.noImage) return null;
    return fs.existsSync(this.file(it)) ? `${this.urlBase}/${this.id(it)}.png` : null;
  }

  /** Makes sure the picture is available (resolves to the URL or null, never throws). */
  ensure(it: T): Promise<string | null> {
    const id = this.id(it);
    if (it.noImage) return Promise.resolve(null);
    if (fs.existsSync(this.file(it))) return Promise.resolve(this.url(it));
    if (!this.pending.has(id)) {
      const job = this.queue.then(() => this.create(it));
      this.queue = job.catch(() => {}).then(() => sleep(250));
      this.pending.set(
        id,
        job
          .then(() => this.url(it))
          .catch((e: LookupError) => {
            console.warn(`[${this.tag}] Kein Bild für ${it.name}: ${e.message}`);
            // remember real misses for a day (not temporary errors like rate limits)
            if (e.permanent)
              fs.writeFileSync(path.join(this.dir, `${id}.missing`), String(Date.now()));
            return null;
          })
          .finally(() => this.pending.delete(id)),
      );
    }
    return this.pending.get(id)!;
  }

  async create(it: T) {
    const missing = path.join(this.dir, `${this.id(it)}.missing`);
    if (fs.existsSync(missing) && Date.now() - Number(fs.readFileSync(missing, 'utf8')) < RETRY_MS)
      throw new Error('kürzlich nicht gefunden');
    const buf = await this.source(it);
    await this.render(buf, it, this.file(it));
    fs.rmSync(missing, { force: true });
  }

  async source(it: T): Promise<Buffer> {
    if (it.image && !/^https?:\/\//i.test(it.image)) {
      // local file next to the content file
      const p = path.resolve(it.dir || '.', it.image);
      if (!p.startsWith(path.resolve(it.dir || '.') + path.sep))
        throw new Error('ungültiger Bildpfad');
      return fs.readFileSync(p);
    }
    if (!this.lookup) throw new Error('Bildsuche ist deaktiviert');
    if (it.image) return this.download(it.image);
    const [lang, title] = parseWiki(it.wiki || it.name);
    const res = await this.request(
      `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`,
      {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!res.ok) throw httpError('Wikipedia', res.status);
    const info = (await res.json()) as {
      originalimage?: { source: string; width?: number };
      thumbnail?: { source: string };
    };
    const src =
      info.originalimage?.source && (info.originalimage.width || 0) <= 1200
        ? info.originalimage.source
        : info.thumbnail?.source;
    if (!src) throw Object.assign(new Error('Artikel hat kein Bild'), { permanent: true });
    // ask for a ~500px rendering instead of the default 320px thumbnail
    return this.download(src.replace(/\/(\d+)px-/, (m, w) => (Number(w) < 500 ? '/500px-' : m)));
  }

  /** fetch with a few retries on rate limiting (HTTP 429) */
  async request(url: string, opts: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const res = await this.fetch(url, opts);
      if (res.status !== 429 || attempt >= 3) return res;
      const wait = Math.min(10, Number(res.headers.get('retry-after')) || 2 * (attempt + 1));
      await sleep(wait * 1000);
    }
  }

  async download(url: string): Promise<Buffer> {
    const res = await this.request(url, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw httpError('Download', res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 15e6) throw new Error('Bild zu groß');
    return buf;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function httpError(what: string, status: number): LookupError {
  return Object.assign(new Error(`${what} ${status}`), { permanent: status === 404 });
}

export function parseWiki(s: string): [string, string] {
  const m = String(s).match(/^([a-z]{2,3}):(.+)$/);
  return m ? [m[1], m[2].trim()] : ['en', String(s).trim()];
}
