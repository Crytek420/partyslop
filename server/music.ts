import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { builtinDir, loadTextSets, type ParseError } from './content.ts';
import type { Config } from './config.ts';
import type {
  AdminMusic,
  AdminMusicCookies,
  AdminMusicSong,
  AdminMusicTest,
} from '../shared/protocol.ts';

export interface Song {
  artist: string;
  title: string;
  year: number;
  /** YouTube link/id or an audio file in the music directory */
  source: string | null;
  /** start offset in seconds */
  start: number | null;
  key: string;
}

export interface SongList {
  title: string;
  description: string;
  icon: string;
  order: number;
  songs: Song[];
  errors: ParseError[];
}

export type SongStatus = 'pending' | 'resolving' | 'resolved' | 'downloading' | 'ready' | 'error';

/** library.json: what we know about each song. */
interface LibraryEntry {
  status: SongStatus;
  attempts: number;
  artist?: string;
  title?: string;
  videoId?: string;
  duration?: number | null;
  ytTitle?: string;
  file?: string;
  error?: string | null;
  at?: number;
  /** the video was picked on the admin page */
  manual?: boolean;
}

/** Where the host plays a song from. */
export type Playable =
  | { type: 'file'; url: string; duration: number | null }
  | { type: 'youtube'; videoId: string; duration: number | null };

interface RunResult {
  ok: boolean;
  code?: number | string | null;
  stdout: string;
  stderr: string;
  err: (Error & { killed?: boolean }) | null;
}

export const BUILTIN_SONGS_DIR = builtinDir('songs');
export const AUDIO_EXT = /\.(mp3|m4a|mp4|aac|ogg|oga|opus|webm|wav|flac)$/i;
const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.webm': 'audio/webm',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
};

/**
 * Song list format (UTF-8 *.txt):
 *   @titel: Hits der 80er
 *   @icon: 📼
 *   Interpret | Titel | Jahr | Quelle (optional) | Start in Sekunden (optional)
 * Quelle: YouTube link or video id, or the file name of an audio file in the music directory.
 */
export function parseSongFile(text: string, fallbackTitle = 'Songs'): SongList {
  const meta: Record<string, string> = {};
  const songs: Song[] = [];
  const errors: ParseError[] = [];
  String(text)
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.startsWith('#')) return;
      const m = line.match(/^@([\wäöü]+)\s*:\s*(.*)$/i);
      if (m) {
        meta[m[1].toLowerCase()] = m[2].trim();
        return;
      }
      const [artist = '', title = '', yearStr = '', source = '', start = ''] = line
        .split('|')
        .map((x) => x.trim());
      const year = Number(yearStr);
      if (!artist || !title) errors.push({ line: i + 1, msg: 'Interpret oder Titel fehlt' });
      else if (!Number.isInteger(year) || year < 1000 || year > 2100)
        errors.push({ line: i + 1, msg: `Jahr "${yearStr}" ungültig` });
      else {
        const fields = {
          artist,
          title,
          year,
          source: source || null,
          start: start !== '' && Number.isFinite(Number(start)) ? Number(start) : null,
        };
        songs.push({ ...fields, key: songKey(fields) });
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

export function songKey(s: Pick<Song, 'artist' | 'title' | 'source'>): string {
  return crypto
    .createHash('sha1')
    .update(`${s.artist.toLowerCase()}|${s.title.toLowerCase()}|${s.source || ''}`)
    .digest('hex')
    .slice(0, 16);
}

export function youtubeId(source: string | null | undefined): string | null {
  if (!source) return null;
  if (/^[\w-]{11}$/.test(source)) return source;
  const m = source.match(
    /(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|music\.youtube\.com\/watch\?v=)([\w-]{11})/,
  );
  return m ? m[1] : null;
}

/** yt-dlp's errors when YouTube wants a logged-in (adult) account */
export const AGE_ERROR = /confirm your age|inappropriate for some users|age[- ]restricted/i;

/** One cookie of a Netscape cookies.txt. */
interface Cookie {
  domain: string;
  name: string;
  /** seconds, 0 = session cookie */
  expires: number;
}

/** Cookies that only a logged-in YouTube/Google account has. */
const LOGIN_COOKIES = new Set(['LOGIN_INFO', 'SID', 'SAPISID', '__Secure-1PSID', '__Secure-3PSID']);
const isYouTube = (domain: string) => /(^|\.)(youtube|google)\.com$/i.test(domain);

/** Parses a Netscape cookies.txt (what yt-dlp --cookies reads and writes). */
export function parseCookies(text: string): Cookie[] {
  const out: Cookie[] = [];
  for (let line of text.split(/\r?\n/)) {
    // "#HttpOnly_" marks a cookie, every other "#" line is a comment
    if (line.startsWith('#HttpOnly_')) line = line.slice('#HttpOnly_'.length);
    else if (line.startsWith('#') || !line.trim()) continue;
    const f = line.split('\t');
    if (f.length < 7 || !f[0] || !f[5] || !/^-?\d+(\.\d+)?$/.test(f[4])) continue;
    out.push({ domain: f[0].replace(/^\./, ''), name: f[5], expires: Number(f[4]) });
  }
  return out;
}

/** What the admin page shows about a cookies.txt. */
export function cookieSummary(text: string) {
  const all = parseCookies(text);
  const yt = all.filter((c) => isYouTube(c.domain));
  const login = yt.filter((c) => LOGIN_COOKIES.has(c.name));
  const expiries = login.map((c) => c.expires).filter((e) => e > 0);
  return {
    count: all.length,
    youtube: yt.length,
    loggedIn: login.length > 0,
    expiresAt: expiries.length ? Math.min(...expiries) * 1000 : null,
  };
}

function run(cmd: string, args: string[], timeout = 240_000): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        code: err?.code,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
        err,
      });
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
  config: Config;
  dir: string;
  onChange: () => void;
  file: string;
  db: Record<string, LibraryEntry> = {};
  queue: Song[] = [];
  queued = new Set<string>();
  running = 0;
  /** yt-dlp version (null = not installed) */
  version: string | null = null;
  jsRuntimeArgs: string[] = [];
  /** the last cookie test of the admin page */
  test: AdminMusicTest | null = null;
  /** private dir (0700) for the per-run cookie copies */
  cookieDir: string | null = null;
  cookieSeq = 0;
  saveTimer?: NodeJS.Timeout;

  constructor(config: Config, onChange: () => void = () => {}) {
    this.config = config;
    this.dir = config.musicDir;
    this.onChange = onChange;
    this.file = path.join(this.dir, 'library.json');
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      if (fs.existsSync(this.file)) this.db = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      console.warn(`[music] ${(e as Error).message}`);
    }
    // downloads that were interrupted by a restart start over
    for (const e of Object.values(this.db))
      if (e.status === 'downloading' || e.status === 'resolving') e.status = 'pending';
  }

  get mode() {
    return this.config.musicMode;
  }

  async init() {
    const { ytdlp, ytdlpUpdate } = this.config;
    if (ytdlpUpdate) {
      const u = await run(ytdlp, ['-U'], 120_000);
      console.log(
        `[music] yt-dlp Update: ${(u.stdout || u.stderr).trim().split('\n').pop() || 'n/a'}`,
      );
    }
    const v = await run(ytdlp, ['--version'], 20_000);
    this.version = v.ok ? v.stdout.trim() : null;
    if (this.version) {
      const help = await run(ytdlp, ['--help'], 20_000);
      // newer yt-dlp versions need a JavaScript runtime for YouTube – node is already there
      if (help.stdout.includes('--js-runtimes'))
        this.jsRuntimeArgs = ['--js-runtimes', `node:${process.execPath}`];
      console.log(
        `[music] yt-dlp ${this.version} (Modus: ${this.mode}${this.cookiesFile() ? ', mit YouTube-Cookies' : ''})`,
      );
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
        console.warn(`[music] ${(e as Error).message}`);
      }
    }, 500);
  }

  changed() {
    this.save();
    this.onChange();
  }

  // ---------------------------------------------------------------- lists

  loadLists() {
    return loadTextSets(BUILTIN_SONGS_DIR, this.config.songsDir, parseSongFile, {
      field: 'songs',
      tag: 'music',
    });
  }

  allSongs(): Song[] {
    return this.loadLists().flatMap((l) => l.songs);
  }

  // ---------------------------------------------------------------- state

  localFile(song: Song): string | null {
    if (!song.source || !AUDIO_EXT.test(song.source)) return null;
    const p = path.resolve(this.dir, song.source);
    if (!p.startsWith(this.dir + path.sep) || !fs.existsSync(p)) return null;
    return p;
  }

  entry(song: Song): LibraryEntry | null {
    return this.db[song.key] || null;
  }

  status(song: Song): SongStatus {
    if (this.localFile(song)) return 'ready';
    const e = this.entry(song);
    if (!e) return 'pending';
    if (e.file && fs.existsSync(path.join(this.dir, e.file))) return 'ready';
    return e.status === 'ready' ? 'pending' : e.status;
  }

  /** Where the host can play this song from, or null. */
  playable(song: Song): Playable | null {
    const local = this.localFile(song);
    if (local)
      return {
        type: 'file',
        url: `/media/songs/${encodeURIComponent(path.relative(this.dir, local))}`,
        duration: null,
      };
    const e = this.entry(song);
    const fileOk = e?.file && fs.existsSync(path.join(this.dir, e.file));
    const id = e?.videoId || youtubeId(song.source);
    if (this.mode !== 'stream' && fileOk && e?.file)
      return {
        type: 'file',
        url: `/media/songs/${encodeURIComponent(e.file)}`,
        duration: e.duration || null,
      };
    if (this.mode !== 'download' && id)
      return { type: 'youtube', videoId: id, duration: e?.duration || null };
    return null;
  }

  summary(songs: Song[]): { ready: number; failed: number; total: number } {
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

  /** Cookies uploaded on the admin page – they win over the YTDLP_COOKIES file. */
  uploadedCookiesFile(): string | null {
    return this.config.dataDir ? path.join(this.config.dataDir, 'youtube-cookies.txt') : null;
  }

  cookieSource(): 'admin' | 'config' | null {
    const up = this.uploadedCookiesFile();
    if (up && fs.existsSync(up)) return 'admin';
    const f = this.config.ytdlpCookies;
    return f && fs.existsSync(f) ? 'config' : null;
  }

  cookiesFile(): string | null {
    const src = this.cookieSource();
    return src === 'admin' ? this.uploadedCookiesFile() : src ? this.config.ytdlpCookies : null;
  }

  cookieInfo(): AdminMusicCookies {
    const file = this.cookiesFile();
    const base = {
      source: this.cookieSource(),
      configPath: this.config.ytdlpCookies,
      updatedAt: null,
      count: 0,
      youtube: 0,
      loggedIn: false,
      expiresAt: null,
    };
    if (!file) return base;
    try {
      return {
        ...base,
        updatedAt: fs.statSync(file).mtimeMs,
        ...cookieSummary(fs.readFileSync(file, 'utf8')),
      };
    } catch {
      return base;
    }
  }

  /** Saves cookies pasted/uploaded on the admin page (Netscape format, must contain YouTube). */
  setCookies(text: string): 'ok' | 'empty' | 'format' | 'no_youtube' | 'no_dir' {
    const file = this.uploadedCookiesFile();
    if (!file) return 'no_dir';
    if (!text.trim()) return 'empty';
    const sum = cookieSummary(text);
    if (!sum.count) return 'format';
    if (!sum.youtube) return 'no_youtube';
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const body = text.startsWith('# Netscape') ? text : `# Netscape HTTP Cookie File\n${text}`;
    fs.writeFileSync(`${file}.tmp`, body.endsWith('\n') ? body : `${body}\n`, { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
    this.test = null;
    // songs that failed without (working) cookies get another chance
    this.retryFailed(this.allSongs());
    return 'ok';
  }

  /** Removes the uploaded cookies (the YTDLP_COOKIES file is never touched). */
  removeCookies(): boolean {
    const file = this.uploadedCookiesFile();
    if (!file || !fs.existsSync(file)) return false;
    fs.rmSync(file);
    this.test = null;
    return true;
  }

  /** Asks YouTube for one video with the current cookies: does it work, is it Premium? */
  async testCookies(): Promise<AdminMusicTest> {
    const t0 = Date.now();
    const cookies = !!this.cookiesFile();
    const done = (r: Omit<AdminMusicTest, 'at' | 'ms' | 'cookies'>) =>
      (this.test = { at: Date.now(), ms: Date.now() - t0, cookies, ...r });
    if (!this.version) return done({ ok: false, premium: false, error: 'yt-dlp missing' });
    // an age-restricted song that failed only loads when YouTube accepts the login – the best test;
    // otherwise a video we know, or a famous one that won't disappear
    const entries = Object.values(this.db);
    const age = entries.find(
      (e) => e.videoId && e.status === 'error' && AGE_ERROR.test(e.error ?? ''),
    );
    const known = age?.videoId || entries.find((e) => e.videoId)?.videoId;
    const ageCheck = !!age;
    const r = await run(
      this.config.ytdlp,
      [
        ...this.baseArgs(),
        '--skip-download',
        '-J',
        `https://www.youtube.com/watch?v=${known || 'dQw4w9WgXcQ'}`,
      ],
      90_000,
    );
    if (!r.ok) return done({ ok: false, premium: false, ageCheck, error: this.errorText(r) });
    try {
      const info = JSON.parse(r.stdout) as {
        title?: string;
        formats?: { format_id?: string; format_note?: string }[];
      };
      // YouTube only lists its 256 kbit/s "Premium" audio for Premium accounts
      const premium = (info.formats ?? []).some(
        (f) => /premium/i.test(f.format_note ?? '') || f.format_id === '141',
      );
      return done({ ok: true, premium, ageCheck, videoTitle: info.title });
    } catch {
      return done({ ok: false, premium: false, error: 'yt-dlp: unreadable answer' });
    }
  }

  /** yt-dlp -U (works for the standalone binary, not for pip/distro installs). */
  async updateYtdlp(): Promise<{ ok: boolean; message: string; version: string | null }> {
    const u = await run(this.config.ytdlp, ['-U'], 120_000);
    const message = (u.stdout || u.stderr).trim().split('\n').pop() || '';
    const v = await run(this.config.ytdlp, ['--version'], 20_000);
    if (v.ok) this.version = v.stdout.trim();
    this.onChange();
    return { ok: u.ok, message, version: this.version };
  }

  /**
   * An admin action on one song: retry (after an error), redownload (forget the found video and
   * search again) or video (download this YouTube video instead).
   */
  songAction(
    key: string,
    action: 'retry' | 'redownload' | 'video',
    video?: string,
  ): 'ok' | 'not_found' | 'busy' | 'bad_video' | 'local' {
    const song = this.allSongs().find((s) => s.key === key);
    if (!song) return 'not_found';
    if (this.localFile(song)) return 'local';
    if (this.queued.has(key)) return 'busy';
    const e = this.entry(song);
    if (action === 'retry') {
      if (e) Object.assign(e, { status: 'pending', attempts: 0, error: null });
    } else {
      const id = action === 'video' ? youtubeId(video) : null;
      if (action === 'video' && !id) return 'bad_video';
      if (e?.file) {
        const f = path.resolve(this.dir, e.file);
        if (f.startsWith(this.dir + path.sep)) fs.rmSync(f, { force: true });
      }
      if (id)
        this.db[key] = {
          // streaming needs nothing but the id
          status: this.mode === 'stream' ? 'resolved' : 'pending',
          attempts: 0,
          artist: song.artist,
          title: song.title,
          videoId: id,
          manual: true,
        };
      else delete this.db[key];
    }
    this.changed();
    this.ensure([song]);
    return 'ok';
  }

  /** Everything the admin page shows about the songs. */
  admin(): AdminMusic {
    const lists = this.loadLists();
    const seen = new Set<string>();
    const songs: AdminMusicSong[] = [];
    let bytes = 0;
    for (const l of lists) {
      for (const s of l.songs) {
        if (seen.has(s.key)) continue;
        seen.add(s.key);
        const e = this.entry(s);
        const local = this.localFile(s);
        const p = this.playable(s);
        let size = 0;
        if (e?.file) {
          try {
            size = fs.statSync(path.join(this.dir, e.file)).size;
          } catch {
            /* not downloaded (any more) */
          }
        }
        bytes += size;
        songs.push({
          key: s.key,
          artist: s.artist,
          title: s.title,
          year: s.year,
          list: l.title,
          status: this.status(s),
          play: local ? 'local' : (p?.type ?? null),
          videoId: e?.videoId || youtubeId(s.source),
          ytTitle: e?.ytTitle ?? null,
          duration: e?.duration ?? null,
          manual: !!e?.manual,
          error: e?.status === 'error' ? (e.error ?? null) : null,
          attempts: e?.attempts ?? 0,
          bytes: size,
        });
      }
    }
    return {
      version: this.version,
      mode: this.mode,
      preload: !!this.config.musicPreload,
      queued: this.queue.length,
      running: this.running,
      bytes,
      cookies: this.cookieInfo(),
      test: this.test,
      lists: lists.map((l) => ({
        title: l.title,
        icon: l.icon,
        ...this.summary(l.songs),
      })),
      songs,
    };
  }

  /**
   * yt-dlp writes the cookie jar back, so every run gets its own private copy (the mount can stay
   * read-only). One shared copy was a race: two downloads run in parallel, and a run that started
   * while another one rewrote the file read it half written – and went to YouTube logged out
   * ("Sign in to confirm your age / that you're not a bot" for some songs only).
   */
  cookieCopy(cookies: string): string {
    if (!this.cookieDir || !fs.existsSync(this.cookieDir))
      this.cookieDir = fs.mkdtempSync(path.join(os.tmpdir(), 'partyslop-yt-cookies-'));
    // copies of finished runs (a run takes at most a few minutes)
    const old = Date.now() - 60 * 60_000;
    for (const f of fs.readdirSync(this.cookieDir)) {
      const p = path.join(this.cookieDir, f);
      try {
        if (fs.statSync(p).mtimeMs < old) fs.rmSync(p, { force: true });
      } catch {
        /* removed meanwhile */
      }
    }
    const copy = path.join(this.cookieDir, `${++this.cookieSeq}.txt`);
    fs.copyFileSync(cookies, copy);
    fs.chmodSync(copy, 0o600);
    return copy;
  }

  baseArgs(): string[] {
    const args = ['--no-playlist', '--no-warnings', '--no-progress', ...this.jsRuntimeArgs];
    const cookies = this.cookiesFile();
    if (cookies) {
      try {
        args.push('--cookies', this.cookieCopy(cookies));
      } catch (e) {
        console.warn(`[music] Cookies nicht lesbar: ${(e as Error).message}`);
      }
    }
    if (this.config.ytdlpArgs) args.push(...this.config.ytdlpArgs.split(/\s+/).filter(Boolean));
    return args;
  }

  target(song: Song): string {
    const id = this.entry(song)?.videoId || youtubeId(song.source);
    if (id) return `https://www.youtube.com/watch?v=${id}`;
    if (song.source && /^https?:\/\//.test(song.source)) return song.source;
    return `ytsearch1:${song.artist} - ${song.title} audio`;
  }

  /** Queue songs for resolving/downloading (whatever the mode needs). */
  ensure(songs: Song[]) {
    if (!this.version) return;
    for (const s of songs) {
      if (this.queued.has(s.key) || this.localFile(s)) continue;
      const st = this.status(s);
      const e = this.entry(s);
      if (this.mode === 'stream' ? e?.videoId || youtubeId(s.source) : st === 'ready') continue;
      if (st === 'error' && (e?.attempts ?? 0) >= 2) continue;
      this.queued.add(s.key);
      this.queue.push(s);
    }
    this.pump();
  }

  /** Forget errors so failed songs are retried. */
  retryFailed(songs: Song[]) {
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
      const song = this.queue.shift()!;
      this.running++;
      this.process(song).finally(() => {
        this.running--;
        this.queued.delete(song.key);
        this.changed();
        this.pump();
      });
    }
  }

  async process(song: Song) {
    const e: LibraryEntry = (this.db[song.key] ??= { status: 'pending', attempts: 0 });
    e.artist = song.artist;
    e.title = song.title;
    e.attempts = (e.attempts || 0) + 1;
    if (this.mode === 'stream') {
      e.status = 'resolving';
      const r = await run(
        this.config.ytdlp,
        [
          ...this.baseArgs(),
          '--skip-download',
          '--print',
          '%(id)s\t%(duration)s\t%(title)s',
          this.target(song),
        ],
        90_000,
      );
      const [id, dur, ytTitle] = (r.stdout.trim().split('\n').pop() || '').split('\t');
      if (r.ok && /^[\w-]{11}$/.test(id))
        Object.assign(e, {
          videoId: id,
          duration: Number(dur) || null,
          ytTitle,
          status: 'resolved',
          error: null,
        });
      else Object.assign(e, { status: 'error', error: this.errorText(r) });
      return;
    }
    e.status = 'downloading';
    this.onChange();
    const out = path.join(this.dir, `${song.key}.%(ext)s`);
    const r = await run(this.config.ytdlp, [
      ...this.baseArgs(),
      '--no-simulate',
      '-f',
      'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best',
      '--max-filesize',
      '60M',
      '--match-filter',
      'duration < 1500',
      '-o',
      out,
      '--print',
      'after_move:%(id)s\t%(duration)s\t%(title)s\t%(filepath)s',
      this.target(song),
    ]);
    const line = r.stdout.trim().split('\n').pop() || '';
    const [id, dur, ytTitle, filepath] = line.split('\t');
    if (r.ok && filepath && fs.existsSync(filepath)) {
      Object.assign(e, {
        videoId: id,
        duration: Number(dur) || null,
        ytTitle,
        file: path.basename(filepath),
        status: 'ready',
        error: null,
        at: Date.now(),
      });
      console.log(`[music] ✓ ${song.artist} – ${song.title} (${ytTitle})`);
    } else {
      // remember the id anyway so 'auto' mode can stream
      if (/^[\w-]{11}$/.test(id || '')) e.videoId = id;
      Object.assign(e, { status: 'error', error: this.errorText(r) });
      console.warn(`[music] ✗ ${song.artist} – ${song.title}: ${e.error}`);
    }
  }

  errorText(r: RunResult): string {
    const lines = `${r.stderr}\n${r.err?.killed ? 'Zeitüberschreitung' : ''}`
      .trim()
      .split('\n')
      .filter((l) => /error|zeit/i.test(l));
    return (lines.pop() || r.stderr.trim().split('\n').pop() || 'unbekannter Fehler').slice(0, 300);
  }

  // -------------------------------------------------------------- serving

  /** Serves /media/songs/<file> with HTTP range support (needed for seeking). */
  serve(req: IncomingMessage, res: ServerResponse, pathname: string): boolean {
    let rel: string;
    try {
      rel = decodeURIComponent(pathname.replace(/^\/media\/songs\//, ''));
    } catch {
      return false;
    }
    const file = path.resolve(this.dir, rel);
    if (!file.startsWith(this.dir + path.sep) || !AUDIO_EXT.test(file) || !fs.existsSync(file))
      return false;
    sendAudio(req, res, file);
    return true;
  }
}

/** Streams an audio file with HTTP range support (seeking in <audio>). */
export function sendAudio(req: IncomingMessage, res: ServerResponse, file: string) {
  {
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
        return;
      }
      res.writeHead(206, {
        'Content-Type': type,
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache',
      });
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': size,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache',
      });
      fs.createReadStream(file).pipe(res);
    }
  }
}
