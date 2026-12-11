/**
 * The last line of defence against spoilers: whatever the model answers is checked against the
 * secret (the word that is being drawn, the answer of a question …) before anybody hears it.
 * Errs on the safe side – a dropped comment is cheaper than a spoiled round.
 */
import { norm, sameAnswer } from '../text.ts';

const MAX_LEN = 240;

/** True if `text` names one of the secrets (also inflected, in a compound or with a typo). */
export function leaksSecret(text: string, secrets: readonly string[] = []): boolean {
  const said = norm(text);
  if (!said) return false;
  const tokens = said.split(' ');
  for (const secret of secrets) {
    const s = norm(secret);
    if (!s) continue;
    if (` ${said} `.includes(` ${s} `)) return true;
    // every meaningful word of the secret on its own ("Rote Karte" → "karte")
    const words = s.split(' ').filter((w) => w.length >= 4 || /^\d+$/.test(w));
    if (!words.length) words.push(s);
    for (const w of words) {
      for (const tok of tokens) {
        if (tok === w) return true;
        if (w.length < 4) continue;
        // inflections and compounds: "Giraffen", "Giraffenhals", "Babygiraffe"
        if (tok.includes(w) || (tok.length >= 4 && w.includes(tok) && tok.length >= w.length - 2))
          return true;
        if (sameAnswer(tok, w, 0.8)) return true;
      }
    }
  }
  return false;
}

/**
 * Makes a model answer speakable: no quotes, markdown, emojis or stage directions, one line,
 * at most MAX_LEN characters (cut at a sentence end if possible). Empty when nothing is left.
 */
export function cleanComment(raw: string): string {
  let s = String(raw || '')
    .replace(/\*\*|__|`|#+\s/g, '')
    .replace(/\((?:lacht|seufzt|grinst|räuspert sich|pause)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  // "Moderator: …" prefixes and surrounding quotes
  s = s
    .replace(/^(moderator|kommentar|antwort)\s*:\s*/i, '')
    .replace(/^["„“'»«]+|["“”'»«]+$/g, '')
    .trim();
  if (s.length > MAX_LEN) {
    const cut = s.slice(0, MAX_LEN);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    s = end > 40 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, '')} …`;
  }
  return s;
}
