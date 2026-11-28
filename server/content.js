import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { shuffle } from './util.js';

/**
 * Shared loader for the text content files of the games (questions, figures, songs, words, …).
 *
 * File format (UTF-8, *.txt): `# comment`, `@key: value` metadata (titel, beschreibung, icon,
 * reihenfolge, …) and one entry per line, fields separated by `|`. Built-in files live in the
 * repository, custom ones in a mounted folder (sub folders allowed).
 */

export function listTxt(dir) {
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

export const contentKey = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 12);

/** Common set header fields from the @metadata. */
export function setMeta(meta, fallbackTitle) {
  return {
    title: meta.titel || meta.title || fallbackTitle,
    description: meta.beschreibung || meta.description || '',
    icon: meta.icon || '❓',
    order: Number(meta.reihenfolge || meta.order) || 100,
    meta,
  };
}

/**
 * Parses a line based file. `parseLine(parts, meta)` gets the `|`-separated, trimmed fields and
 * returns an item, or a string (error message), or null (skip silently).
 * Returns { title, description, icon, order, meta, items, errors }.
 */
export function parseLineFile(text, fallbackTitle, parseLine) {
  const meta = {};
  const items = [];
  const errors = [];
  String(text).replace(/^﻿/, '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const m = line.match(/^@([\wäöü]+)\s*:\s*(.*)$/i);
    if (m) {
      meta[m[1].toLowerCase()] = m[2].trim();
      return;
    }
    const r = parseLine(line.split('|').map((s) => s.trim()), meta);
    if (typeof r === 'string') errors.push({ line: i + 1, msg: r });
    else if (r) items.push(r);
  });
  return { ...setMeta(meta, fallbackTitle), items, errors };
}

/**
 * Loads all sets of a game from the built-in and the custom folder.
 * `parse(text, fallbackTitle, file)` returns an object with `items` (or the field named `field`).
 */
export function loadTextSets(builtinDir, customDir, parse, { field = 'items', tag = 'content', onItem = null } = {}) {
  const sets = [];
  for (const [dir, custom] of [[builtinDir, false], [customDir, true]]) {
    for (const file of listTxt(dir)) {
      const rel = path.relative(dir, file).replace(/\.txt$/i, '');
      try {
        const parsed = parse(fs.readFileSync(file, 'utf8'), path.basename(rel).replace(/[_-]+/g, ' '), file);
        if (!parsed[field].length && !parsed.errors.length) continue;
        if (onItem) for (const it of parsed[field]) onItem(it, file);
        sets.push({ id: `${custom ? 'custom' : 'builtin'}/${rel}`, custom, file, ...parsed });
        if (parsed.errors.length) console.warn(`[${tag}] ${file}: ${parsed.errors.map((e) => `Zeile ${e.line}: ${e.msg}`).join('; ')}`);
      } catch (e) {
        console.warn(`[${tag}] Konnte ${file} nicht lesen: ${e.message}`);
      }
    }
  }
  return sets.sort((a, b) => (a.custom - b.custom) || (a.order - b.order) || a.title.localeCompare(b.title, 'de'));
}

/**
 * Picks `count` items from the sets. Items that were used recently (keys in `recent`, oldest
 * first) are only used when everything else is exhausted.
 */
export function pickFresh(sets, count, recent = [], { field = 'items', key = (it) => contentKey(JSON.stringify(it)) } = {}) {
  const seen = new Set();
  const pool = [];
  for (const s of sets) {
    for (const it of s[field]) {
      const k = it.key || key(it);
      if (seen.has(k)) continue;
      seen.add(k);
      pool.push({ ...it, key: k, setTitle: s.title, setIcon: s.icon });
    }
  }
  const recentIdx = new Map(recent.map((k, i) => [k, i]));
  const fresh = shuffle(pool.filter((it) => !recentIdx.has(it.key)));
  const old = pool.filter((it) => recentIdx.has(it.key)).sort((a, b) => recentIdx.get(a.key) - recentIdx.get(b.key));
  return [...fresh, ...old].slice(0, count);
}

/** Remembers the used keys (most recent last) in the persistent game data. */
export function rememberUsed(data, keys, max = 600) {
  const used = new Set(keys);
  data.recent = [...(data.recent || []).filter((k) => !used.has(k)), ...keys].slice(-max);
}

/** The usual "sets" multi-select setting. */
export function setsField(sets, { field = 'items', key = 'sets' } = {}) {
  return {
    key,
    type: 'multi',
    options: sets.map((s) => ({
      value: s.id,
      label: s.title,
      icon: s.icon,
      desc: s.description,
      count: s[field].length,
      custom: s.custom,
      errors: s.errors.length,
    })),
    default: sets.filter((s) => !s.custom).map((s) => s.id),
  };
}

/** Error with an i18n key (shown to the host when a game cannot start). */
export function gameError(i18nKey, msg = i18nKey) {
  const err = new Error(msg);
  err.i18nKey = i18nKey;
  return err;
}
