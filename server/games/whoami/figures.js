import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { shuffle } from '../../util.js';
import { norm, similarity } from '../songs/match.js';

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
export function parseFigureFile(text, fallbackTitle = 'Figuren') {
  const meta = {};
  const figures = [];
  const errors = [];
  let cur = null;
  const close = () => {
    if (!cur) return;
    if (cur.hints.length < 2) errors.push({ line: cur.line, msg: `"${cur.name}": mindestens 2 Hinweise nötig` });
    else figures.push(cur);
    cur = null;
  };
  String(text).replace(/^﻿/, '').split(/\r?\n/).forEach((raw, i) => {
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
      else cur = { name, aliases: [], hints: [], wiki: null, image: null, crop: null, surname: true, line: i + 1 };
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
        cur.aliases.push(...value.split(',').map((s) => s.trim()).filter(Boolean));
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
        if (n.length === 3 && n.every((x) => Number.isFinite(x) && x >= 0 && x <= 1)) cur.crop = n;
        else errors.push({ line: i + 1, msg: 'ausschnitt: drei Zahlen zwischen 0 und 1 erwartet' });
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
    figures,
    errors,
  };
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

export const figureKey = (f) => crypto.createHash('sha1').update(f.name).digest('hex').slice(0, 12);

export function loadFigureSets(builtinDir, customDir) {
  const sets = [];
  for (const [dir, custom] of [[builtinDir, false], [customDir, true]]) {
    for (const file of listTxt(dir)) {
      const rel = path.relative(dir, file).replace(/\.txt$/i, '');
      try {
        const parsed = parseFigureFile(fs.readFileSync(file, 'utf8'), path.basename(rel).replace(/[_-]+/g, ' '));
        if (!parsed.figures.length && !parsed.errors.length) continue;
        for (const f of parsed.figures) {
          f.key = figureKey(f);
          f.dir = path.dirname(file);
        }
        sets.push({ id: `${custom ? 'custom' : 'builtin'}/${rel}`, custom, file, ...parsed });
        if (parsed.errors.length) console.warn(`[whoami] ${file}: ${parsed.errors.map((e) => `Zeile ${e.line}: ${e.msg}`).join('; ')}`);
      } catch (e) {
        console.warn(`[whoami] Konnte ${file} nicht lesen: ${e.message}`);
      }
    }
  }
  return sets.sort((a, b) => (a.custom - b.custom) || (a.order - b.order) || a.title.localeCompare(b.title, 'de'));
}

/** Picks `count` figures, preferring ones that were not played recently. */
export function pickFigures(sets, count, recent = []) {
  const seen = new Set();
  const pool = [];
  for (const s of sets) {
    for (const f of s.figures) {
      if (seen.has(f.key)) continue;
      seen.add(f.key);
      pool.push({ ...f, setTitle: s.title, setIcon: s.icon });
    }
  }
  const recentIdx = new Map(recent.map((k, i) => [k, i]));
  const fresh = shuffle(pool.filter((f) => !recentIdx.has(f.key)));
  const old = pool.filter((f) => recentIdx.has(f.key)).sort((a, b) => recentIdx.get(a.key) - recentIdx.get(b.key));
  return [...fresh, ...old].slice(0, count);
}

// --------------------------------------------------------------- answers

const words = (s) => s.split(' ').filter(Boolean);

/** All accepted spellings: name, aliases and (if long enough) the last name alone. */
export function answerVariants(fig) {
  const out = new Set();
  const add = (s) => {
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
export function matchesFigure(guess, fig) {
  const g = norm(guess, true);
  if (g.length < 2) return false;
  const gw = words(g);
  for (const v of answerVariants(fig)) {
    const threshold = v.length <= 4 ? 1 : 0.8;
    if (similarity(g, v) >= threshold) return true;
    // "angela dorothea merkel" for "angela merkel": every word of the answer is in the guess
    const vw = words(v);
    if (vw.length >= 2 && gw.length <= vw.length + 2 && vw.every((w) => gw.some((x) => similarity(x, w) >= (w.length <= 4 ? 1 : 0.8)))) return true;
  }
  return false;
}

// ------------------------------------------------------------------ mask

const isLetter = (ch) => /[\p{L}\p{N}]/u.test(ch);

/**
 * Letter tiles for the final round. Returns { chars, hidden } where hidden is the list of
 * indices that are still covered: the first letter of every word starts uncovered.
 */
export function nameMask(name) {
  const chars = [...name];
  const hidden = [];
  chars.forEach((ch, i) => {
    if (!isLetter(ch)) return;
    const wordStart = i === 0 || !isLetter(chars[i - 1]);
    if (!wordStart) hidden.push(i);
  });
  return { chars, hidden };
}

/** View of the name: letters still hidden become null, spaces stay ' '. */
export function maskView(chars, hiddenSet) {
  return chars.map((ch, i) => (hiddenSet.has(i) ? null : ch));
}
