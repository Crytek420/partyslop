/**
 * Shared helpers for typed player text: cleaning, a small profanity filter (words are masked in
 * SFW lobbies; the host can additionally censor answers on the TV) and forgiving comparisons.
 */

// Deliberately short lists of clearly offensive words (German + English). Masked, not rejected.
// Stems match inside words ("Oberarschloch"), the others only as whole words ("Heilbronn" is fine).
const BAD_STEMS = [
  'arschloch',
  'wichser',
  'fotze',
  'hurensohn',
  'missgeburt',
  'nigger',
  'schwuchtel',
  'faggot',
  'fuck',
  'ficken',
  'ficker',
];
const BAD_WORDS = [
  'arschgeige',
  'hure',
  'huren',
  'schlampe',
  'spast',
  'spasti',
  'mongo',
  'neger',
  'nigga',
  'kanake',
  'cunt',
  'bitch',
  'whore',
  'retard',
  'nazi',
  'hitler',
  'heil',
  'fick',
  'fickt',
  'pisser',
  'drecksau',
  'vollidiot',
];

/** Lowercase, no accents, ß→ss, leetspeak folded – used for matching only. */
export function fold(s: unknown): string {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/\$/g, 's')
    .replace(/@/g, 'a');
}

const BAD_RE = new RegExp(`(${BAD_STEMS.join('|')})|^(${BAD_WORDS.join('|')})$`, 'i');

export function isProfane(s: unknown): boolean {
  return String(s ?? '')
    .split(/[^\p{L}\p{N}@$]+/u)
    .some((w) => BAD_RE.test(fold(w)));
}

/** Masks offensive words with ★. */
export function maskProfanity(s: unknown): string {
  return String(s ?? '').replace(/[\p{L}\p{N}@$]+/gu, (w) =>
    BAD_RE.test(fold(w)) ? '★'.repeat(Math.min(6, [...w].length)) : w,
  );
}

/** Single line, no control characters, collapsed whitespace, max `max` characters. */
export function cleanText(s: unknown, max = 80): string {
  return [
    ...String(s ?? '')
      .normalize('NFC')
      .replace(/[\u0000-\u001f\u007f-\u009f<>]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  ]
    .slice(0, max)
    .join('')
    .trim();
}

/**
 * Cleaned player text (what games should store and show). Offensive words are only masked when
 * `censor` is set – games pass `ctx.sfw`: SFW lobbies are filtered, 18+ lobbies are not.
 */
export const playerText = (s: unknown, max = 80, censor = true): string =>
  censor ? maskProfanity(cleanText(s, max)) : cleanText(s, max);

/** Normalized form for comparisons: folded, punctuation removed, articles dropped. */
export function norm(s: unknown): string {
  return fold(s)
    .replace(/[^\p{L}\p{N} ]+/gu, ' ')
    .replace(/\b(der|die|das|ein|eine|einen|the|a|an)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 1 = identical, 0 = nothing in common (Levenshtein based). */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur: number[] = [i];
    for (let j = 1; j <= n; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

/**
 * Whether a guess means the same as the target: exact after normalization, or a small typo
 * (short words must match exactly).
 */
export function sameAnswer(guess: unknown, target: unknown, threshold = 0.8): boolean {
  const g = norm(guess);
  const t = norm(target);
  if (!g || !t) return false;
  if (g === t) return true;
  if (Math.min(g.length, t.length) < 4) return false;
  return similarity(g, t) >= threshold;
}

/** Almost right (for "knapp daneben!" hints): one or two letters off. */
export function closeAnswer(guess: unknown, target: unknown): boolean {
  const g = norm(guess);
  const t = norm(target);
  if (!g || !t || g === t || t.length < 4) return false;
  const d = Math.round((1 - similarity(g, t)) * Math.max(g.length, t.length));
  return d <= (t.length >= 8 ? 2 : 1);
}
