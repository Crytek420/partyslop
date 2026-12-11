/**
 * UltraStar song files (the open SingStar-like format, https://usdx.eu/format):
 *
 *   #TITLE:Bruder Jakob        header tags (#ARTIST, #BPM, #GAP in ms, #MP3/#AUDIO, #START s,
 *   #BPM:200                   #END ms, #RELATIVE, #P1/#P2 duet names, #MEDLEYSTARTBEAT …)
 *   : 0 4 7 Bru                note: type start-beat length pitch syllable
 *   * 8 4 9 der                (":" normal, "*" golden, "F" freestyle, "R" rap, "G" golden rap)
 *   - 12                       line break
 *   P1 / P2                    duet parts
 *   E                          end
 *
 * A beat lasts 60 000 / (BPM × 4) ms; pitch 0 is C4 (MIDI 60).
 */
import type { KLine, KNote, NoteKind } from '../../../shared/games/karaoke.ts';

export interface ParsedSong {
  title: string;
  artist: string;
  /** audio file name relative to the song file (null: none) */
  audio: string | null;
  /** start/end of the song in ms (from #START / #END) */
  start: number;
  end: number | null;
  /** duet part names */
  names: string[];
  /** the lines of each part (1 or 2) */
  parts: KLine[][];
  /** chorus marked by #MEDLEYSTARTBEAT / #MEDLEYENDBEAT, in ms */
  medley: { from: number; to: number } | null;
  tags: Record<string, string>;
  errors: string[];
}

const KINDS: Record<string, NoteKind> = { ':': 'n', '*': 'g', F: 'f', R: 'r', G: 'R' };
const NOTE = /^([:*FRG])\s*(-?\d+)\s+(\d+)\s+(-?\d+)(?: (.*))?$/;

/** Text from a file: UTF-8, or Windows-1252 for old files. */
export function decodeText(buf: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    try {
      text = new TextDecoder('windows-1252').decode(buf);
    } catch {
      text = Buffer.from(buf).toString('latin1');
    }
  }
  return text.replace(/^﻿/, '');
}

const num = (s: string | undefined) =>
  s == null || s.trim() === '' ? NaN : Number(s.trim().replace(',', '.'));

export function parseUltraStar(text: string): ParsedSong {
  const tags: Record<string, string> = {};
  const errors: string[] = [];
  type Raw = { kind: NoteKind; beat: number; len: number; pitch: number; s: string };
  const parts: Raw[][][] = [[[]]];
  let part = 0;
  let relOffset = 0;
  const lines = text.split(/\r?\n/);
  let relative = false;
  for (let i = 0; i < lines.length; i++) {
    // syllables keep their spaces (they mark word boundaries), everything else is trimmed
    const line = /^[:*FRG]/.test(lines[i]) ? lines[i] : lines[i].trim();
    if (!line.trim()) continue;
    if (line.startsWith('#')) {
      const m = /^#([^:]+):(.*)$/.exec(line);
      if (m) tags[m[1].trim().toUpperCase()] = m[2].trim();
      if (m?.[1].trim().toUpperCase() === 'RELATIVE')
        relative = /^(yes|true|1)$/i.test(m[2].trim());
      continue;
    }
    if (line[0] === 'E') break;
    const pm = /^P\s*(\d)\s*$/.exec(line);
    if (pm) {
      part = Math.max(0, Math.min(1, Number(pm[1]) - 1));
      while (parts.length <= part) parts.push([[]]);
      relOffset = 0;
      continue;
    }
    const lineParts = parts[part];
    if (line[0] === '-') {
      const [, a, b] = line.split(/\s+/);
      if (lineParts[lineParts.length - 1].length) lineParts.push([]);
      if (relative) relOffset += Number.isFinite(num(b)) ? num(b) : num(a) || 0;
      continue;
    }
    const nm = NOTE.exec(line);
    if (!nm) {
      if (errors.length < 10) errors.push(`Zeile ${i + 1}: unbekannt („${line.slice(0, 30)}“)`);
      continue;
    }
    lineParts[lineParts.length - 1].push({
      kind: KINDS[nm[1]],
      beat: Number(nm[2]) + relOffset,
      len: Number(nm[3]),
      pitch: Number(nm[4]),
      s: nm[5] ?? '',
    });
  }
  const bpm = num(tags.BPM);
  const gap = num(tags.GAP) || 0;
  if (!tags.TITLE) errors.push('#TITLE fehlt');
  if (!tags.ARTIST) errors.push('#ARTIST fehlt');
  if (!(bpm > 0)) errors.push('#BPM fehlt oder ungültig');
  const beatMs = bpm > 0 ? 60_000 / (bpm * 4) : 0;
  const ms = (beat: number) => Math.round(gap + beat * beatMs);
  const out: KLine[][] = parts
    .map((p) =>
      p
        .filter((l) => l.length)
        .map((l): KLine => {
          const n = l.map(
            (r): KNote => ({
              t: ms(r.beat),
              d: Math.max(1, Math.round(r.len * beatMs)),
              p: 60 + r.pitch,
              k: r.kind,
              s: r.s,
            }),
          );
          return { t: n[0].t, e: Math.max(...n.map((x) => x.t + x.d)), n };
        }),
    )
    .filter((p) => p.length);
  if (!out.length) errors.push('keine Noten');
  const mFrom = num(tags.MEDLEYSTARTBEAT);
  const mTo = num(tags.MEDLEYENDBEAT);
  const end = num(tags.END);
  return {
    title: tags.TITLE || '',
    artist: tags.ARTIST || '',
    audio: tags.AUDIO || tags.MP3 || null,
    start: (num(tags.START) || 0) * 1000,
    end: end > 0 ? end : null,
    names: [tags.P1 || tags.DUETSINGERP1 || '', tags.P2 || tags.DUETSINGERP2 || ''],
    parts: out,
    medley: beatMs && mFrom >= 0 && mTo > mFrom ? { from: ms(mFrom), to: ms(mTo) } : null,
    tags,
    errors,
  };
}

/** Lines of all parts between `from` and `to` (ms), as whole lines. */
export function linesBetween(parts: KLine[][], from: number, to: number): KLine[][] {
  return parts.map((p) => p.filter((l) => l.t >= from - 1 && l.e <= to + 1));
}

/**
 * Which part of the song a turn sings: the whole song, or an excerpt of about `target` ms –
 * the medley (chorus) if marked, otherwise whole lines starting ~25 % into the song.
 * Returns ms of the first line start and the last line end.
 */
export function pickWindow(
  song: Pick<ParsedSong, 'parts' | 'medley'>,
  length: 'excerpt' | 'full',
  target = 75_000,
): { from: number; to: number } {
  const all = song.parts.flat().sort((a, b) => a.t - b.t);
  const first = all[0].t;
  const last = Math.max(...all.map((l) => l.e));
  if (length === 'full' || last - first <= target * 1.35) return { from: first, to: last };
  if (song.medley && song.medley.to - song.medley.from >= 20_000) {
    const inside = all.filter((l) => l.t >= song.medley!.from - 1 && l.e <= song.medley!.to + 1);
    if (inside.length) return { from: inside[0].t, to: Math.max(...inside.map((l) => l.e)) };
  }
  const startAt = first + (last - first) * 0.25;
  let i = all.findIndex((l) => l.t >= startAt);
  if (i < 0) i = 0;
  // never more than what is left
  if (last - all[i].t < target)
    i = Math.max(
      0,
      all.findIndex((l) => last - l.t <= target * 1.1),
    );
  const from = all[i].t;
  let to = all[i].e;
  for (let j = i; j < all.length && to - from < target; j++) to = Math.max(to, all[j].e);
  return { from, to };
}

/** Lines of a solo song split into two duet parts: lines alternate, the last line is sung together. */
export function splitForDuet(lines: KLine[]): KLine[][] {
  const a: KLine[] = [];
  const b: KLine[] = [];
  lines.forEach((l, i) => {
    if (i === lines.length - 1 && lines.length > 2) {
      a.push(l);
      b.push(l);
    } else (i % 2 ? b : a).push(l);
  });
  return [a, b];
}
