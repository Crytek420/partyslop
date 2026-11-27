/** Forgiving comparison of typed song titles / artists. */

export function norm(s, keepParens = false) {
  let x = String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
  if (!keepParens) x = x.replace(/\(.*?\)|\[.*?\]/g, ' ');
  return x
    .replace(/\s(feat|ft|featuring)\.?\s.*$/, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(the|die|der|das)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function similarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

function variants(target, isArtist) {
  const out = new Set([norm(target), norm(target, true)]);
  if (isArtist) {
    for (const part of String(target).split(/,|&|\bund\b|\band\b|\bx\b|\bfeat\.?|\bft\.?|\bfeaturing\b|\bvs\.?/i)) out.add(norm(part));
  } else {
    // "(I Can't Get No) Satisfaction" → also accept the bracket text alone
    for (const m of String(target).matchAll(/\((.*?)\)/g)) out.add(norm(m[1]));
  }
  return [...out].filter((v) => v.length > 0);
}

export function matches(guess, target, isArtist = false) {
  const g = norm(guess);
  if (g.length < 2) return false;
  for (const v of variants(target, isArtist)) {
    if (similarity(g, v) >= 0.8) return true;
    // long enough partial answer, e.g. "teen spirit" for "Smells Like Teen Spirit"
    if (g.length >= 5 && v.includes(g) && g.length >= v.length * 0.6) return true;
  }
  return false;
}
