/**
 * A small German rhyme check (Reimschlacht): do two lines end in words that rhyme?
 *
 * Spelling is folded towards pronunciation (ä → e, ie → i, lengthening h, doubled consonants,
 * final devoicing …), then the rhyme part is compared: everything from the last stressed vowel
 * on – for words ending in an unstressed -e/-en/-er/-el … from the vowel before. Good enough to
 * accept "Hammer/Jammer", "Zange/lange", "Bär/schwer", "König/wenig"; a word never rhymes with
 * itself (or with a compound ending in it).
 *
 * Shared by the server (rhyme bonus) and the phone (live hint while typing).
 */

const VOWEL_GROUP = /eu|ei|au|[aeiouöü]/g;

/** The last word of a line (letters only), lower case; '' if there is none. */
export function lastWord(line: string): string {
  const words = String(line || '')
    .toLowerCase()
    .match(/\p{L}+/gu);
  return words ? words[words.length - 1] : '';
}

/** The spelling folded towards how it sounds. */
export function sound(word: string): string {
  let w = word.toLowerCase();
  w = w
    .replace(/ß/g, 'ss')
    .replace(/äu/g, 'eu')
    .replace(/ä/g, 'e')
    .replace(/ai/g, 'ei')
    .replace(/ay/g, 'ei')
    .replace(/ey/g, 'ei')
    .replace(/ie/g, 'i')
    .replace(/ph/g, 'f')
    .replace(/^th/, 't')
    .replace(/qu/g, 'kw')
    .replace(/ck/g, 'k')
    .replace(/tz/g, 'z')
    .replace(/dt/g, 't')
    .replace(/v/g, 'f')
    .replace(/y/g, 'i')
    .replace(/[éèê]/g, 'e')
    .replace(/[àâá]/g, 'a')
    .replace(/[ôó]/g, 'o');
  // lengthening h and doubled vowels
  w = w.replace(/([aeiouöü])h(?![aeiouöü])/g, '$1').replace(/([aeou])\1/g, '$1');
  // doubled consonants
  w = w.replace(/([^aeiouöü])\1+/g, '$1');
  // final devoicing (Tag/Takt, Rad/Rat) and -ig spoken as -ich
  w = w.replace(/ig$/, 'ich').replace(/d$/, 't').replace(/b$/, 'p').replace(/g$/, 'k');
  return w;
}

/** The part that has to match for a rhyme. */
export function rhymeKey(word: string): string {
  const w = sound(word);
  const groups = [...w.matchAll(VOWEL_GROUP)];
  if (!groups.length) return w;
  let g = groups[groups.length - 1];
  // unstressed ending (-e, -en, -er, -el, -em, -es, -ern, -eln …): the rhyme starts a vowel earlier
  if (groups.length > 1 && /^e(n|r|l|m|s|rn|ln|ns|nt|rt|lt|st)?$/.test(w.slice(g.index)))
    g = groups[groups.length - 2];
  return w.slice(g.index);
}

/** Do the two lines (or words) rhyme? */
export function rhymes(a: string, b: string): boolean {
  const wa = lastWord(a);
  const wb = lastWord(b);
  if (!wa || !wb) return false;
  const sa = sound(wa);
  const sb = sound(wb);
  // the same word (or a compound ending in it: Haus/Rathaus) is no rhyme – short ones are (Mann/an)
  const [short, long] = sa.length <= sb.length ? [sa, sb] : [sb, sa];
  if (short === long || (short.length >= 4 && long.endsWith(short))) return false;
  return rhymeKey(wa) === rhymeKey(wb);
}
