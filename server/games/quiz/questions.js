import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { shuffle } from '../../util.js';

/**
 * Parses a number written by a human: "1.000.000", "1 000", "3,5", "-2", "161.5", "1.000,5".
 * Rule: a comma is always the decimal separator. Without comma, dots followed by groups of
 * exactly three digits are thousands separators ("1.000" = 1000), otherwise a dot is decimal.
 */
export function parseNumber(str) {
  let s = String(str ?? '').trim().replace(/[\s_'’]/g, '').replace(/[−–]/g, '-');
  if (!/^[-+]?(\d|[.,]\d)[\d.,]*$/.test(s)) return NaN;
  if (s.includes(',')) {
    if (s.split(',').length > 2) return NaN;
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^[-+]?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Question file format (UTF-8 text, *.txt):
 *
 *   # comment
 *   @titel: Tierisch daneben
 *   @beschreibung: Fragen über Tiere
 *   @icon: 🐘
 *   Frage | Antwort | Einheit (optional) | Info/Fun-Fact (optional) | Hinweis 1 | Hinweis 2
 */
export function parseQuestionFile(text, fallbackTitle = 'Fragen') {
  const meta = {};
  const questions = [];
  const errors = [];
  String(text).replace(/^﻿/, '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const m = line.match(/^@([\wäöü]+)\s*:\s*(.*)$/i);
    if (m) {
      meta[m[1].toLowerCase()] = m[2].trim();
      return;
    }
    const parts = line.split('|').map((s) => s.trim());
    if (parts.length < 2) {
      errors.push({ line: i + 1, msg: 'Trennzeichen | fehlt' });
      return;
    }
    const [q, a, unit = '', info = '', hint1 = '', hint2 = ''] = parts;
    const answer = parseNumber(a);
    if (!q) errors.push({ line: i + 1, msg: 'Frage fehlt' });
    else if (Number.isNaN(answer)) errors.push({ line: i + 1, msg: `Antwort "${a}" ist keine Zahl` });
    else {
      const item = { q, a: answer, unit, info };
      // optional hints (used by Quiz Poker); generated automatically when missing
      if (hint1 || hint2) item.hints = [hint1, hint2].filter(Boolean);
      questions.push(item);
    }
  });
  return {
    title: meta.titel || meta.title || fallbackTitle,
    description: meta.beschreibung || meta.description || '',
    icon: meta.icon || '❓',
    order: Number(meta.reihenfolge || meta.order) || 100,
    questions,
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

/** Loads all question sets: built-in ones and custom ones from the mounted directory. */
export function loadSets(builtinDir, customDir) {
  const sets = [];
  for (const [dir, custom] of [[builtinDir, false], [customDir, true]]) {
    for (const file of listTxt(dir)) {
      const rel = path.relative(dir, file).replace(/\.txt$/i, '');
      try {
        const parsed = parseQuestionFile(fs.readFileSync(file, 'utf8'), path.basename(rel).replace(/[_-]+/g, ' '));
        if (!parsed.questions.length && !parsed.errors.length) continue;
        sets.push({ id: `${custom ? 'custom' : 'builtin'}/${rel}`, custom, file, ...parsed });
        if (parsed.errors.length) {
          console.warn(`[quiz] ${file}: ${parsed.errors.map((e) => `Zeile ${e.line}: ${e.msg}`).join('; ')}`);
        }
      } catch (e) {
        console.warn(`[quiz] Konnte ${file} nicht lesen: ${e.message}`);
      }
    }
  }
  return sets.sort((a, b) => (a.custom - b.custom) || (a.order - b.order) || a.title.localeCompare(b.title, 'de'));
}

export const questionKey = (q) => crypto.createHash('sha1').update(q.q).digest('hex').slice(0, 12);

/**
 * Picks `count` questions from the given sets. Questions that were asked recently are only used
 * when everything else is exhausted.
 */
export function pickQuestions(sets, count, recent = []) {
  const seen = new Set();
  const pool = [];
  for (const s of sets) {
    for (const q of s.questions) {
      const key = questionKey(q);
      if (seen.has(key)) continue;
      seen.add(key);
      pool.push({ ...q, key, setTitle: s.title, setIcon: s.icon });
    }
  }
  const recentIdx = new Map(recent.map((k, i) => [k, i]));
  const fresh = shuffle(pool.filter((q) => !recentIdx.has(q.key)));
  // oldest first among the already asked ones
  const old = pool.filter((q) => recentIdx.has(q.key)).sort((a, b) => recentIdx.get(a.key) - recentIdx.get(b.key));
  return [...fresh, ...old].slice(0, count);
}
