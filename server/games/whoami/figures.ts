import path from 'node:path';
import crypto from 'node:crypto';
import { isYes, loadTextSets, pickFresh, type ParseError } from '../../content.ts';
import type { ContentTrack } from '../../tracking.ts';
import { norm, similarity } from '../songs/match.ts';

export interface Figure {
  name: string;
  /** other accepted answers */
  aliases: string[];
  /** from hard to easy */
  hints: string[];
  wiki: string | null;
  image: string | null;
  noImage?: boolean;
  /** face crop: centre x, top y, size (fractions) */
  crop: number[] | null;
  /** the last name alone counts as an answer */
  surname: boolean;
  line: number;
  /** set when loading */
  key?: string;
  dir?: string;
}

export interface FigureFile {
  title: string;
  description: string;
  icon: string;
  order: number;
  /** adult set (`@nsfw: ja`): hidden in SFW lobbies */
  nsfw?: boolean;
  figures: Figure[];
  errors: ParseError[];
}

/**
 * Figure file format (UTF-8, *.txt). One block per figure, hints from hard to easy:
 *
 *   @titel: Musik
 *   @beschreibung: Popstars und Rocklegenden
 *   @icon: 🎤
 *
 *   = Michael Jackson                 name (shown letter by letter in the last round)
 *   auch: Jacko, MJ                   optional: other accepted answers
 *   wiki: en:Michael Jackson          optional: Wikipedia article for the face (default: en:<name>)
 *   bild: mj.png                      optional: image file next to the .txt, an https URL, or "keins"
 *   ausschnitt: 0.5 0.1 0.6           optional face crop: centre x, top y, size (fractions)
 *   - Ich habe schon als Kind …       hints (at least 2)
 *   - …
 */
export function parseFigureFile(text: string, fallbackTitle = 'Figuren'): FigureFile {
  const meta: Record<string, string> = {};
  const figures: Figure[] = [];
  const errors: ParseError[] = [];
  let cur: Figure | null = null as Figure | null;
  const close = () => {
    if (!cur) return;
    if (cur.hints.length < 2)
      errors.push({ line: cur.line, msg: `"${cur.name}": mindestens 2 Hinweise nötig` });
    else figures.push(cur);
    cur = null;
  };
  String(text)
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.startsWith('#')) return;
      let m = line.match(/^@([\wäöü]+)\s*:\s*(.*)$/i);
      if (m && !cur) {
        meta[m[1].toLowerCase()] = m[2].trim();
        return;
      }
      if (line.startsWith('=')) {
        close();
        const name = line.slice(1).trim();
        if (!name) errors.push({ line: i + 1, msg: 'Name fehlt' });
        else
          cur = {
            name,
            aliases: [],
            hints: [],
            wiki: null,
            image: null,
            crop: null,
            surname: true,
            line: i + 1,
          };
        return;
      }
      if (!cur) {
        errors.push({ line: i + 1, msg: 'Zeile gehört zu keiner Figur (fehlt "= Name"?)' });
        return;
      }
      if (line.startsWith('-')) {
        const hint = line.slice(1).trim();
        if (hint) cur.hints.push(hint);
        return;
      }
      m = line.match(/^([\wäöü]+)\s*:\s*(.*)$/i);
      if (!m) {
        errors.push({ line: i + 1, msg: `Unbekannte Zeile bei "${cur.name}"` });
        return;
      }
      const [, key, value] = m;
      switch (key.toLowerCase()) {
        case 'auch':
        case 'alias':
          cur.aliases.push(
            ...value
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          );
          break;
        case 'wiki':
          cur.wiki = value;
          break;
        case 'bild':
        case 'image':
          if (/^(keins|kein|none|-)$/i.test(value)) cur.noImage = true;
          else cur.image = value;
          break;
        case 'ausschnitt':
        case 'crop': {
          const n = value.split(/[\s,;]+/).map(Number);
          if (n.length === 3 && n.every((x) => Number.isFinite(x) && x >= 0 && x <= 1))
            cur.crop = n;
          else
            errors.push({ line: i + 1, msg: 'ausschnitt: drei Zahlen zwischen 0 und 1 erwartet' });
          break;
        }
        case 'nachname':
          cur.surname = !/^(nein|no|false|0)$/i.test(value);
          break;
        default:
          errors.push({ line: i + 1, msg: `Unbekanntes Feld "${key}"` });
      }
    });
  close();
  return {
    title: meta.titel || meta.title || fallbackTitle,
    description: meta.beschreibung || meta.description || '',
    icon: meta.icon || '❓',
    order: Number(meta.reihenfolge || meta.order) || 100,
    nsfw: isYes(meta.nsfw ?? meta.ab18),
    figures,
    errors,
  };
}

export const figureKey = (f: Pick<Figure, 'name'>) =>
  crypto.createHash('sha1').update(f.name).digest('hex').slice(0, 12);

export const loadFigureSets = (builtinDir: string, customDir: string | null) =>
  loadTextSets(builtinDir, customDir, parseFigureFile, {
    field: 'figures',
    tag: 'whoami',
    onItem: (f: Figure, file: string) => {
      f.key = figureKey(f);
      f.dir = path.dirname(file);
    },
  });

/** Picks `count` figures, preferring ones that were not played recently. */
export const pickFigures = (
  sets: FigureFile[],
  count: number,
  recent: string[] | ContentTrack = [],
) => pickFresh<Figure>(sets, count, recent, { field: 'figures', key: figureKey });

// --------------------------------------------------------------- answers

const words = (s: string) => s.split(' ').filter(Boolean);

/** All accepted spellings: name, aliases and (if long enough) the last name alone. */
/** What the answer check needs of a figure (aliases and surname are optional). */
export type AnswerOf = Pick<Figure, 'name'> & Partial<Pick<Figure, 'aliases' | 'surname'>>;

export function answerVariants(fig: AnswerOf): string[] {
  const out = new Set<string>();
  const add = (s: string) => {
    const n = norm(s, true);
    if (n) out.add(n);
  };
  add(fig.name);
  for (const a of fig.aliases || []) add(a);
  const parts = words(norm(fig.name, true));
  if (fig.surname !== false && parts.length >= 2) {
    const last = parts[parts.length - 1];
    if (last.length >= 5) out.add(last);
  }
  return [...out];
}

/** Forgiving check of a typed answer: small typos are ok, extra words around the name too. */
export function matchesFigure(guess: unknown, fig: AnswerOf): boolean {
  const g = norm(guess, true);
  if (g.length < 2) return false;
  const gw = words(g);
  for (const v of answerVariants(fig)) {
    const threshold = v.length <= 4 ? 1 : 0.8;
    if (similarity(g, v) >= threshold) return true;
    // "angela dorothea merkel" for "angela merkel": every word of the answer is in the guess
    const vw = words(v);
    if (
      vw.length >= 2 &&
      gw.length <= vw.length + 2 &&
      vw.every((w) => gw.some((x) => similarity(x, w) >= (w.length <= 4 ? 1 : 0.8)))
    )
      return true;
  }
  return false;
}

// ------------------------------------------------------------------ mask

const isLetter = (ch: string) => /[\p{L}\p{N}]/u.test(ch);

/**
 * Letter tiles for the final round. Returns { chars, hidden } where hidden is the list of
 * indices that are still covered: the first letter of every word starts uncovered.
 */
export function nameMask(name: string): { chars: string[]; hidden: number[] } {
  const chars = [...name];
  const hidden: number[] = [];
  chars.forEach((ch, i) => {
    if (!isLetter(ch)) return;
    const wordStart = i === 0 || !isLetter(chars[i - 1]);
    if (!wordStart) hidden.push(i);
  });
  return { chars, hidden };
}

/** View of the name: letters still hidden become null, spaces stay ' '. */
export function maskView(chars: string[], hiddenSet: Set<number>): (string | null)[] {
  return chars.map((ch, i) => (hiddenSet.has(i) ? null : ch));
}
