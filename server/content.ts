import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { shuffle } from './util.ts';
import { ContentTrack } from './tracking.ts';
import { config } from './config.ts';
import type { SchemaField, SettingOption } from '../shared/protocol.ts';

/** Root of the built-in content: one folder per language (content/de, content/en, …). */
export const CONTENT_ROOT = path.resolve(import.meta.dirname, '..', 'content');

/**
 * Folder of a kind of built-in content (`questions`, `figures`, `songs`, `luegenbaron`, …) in the
 * configured language (GAME_LANG). It may not exist: the game is then "not translated yet".
 */
export const builtinDir = (kind: string, lang = config.lang) => path.join(CONTENT_ROOT, lang, kind);

const contentCache = new Map<string, { at: number; has: boolean }>();
/**
 * Whether any of the folders holds a content file (*.txt, sub folders included). Cached for a few
 * seconds: the lobby asks on every update, custom folders may change while the server runs.
 */
export function hasContent(dirs: (string | null | undefined)[]): boolean {
  const key = dirs.join('\n');
  const hit = contentCache.get(key);
  if (hit && Date.now() - hit.at < 10_000) return hit.has;
  const has = dirs.some((d) => listTxt(d).length > 0);
  contentCache.set(key, { at: Date.now(), has });
  return has;
}

export type Meta = Record<string, string>;
export interface ParseError {
  line: number;
  msg: string;
}

/** The header of a set (from its @metadata). */
export interface SetMeta {
  title: string;
  description: string;
  icon: string;
  order: number;
  /** adult content (`@nsfw: ja`): hidden in SFW lobbies (Room.sfw) */
  nsfw?: boolean;
  meta: Meta;
}

/** A parsed line file: header, entries, errors. */
export interface LineFile<T> extends SetMeta {
  items: T[];
  errors: ParseError[];
}

/** Where a loaded set comes from. */
export interface SetSource {
  id: string;
  custom: boolean;
  file: string;
}

/** What every parser returns: the set header and the errors (the entries are in `items` or another field). */
export type Parsed = Omit<SetMeta, 'meta'> & { errors: ParseError[] };

/** An entry picked by pickFresh: plus its key and the set it came from. */
export type Picked<T> = T & {
  key: string;
  setTitle: string;
  setIcon: string;
  /** from a custom (mounted) set */ setCustom: boolean;
};

/**
 * Shared loader for the text content files of the games (questions, figures, songs, words, …).
 *
 * File format (UTF-8, *.txt): `# comment`, `@key: value` metadata (titel, beschreibung, icon,
 * reihenfolge, …) and one entry per line, fields separated by `|`. Built-in files live in the
 * repository, custom ones in a mounted folder (sub folders allowed).
 */

export function listTxt(dir: string | null | undefined): string[] {
  const out: string[] = [];
  if (!dir || !fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listTxt(p));
    else if (/\.txt$/i.test(e.name)) out.push(p);
  }
  return out.sort();
}

export const contentKey = (s: unknown) =>
  crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 12);

/** "ja", "yes", "true", "1" … (metadata flags) */
export const isYes = (v: unknown) => /^(ja|j|yes|y|true|1|an|on|x)$/i.test(String(v ?? '').trim());

/** Common set header fields from the @metadata. */
export function setMeta(meta: Meta, fallbackTitle: string): SetMeta {
  return {
    title: meta.titel || meta.title || fallbackTitle,
    description: meta.beschreibung || meta.description || '',
    icon: meta.icon || '❓',
    order: Number(meta.reihenfolge || meta.order) || 100,
    nsfw: isYes(meta.nsfw ?? meta.ab18),
    meta,
  };
}

/**
 * Parses a line based file. `parseLine(parts, meta)` gets the `|`-separated, trimmed fields and
 * returns an item, or a string (error message), or null (skip silently).
 * Returns { title, description, icon, order, meta, items, errors }.
 */
export function parseLineFile<T>(
  text: string,
  fallbackTitle: string,
  parseLine: (parts: string[], meta: Meta) => T | string | null,
): LineFile<T> {
  const meta: Meta = {};
  const items: T[] = [];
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
      const r = parseLine(
        line.split('|').map((s) => s.trim()),
        meta,
      );
      if (typeof r === 'string') errors.push({ line: i + 1, msg: r });
      else if (r) items.push(r);
    });
  return { ...setMeta(meta, fallbackTitle), items, errors };
}

/**
 * Loads all sets of a game from the built-in and the custom folder.
 * `parse(text, fallbackTitle, file)` returns an object with `items` (or the field named `field`).
 */
export function loadTextSets<S extends Parsed>(
  builtinDir: string,
  customDir: string | null,
  parse: (text: string, fallbackTitle: string, file: string) => S,
  {
    field = 'items',
    tag = 'content',
    onItem = null,
  }: { field?: string; tag?: string; onItem?: ((item: any, file: string) => void) | null } = {},
): (S & SetSource)[] {
  const sets: (S & SetSource)[] = [];
  for (const [dir, custom] of [
    [builtinDir, false],
    [customDir, true],
  ] as const) {
    if (!dir) continue;
    for (const file of listTxt(dir)) {
      const rel = path.relative(dir, file).replace(/\.txt$/i, '');
      try {
        const parsed = parse(
          fs.readFileSync(file, 'utf8'),
          path.basename(rel).replace(/[_-]+/g, ' '),
          file,
        );
        const entries = (parsed as Record<string, any>)[field] as unknown[];
        if (!entries.length && !parsed.errors.length) continue;
        if (onItem) for (const it of entries) onItem(it, file);
        sets.push({ id: `${custom ? 'custom' : 'builtin'}/${rel}`, custom, file, ...parsed });
        if (parsed.errors.length)
          console.warn(
            `[${tag}] ${file}: ${parsed.errors.map((e) => `Zeile ${e.line}: ${e.msg}`).join('; ')}`,
          );
      } catch (e) {
        console.warn(`[${tag}] Konnte ${file} nicht lesen: ${(e as Error).message}`);
      }
    }
  }
  return sets.sort(
    (a, b) =>
      Number(a.custom) - Number(b.custom) ||
      a.order - b.order ||
      a.title.localeCompare(b.title, config.lang),
  );
}

/**
 * Picks `count` items from the sets. With a content tracker (`ctx.content()`), content the VIP
 * has not seen yet comes first, then the used content in random order (and the tracker learns
 * the pool, so it can start a new cycle once everything was used). With a list of keys
 * (oldest first), those are only used when everything else is exhausted.
 */
export function pickFresh<T extends object>(
  sets: ({ title: string; icon: string; custom?: boolean } & Record<string, any>)[],
  count: number,
  recent: string[] | ContentTrack = [],
  {
    field = 'items',
    key = (it: T) => contentKey(JSON.stringify(it)),
    exclude,
  }: { field?: string; key?: (it: T) => string; exclude?: Set<string> } = {},
): Picked<T>[] {
  const seen = new Set<string>();
  const pool: Picked<T>[] = [];
  for (const s of sets) {
    for (const it of (s as Record<string, any>)[field] as (T & {
      key?: string;
      setTitle?: string;
      setIcon?: string;
      setCustom?: boolean;
    })[]) {
      const k = it.key || key(it);
      if (seen.has(k)) continue;
      seen.add(k);
      // entries that are picked again (e.g. reshuffled cards) keep where they came from
      pool.push({
        ...it,
        key: k,
        setTitle: s.title || it.setTitle || '',
        setIcon: s.icon || it.setIcon || '',
        setCustom: s.custom ?? it.setCustom ?? false,
      });
    }
  }
  const avail = exclude ? pool.filter((it) => !exclude.has(it.key)) : pool;
  if (recent instanceof ContentTrack) {
    recent.addPool(seen);
    return [
      ...shuffle(avail.filter((it) => !recent.isUsed(it.key))),
      ...shuffle(avail.filter((it) => recent.isUsed(it.key))),
    ].slice(0, count);
  }
  const recentIdx = new Map(recent.map((k, i) => [k, i]));
  const fresh = shuffle(avail.filter((it) => !recentIdx.has(it.key)));
  const old = avail
    .filter((it) => recentIdx.has(it.key))
    .sort((a, b) => recentIdx.get(a.key)! - recentIdx.get(b.key)!);
  return [...fresh, ...old].slice(0, count);
}

/** Orders items for a tracked game: unused first, then used ones – both shuffled. */
export function freshFirst<T extends { key: string }>(items: T[], track: ContentTrack): T[] {
  track.addPool(items.map((x) => x.key));
  return [
    ...shuffle(items.filter((x) => !track.isUsed(x.key))),
    ...shuffle(items.filter((x) => track.isUsed(x.key))),
  ];
}

/** Remembers the used keys (most recent last) in the persistent game data. */
export function rememberUsed(data: { recent?: string[] }, keys: string[], max = 600) {
  const used = new Set(keys);
  data.recent = [...(data.recent || []).filter((k) => !used.has(k)), ...keys].slice(-max);
}

/** One set as an option of a "sets" multi-select (adult sets are marked: SFW lobbies drop them, see Room.sfwSchema). */
export function setOption(
  s: Parsed & SetSource & { nsfw?: boolean },
  count: number,
): SettingOption {
  return {
    value: s.id,
    label: s.title,
    icon: s.icon,
    desc: s.description,
    count,
    custom: s.custom,
    errors: s.errors.length,
    ...(s.nsfw ? { nsfw: true } : {}),
  };
}

/** The usual "sets" multi-select setting. */
export function setsField(
  sets: (Parsed & SetSource & Record<string, any>)[],
  { field = 'items', key = 'sets', all = false } = {},
): SchemaField {
  return {
    key,
    type: 'multi',
    options: sets.map((s) => setOption(s, s[field].length)),
    default: sets.filter((s) => all || !s.custom).map((s) => s.id),
  };
}

/** Error with an i18n key (shown to the host when a game cannot start). */
export function gameError(i18nKey: string, msg = i18nKey): Error & { i18nKey: string } {
  return Object.assign(new Error(msg), { i18nKey });
}

/**
 * A content game without any content in the configured language and no custom content: "not
 * translated yet" (greyed out in the lobby, can't be started). Games without content never are.
 */
export function isUntranslated(
  g: { contentDirs?(cfg: typeof config): (string | null | undefined)[] },
  cfg: typeof config | undefined = config,
): boolean {
  return !!g.contentDirs && !!cfg && !hasContent(g.contentDirs(cfg));
}
