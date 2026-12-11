import crypto from 'node:crypto';
import { parseLineFile, loadTextSets, pickFresh, type LineFile } from '../../content.ts';
import type { ContentTrack } from '../../tracking.ts';

export interface Question {
  q: string;
  /** the answer */
  a: number;
  unit: string;
  info: string;
  /** Quiz Poker hints (generated when missing) */
  hints?: string[];
  /** the answer is a year – shown without thousands separator ("1989", not "1.989") */
  year?: boolean;
}

/** A year question: no unit, a whole number below 10000 and "Jahr"/"year" in the question. */
export const isYearQuestion = (q: Pick<Question, 'q' | 'a' | 'unit'>) =>
  !q.unit && Number.isInteger(q.a) && Math.abs(q.a) < 10000 && /\b(jahr|year)\b/i.test(q.q);

export type QuestionFile = LineFile<Question> & { questions: Question[] };

/**
 * Parses a number written by a human: "1.000.000", "1 000", "3,5", "-2", "161.5", "1.000,5".
 * Rule: a comma is always the decimal separator. Without comma, dots followed by groups of
 * exactly three digits are thousands separators ("1.000" = 1000), otherwise a dot is decimal.
 */
export function parseNumber(str: unknown): number {
  let s = String(str ?? '')
    .trim()
    .replace(/[\s_'’]/g, '')
    .replace(/[−–]/g, '-');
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
export function parseQuestionFile(text: string, fallbackTitle = 'Fragen'): QuestionFile {
  const r = parseLineFile(text, fallbackTitle, (parts): Question | string => {
    if (parts.length < 2) return 'Trennzeichen | fehlt';
    const [q, a, unit = '', info = '', hint1 = '', hint2 = ''] = parts;
    const answer = parseNumber(a);
    if (!q) return 'Frage fehlt';
    if (Number.isNaN(answer)) return `Antwort "${a}" ist keine Zahl`;
    const item: Question = { q, a: answer, unit, info };
    // optional hints (used by Quiz Poker); generated automatically when missing
    if (hint1 || hint2) item.hints = [hint1, hint2].filter(Boolean);
    if (isYearQuestion(item)) item.year = true;
    return item;
  });
  return { ...r, questions: r.items };
}

/** Loads all question sets: built-in ones and custom ones from the mounted directory. */
export const loadSets = (builtinDir: string, customDir: string | null) =>
  loadTextSets(builtinDir, customDir, parseQuestionFile, { field: 'questions', tag: 'quiz' });

export const questionKey = (q: Pick<Question, 'q'>) =>
  crypto.createHash('sha1').update(q.q).digest('hex').slice(0, 12);

/**
 * Picks `count` questions from the given sets. Questions that were asked recently are only used
 * when everything else is exhausted.
 */
export const pickQuestions = <Q extends Pick<Question, 'q'>>(
  sets: { title: string; icon: string; questions: Q[] }[],
  count: number,
  recent: string[] | ContentTrack = [],
) => pickFresh<Q>(sets, count, recent, { field: 'questions', key: questionKey });
