/**
 * Karaoke songs: UltraStar folders (song.txt + audio file) from the repository (public domain
 * demo songs) and from the mounted folder /content/karaoke. Every top level folder is one song
 * list in the settings; songs lying directly in the root folder form the list "Meine Songs".
 */
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { builtinDir, contentKey, listTxt, type ParseError } from '../../content.ts';
import { AUDIO_EXT, sendAudio } from '../../music.ts';
import { decodeText, parseUltraStar, type ParsedSong } from './ultrastar.ts';

export const BUILTIN_DIR = builtinDir('karaoke');

export interface KaraokeSong extends ParsedSong {
  key: string;
  file: string;
  /** absolute path of the audio file (null: the TV plays a chiptune version of the melody) */
  audioPath: string | null;
  custom: boolean;
}

export interface KaraokeSet {
  id: string;
  custom: boolean;
  file: string;
  title: string;
  description: string;
  icon: string;
  order: number;
  errors: ParseError[];
  songs: KaraokeSong[];
}

const TITLES: Record<string, string> = { kinderlieder: 'Kinderlieder (Demo)' };
/** key → audio file, for /media/karaoke/<key> (filled by loadSongSets) */
const audioFiles = new Map<string, string>();

const pretty = (s: string) => s.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export function loadSongSets(customDir: string | null): KaraokeSet[] {
  const sets = new Map<string, KaraokeSet>();
  for (const [dir, custom] of [
    [BUILTIN_DIR, false],
    [customDir, true],
  ] as const) {
    if (!dir) continue;
    for (const file of listTxt(dir)) {
      let song: ParsedSong;
      try {
        song = parseUltraStar(decodeText(fs.readFileSync(file)));
      } catch (e) {
        console.warn(`[karaoke] ${file}: ${(e as Error).message}`);
        continue;
      }
      const rel = path.relative(dir, file);
      const folder = rel.includes(path.sep) ? rel.split(path.sep)[0] : '';
      const setId = `${custom ? 'custom' : 'builtin'}/${folder || '_'}`;
      if (!sets.has(setId)) {
        sets.set(setId, {
          id: setId,
          custom,
          file: path.join(dir, folder),
          title: TITLES[folder] || (folder ? pretty(folder) : 'Meine Songs'),
          description: '',
          icon: custom ? '🎤' : '🐥',
          order: 0,
          errors: [],
          songs: [],
        });
      }
      const set = sets.get(setId)!;
      if (!song.parts.length || !song.title || song.errors.some((e) => e.startsWith('#BPM'))) {
        set.errors.push({ line: 0, msg: `${path.basename(file)}: ${song.errors.join(', ')}` });
        console.warn(`[karaoke] ${file}: ${song.errors.join(', ')}`);
        continue;
      }
      let audioPath: string | null = null;
      if (song.audio) {
        const p = path.resolve(path.dirname(file), song.audio);
        if (p.startsWith(path.dirname(file)) && AUDIO_EXT.test(p) && fs.existsSync(p))
          audioPath = p;
        else
          set.errors.push({
            line: 0,
            msg: `${path.basename(file)}: Audiodatei „${song.audio}“ fehlt – spiele die Melodie`,
          });
      }
      const key = contentKey(`${custom}:${rel}`);
      if (audioPath) audioFiles.set(key, audioPath);
      set.songs.push({ ...song, key, file, audioPath, custom });
    }
  }
  for (const s of sets.values()) {
    s.songs.sort(
      (a, b) => a.artist.localeCompare(b.artist, 'de') || a.title.localeCompare(b.title, 'de'),
    );
    s.description =
      s.songs
        .slice(0, 3)
        .map((x) => x.title)
        .join(', ') + (s.songs.length > 3 ? ' …' : '');
  }
  return [...sets.values()]
    .filter((s) => s.songs.length)
    .sort((a, b) => Number(a.custom) - Number(b.custom) || a.title.localeCompare(b.title, 'de'));
}

export const audioUrl = (song: KaraokeSong) =>
  song.audioPath ? `/media/karaoke/${song.key}` : null;

/** GET /media/karaoke/<key> (host port only). */
export function serveKaraokeAudio(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
): boolean {
  const file = audioFiles.get(pathname.replace(/^\/media\/karaoke\//, ''));
  if (!file || !fs.existsSync(file)) return false;
  sendAudio(req, res, file);
  return true;
}
