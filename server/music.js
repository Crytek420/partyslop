import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BUILTIN_SONGS_DIR = path.join(ROOT, 'songs');
const AUDIO_EXT = /\.(mp3|m4a|mp4|aac|ogg|oga|opus|webm|wav|flac)$/i;
const MIME = {
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg',
  '.opus': 'audio/ogg', '.webm': 'audio/webm', '.wav': 'audio/wav', '.flac': 'audio/flac',
};

/**
 * Song list format (UTF-8 *.txt):
 *   @titel: Hits der 80er
 *   @icon: 📼
 *   Interpret | Titel | Jahr | Quelle (optional) | Start in Sekunden (optional)
 * Quelle: YouTube link or video id, or the file name of an audio file in the music directory.
 */
export function parseSongFile(text, fallbackTitle = 'Songs') {
  const meta = {};
  const songs = [];
  const errors = [];
  String(text).replace(/^﻿/, '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const m = line.match(/^@([\wäöü]+)\s*:\s*(.*)$/i);
    if (m) {
      meta[m[1].toLowerCase()] = m[2].trim();
      return;
    }
    const [artist = '', title = '', yearStr = '', source = '', start = ''] = line.split('|').map((x) => x.trim());
    const year = Number(yearStr);
    if (!artist || !title) errors.push({ line: i + 1, msg: 'Interpret oder Titel fehlt' });
    else if (!Number.isInteger(year) || year < 1000 || year > 2100) errors.push({ line: i + 1, msg: `Jahr "${yearStr}" ungültig` });
    else {
      const song = { artist, title, year, source: source || null, start: start !== '' && Number.isFinite(Number(start)) ? Number(start) : null };
      song.key = songKey(song);
      songs.push(song);
    }
  });
  return {
    title: meta.titel || meta.title || fallbackTitle,
    description: meta.beschreibung || meta.description || '',
    icon: meta.icon || '🎵',
    order: Number(meta.reihenfolge || meta.order) || 100,
    songs,
    errors,
  };
}

export function songKey(s) {
  return crypto.createHash('sha1').update(`${s.artist.toLowerCase()}|${s.title.toLowerCase()}|${s.source || ''}`).digest('hex').slice(0, 16);
}

export function youtubeId(source) {
  if (!source) return null;
  if (/^[\w-]{11}$/.test(source)) return source;
  const m = source.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|music\.youtube\.com\/watch\?v=)([\w-]{11})/);
  return m ? m[1] : null;
}

function listTxt(dir) {
  const out = [];
  if (!dir || !fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listTxt(p));
    else if (/\.txt$/i.test(e.name)) out.push(p);
  }
  return out.sort();
}

function run(cmd, args, timeout = 240_000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err?.code, stdout: String(stdout || ''), stderr: String(stderr || ''), err });
    });
  });
}

/**
 * Keeps track of all songs: resolves YouTube ids and downloads audio with yt-dlp into the music
 * directory. State is persisted in <musicDir>/library.json.
 *
 * Modes: download – only downloaded/local files are played
 *        stream   – play via the YouTube embed in the host browser (ids are resolved only)
 *        auto     – download; fall back to streaming if a download fails
 */
export class MusicLibrary {
  constructor(config, onChange = () => {}) {
    this.config = config;
    this.dir = config.musicDir;
    this.onChange = onChange;
    this.file = path.join(this.dir, 'library.json');
    this.db = {};
    this.queue = [];
    this.queued = new Set();
    this.running = 0;
    this.version = null;
    this.jsRuntimeArgs = [];
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      if (fs.existsSync(this.file)) this.db = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      console.warn(`[music] ${e.message}`);
    }
    // downloads that were interrupted by a restart start over
    for (const e of Object.values(this.db)) if (e.status === 'downloading' || e.status === 'resolving') e.status = 'pending';
  }

  get mode() {
    return this.config.musicMode;
  }

  async init() {
    const { ytdlp, ytdlpUpdate } = this.config;
    if (ytdlpUpdate) {
      const u = await run(ytdlp, ['-U'], 120_000);
      console.log(`[music] yt-dlp Update: ${(u.stdout || u.stderr).trim().split('\n').pop() || 'n/a'}`);
    }
    const v = await run(ytdlp, ['--version'], 20_000);
    this.version = v.ok ? v.stdout.trim() : null;
    if (this.version) {
      const help = await run(ytdlp, ['--help'], 20_000);
      // newer yt-dlp versions need a JavaScript runtime for YouTube – node is already there
      if (help.stdout.includes('--js-runtimes')) this.jsRuntimeArgs = ['--js-runtimes', `node:${process.execPath}`];
      console.log(`[music] yt-dlp ${this.version} (Modus: ${this.mode}${this.cookiesFile() ? ', mit YouTube-Cookies' : ''})`);
    } else {
      console.warn('[music] yt-dlp nicht gefunden – nur lokale Audiodateien sind abspielbar.');
    }
    if (this.config.musicPreload && this.version) this.ensure(this.allSongs());
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try {
        fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.db, null, 1));
        fs.renameSync(`${this.file}.tmp`, this.file);
      } catch (e) {
        console.warn(`[music] ${e.message}`);
      }
    }, 500);
  }

  changed() {
    this.save();
    this.onChange();
  }

  // ---------------------------------------------------------------- lists

  loadLists() {
    const lists = [];
    for (const [dir, custom] of [[BUILTIN_SONGS_DIR, false], [this.config.songsDir, true]]) {
      for (const file of listTxt(dir)) {
        const rel = path.relative(dir, file).replace(/\.txt$/i, '');
        try {
          const parsed = parseSongFile(fs.readFileSync(file, 'utf8'), path.basename(rel).replace(/[_-]+/g, ' '));
          if (!parsed.songs.length && !parsed.errors.length) continue;
          lists.push({ id: `${custom ? 'custom' : 'builtin'}/${rel}`, custom, file, ...parsed });
          if (parsed.errors.length) console.warn(`[music] ${file}: ${parsed.errors.map((e) => `Zeile ${e.line}: ${e.msg}`).join('; ')}`);
        } catch (e) {
          console.warn(`[music] ${file}: ${e.message}`);
        }
      }
    }
    return lists.sort((a, b) => (a.custom - b.custom) || (a.order - b.order) || a.title.localeCompare(b.title, 'de'));
  }

  allSongs() {
    return this.loadLists().flatMap((l) => l.songs);
  }

  // ---------------------------------------------------------------- state

  localFile(song) {
    if (!song.source || !AUDIO_EXT.test(song.source)) return null;
    const p = path.resolve(this.dir, song.source);
    if (!p.startsWith(this.dir + path.sep) || !fs.existsSync(p)) return null;
    return p;
  }

  entry(song) {
    return this.db[song.key] || null;
  }

  status(song) {
    if (this.localFile(song)) return 'ready';
    const e = this.entry(song);
    if (!e) return 'pending';
    if (e.file && fs.existsSync(path.join(this.dir, e.file))) return 'ready';
    return e.status === 'ready' ? 'pending' : e.status;
  }

  /** Where the host can play this song from, or null. */
  playable(song) {
    const local = this.localFile(song);
    if (local) return { type: 'file', url: `/media/songs/${encodeURIComponent(path.relative(this.dir, local))}`, duration: null };
    const e = this.entry(song);
    const fileOk = e?.file && fs.existsSync(path.join(this.dir, e.file));
    const id = e?.videoId || youtubeId(song.source);
    if (this.mode !== 'stream' && fileOk) return { type: 'file', url: `/media/songs/${encodeURIComponent(e.file)}`, duration: e.duration || null };
    if (this.mode !== 'download' && id) return { type: 'youtube', videoId: id, duration: e?.duration || null };
    return null;
  }

  summary(songs) {
    let ready = 0;
    let failed = 0;
    for (const s of songs) {
      if (this.playable(s)) ready++;
      else if (this.status(s) === 'error') failed++;
    }
    return { ready, failed, total: songs.length };
  }

  info() {
    return {
      version: this.version,
      mode: this.mode,
      cookies: !!this.cookiesFile(),
      queued: this.queue.length + this.running,
    };
  }

  // ------------------------------------------------------------- yt-dlp

  cookiesFile() {
    const f = this.config.ytdlpCookies;
    return f && fs.existsSync(f) ? f : null;
  }

  baseArgs() {
    const args = ['--no-playlist', '--no-warnings', '--no-progress', ...this.jsRuntimeArgs];
    const cookies = this.cookiesFile();
    if (cookies) {
      // yt-dlp writes the cookie jar back – use a private copy so the mount can be read-only
      const copy = path.join(os.tmpdir(), 'partypack-yt-cookies.txt');
      try {
        fs.copyFileSync(cookies, copy);
        args.push('--cookies', copy);
      } catch (e) {
        console.warn(`[music] Cookies nicht lesbar: ${e.message}`);
      }
    }
    if (this.config.ytdlpArgs) args.push(...this.config.ytdlpArgs.split(/\s+/).filter(Boolean));
    return args;
  }

  target(song) {
    const id = this.entry(song)?.videoId || youtubeId(song.source);
    if (id) return `https://www.youtube.com/watch?v=${id}`;
    if (song.source && /^https?:\/\//.test(song.source)) return song.source;
    return `ytsearch1:${song.artist} - ${song.title} audio`;
  }

  /** Queue songs for resolving/downloading (whatever the mode needs). */
  ensure(songs) {
    if (!this.version) return;
    for (const s of songs) {
      if (this.queued.has(s.key) || this.localFile(s)) continue;
      const st = this.status(s);
      const e = this.entry(s);
      if (this.mode === 'stream' ? (e?.videoId || youtubeId(s.source)) : st === 'ready') continue;
      if (st === 'error' && e?.attempts >= 2) continue;
      this.queued.add(s.key);
      this.queue.push(s);
    }
    this.pump();
  }

  /** Forget errors so failed songs are retried. */
  retryFailed(songs) {
    for (const s of songs) {
      const e = this.entry(s);
      if (e?.status === 'error') {
        e.status = 'pending';
        e.attempts = 0;
      }
    }
    this.ensure(songs);
  }

  pump() {
    while (this.running < 2 && this.queue.length) {
      const song = this.queue.shift();
      this.running++;
      this.process(song).finally(() => {
        this.running--;
        this.queued.delete(song.key);
        this.changed();
        this.pump();
      });
    }
  }

  async process(song) {
    const e = (this.db[song.key] ??= { status: 'pending', attempts: 0 });
    e.artist = song.artist;
    e.title = song.title;
    e.attempts = (e.attempts || 0) + 1;
    if (this.mode === 'stream') {
      e.status = 'resolving';
      const r = await run(this.config.ytdlp, [...this.baseArgs(), '--skip-download', '--print', '%(id)s\t%(duration)s\t%(title)s', this.target(song)], 90_000);
      const [id, dur, ytTitle] = r.stdout.trim().split('\n').pop().split('\t');
      if (r.ok && /^[\w-]{11}$/.test(id)) Object.assign(e, { videoId: id, duration: Number(dur) || null, ytTitle, status: 'resolved', error: null });
      else Object.assign(e, { status: 'error', error: this.errorText(r) });
      return;
    }
    e.status = 'downloading';
    this.onChange();
    const out = path.join(this.dir, `${song.key}.%(ext)s`);
    const r = await run(this.config.ytdlp, [
      ...this.baseArgs(),
      '--no-simulate',
      '-f', 'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best',
      '--max-filesize', '60M',
      '--match-filter', 'duration < 1500',
      '-o', out,
      '--print', 'after_move:%(id)s\t%(duration)s\t%(title)s\t%(filepath)s',
      this.target(song),
    ]);
    const line = r.stdout.trim().split('\n').pop() || '';
    const [id, dur, ytTitle, filepath] = line.split('\t');
    if (r.ok && filepath && fs.existsSync(filepath)) {
      Object.assign(e, { videoId: id, duration: Number(dur) || null, ytTitle, file: path.basename(filepath), status: 'ready', error: null, at: Date.now() });
      console.log(`[music] ✓ ${song.artist} – ${song.title} (${ytTitle})`);
    } else {
      // remember the id anyway so 'auto' mode can stream
      if (/^[\w-]{11}$/.test(id || '')) e.videoId = id;
      Object.assign(e, { status: 'error', error: this.errorText(r) });
      console.warn(`[music] ✗ ${song.artist} – ${song.title}: ${e.error}`);
    }
  }

  errorText(r) {
    const lines = `${r.stderr}\n${r.err?.killed ? 'Zeitüberschreitung' : ''}`.trim().split('\n').filter((l) => /error|zeit/i.test(l));
    return (lines.pop() || r.stderr.trim().split('\n').pop() || 'unbekannter Fehler').slice(0, 300);
  }

  // -------------------------------------------------------------- serving

  /** Serves /media/songs/<file> with HTTP range support (needed for seeking). */
  serve(req, res, pathname) {
    let rel;
    try {
      rel = decodeURIComponent(pathname.replace(/^\/media\/songs\//, ''));
    } catch {
      return false;
    }
    const file = path.resolve(this.dir, rel);
    if (!file.startsWith(this.dir + path.sep) || !AUDIO_EXT.test(file) || !fs.existsSync(file)) return false;
    const size = fs.statSync(file).size;
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = String(req.headers.range || '').match(/bytes=(\d*)-(\d*)/);
    if (range) {
      let start = range[1] === '' ? size - Number(range[2]) : Number(range[1]);
      let end = range[1] !== '' && range[2] !== '' ? Number(range[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(size - 1, end);
      if (start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` });
        res.end();
        return true;
      }
      res.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' });
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' });
      fs.createReadStream(file).pipe(res);
    }
    return true;
  }
}
