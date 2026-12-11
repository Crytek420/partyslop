/**
 * Automatic hints for questions without hand-written hints:
 *   hint 1 – a wide range containing the answer
 *   hint 2 – a narrower range inside it, or the first digit
 */
import { locale } from '../../i18n.ts';
import type { Translate } from '../../i18n.ts';
import type { Question } from '../quiz/questions.ts';

/** What the hints need of a question (text and unit help to find natural limits). */
type HintQuestion = Pick<Question, 'a'> & Partial<Pick<Question, 'q' | 'unit' | 'hints' | 'year'>>;

const nf = {
  format: (n: number) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 3 }).format(n),
};
type Range = [number, number];

function niceStep(x: number): number {
  const p = 10 ** Math.floor(Math.log10(Math.max(x, 1e-9)));
  const m = x / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

export function hintRange(
  answer: number,
  rel: number,
  rnd: () => number,
  isInt: boolean,
  within: Range | null = null,
): Range {
  const abs = Math.abs(answer);
  const width = Math.max(abs * rel, isInt ? 4 : 0.4);
  const step = Math.max(niceStep(width / 4), isInt ? 1 : 0);
  // the answer sits somewhere between 15 % and 85 % of the range, never exactly in the middle
  const pos = 0.15 + rnd() * 0.7;
  let lo = Math.floor((answer - width * pos) / step) * step;
  let hi = Math.ceil((answer + width * (1 - pos)) / step) * step;
  if (answer >= 0 && lo < 0) lo = 0;
  if (within) {
    lo = Math.max(lo, within[0]);
    hi = Math.min(hi, within[1]);
  }
  if (
    lo === answer &&
    lo - step >= (within ? within[0] : -Infinity) &&
    !(answer >= 0 && lo - step < 0)
  )
    lo -= step;
  if (hi === answer && hi + step <= (within ? within[1] : Infinity)) hi += step;
  return [Number(lo.toFixed(6)), Number(hi.toFixed(6))];
}

/**
 * Natural limits implied by unit + question ("Stunden pro Tag" can't exceed 24, percentages 100 …).
 * Returns [lo, hi] or null.
 */
export function answerBounds(q: Partial<Question>): Range | null {
  const unit = String(q.unit || '').toLowerCase();
  const text = String(q.q || '').toLowerCase();
  const per = (re: RegExp) => re.test(text) || re.test(unit);
  if (unit === '%' || /prozent/.test(unit)) return [0, 100];
  if (/^(stunde|std|h$)/.test(unit) && per(/(pro|am|je|im|an einem|des) tag|täglich|\/tag/))
    return [0, 24];
  if (/^(minute|min)/.test(unit) && per(/(pro|je|in einer) stunde|\/h\b/)) return [0, 60];
  if (/^(sekunde|sek|s$)/.test(unit) && per(/(pro|je|in einer) minute|\/min/)) return [0, 60];
  if (/^tag/.test(unit) && per(/(pro|im|je) monat/)) return [0, 31];
  if (/^tag/.test(unit) && per(/(pro|im|je) jahr/)) return [0, 366];
  if (/^monat/.test(unit) && per(/(pro|im|je) jahr/)) return [0, 12];
  return null;
}

export function autoHints(q: HintQuestion, t: Translate, rnd = Math.random): string[] {
  const answer = q.a;
  const isInt = Number.isInteger(answer);
  const unit = q.unit ? ` ${q.unit}` : '';
  const num = (n: number) => (q.year ? String(n) : nf.format(n));
  const bounds = answerBounds(q);
  const inBounds = bounds && answer >= bounds[0] && answer <= bounds[1] ? bounds : null;
  let r1 = hintRange(answer, 1.4, rnd, isInt, inBounds);
  // a range covering (almost) everything that is possible anyway says nothing – tighten it
  if (inBounds && r1[1] - r1[0] >= 0.6 * (inBounds[1] - inBounds[0])) {
    r1 = hintRange(
      answer,
      Math.min(0.7, (0.5 * (inBounds[1] - inBounds[0])) / Math.max(Math.abs(answer), 1e-9)),
      rnd,
      isInt,
      inBounds,
    );
  }
  const hints = [t('poker.hints.range', { lo: num(r1[0]), hi: num(r1[1]), unit })];
  const abs = Math.abs(Math.trunc(answer));
  const digits = String(abs).length;
  if (isInt && abs >= 100 && rnd() < 0.35) {
    hints.push(t('poker.hints.firstDigit', { d: String(abs)[0], n: digits }));
  } else {
    const r2 = hintRange(answer, 0.4, rnd, isInt, r1);
    hints.push(t('poker.hints.range', { lo: num(r2[0]), hi: num(r2[1]), unit }));
  }
  return hints;
}

export function hintsFor(q: HintQuestion, t: Translate, rnd = Math.random): string[] {
  const given = (q.hints || []).filter(Boolean);
  if (given.length >= 2) return given.slice(0, 2);
  const auto = autoHints(q, t, rnd);
  return given.length === 1 ? [given[0], auto[1]] : auto;
}
