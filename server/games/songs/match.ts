/** Forgiving comparison of typed song titles / artists. */
import { similarity } from '../../text.ts';

export function norm(s: unknown, keepParens = false): string {
  let x = String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss');
  if (!keepParens) x = x.replace(/\(.*?\)|\[.*?\]/g, ' ');
  return x
    .replace(/\s(feat|ft|featuring)\.?\s.*$/, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(the|die|der|das)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Levenshtein similarity is shared with the other games
export { similarity };

function variants(target: string, isArtist: boolean): string[] {
  const out = new Set([norm(target), norm(target, true)]);
  if (isArtist) {
    for (const part of String(target).split(
      /,|&|\bund\b|\band\b|\bx\b|\bfeat\.?|\bft\.?|\bfeaturing\b|\bvs\.?/i,
    ))
      out.add(norm(part));
  } else {
    // "(I Can't Get No) Satisfaction" → also accept the bracket text alone
    for (const m of String(target).matchAll(/\((.*?)\)/g)) out.add(norm(m[1]));
  }
  return [...out].filter((v) => v.length > 0);
}

export function matches(guess: unknown, target: string, isArtist = false): boolean {
  const g = norm(guess);
  if (g.length < 2) return false;
  for (const v of variants(target, isArtist)) {
    if (similarity(g, v) >= 0.8) return true;
    // long enough partial answer, e.g. "teen spirit" for "Smells Like Teen Spirit"
    if (g.length >= 5 && v.includes(g) && g.length >= v.length * 0.6) return true;
  }
  return false;
}
