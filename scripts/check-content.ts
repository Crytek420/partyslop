/**
 * Checks the built-in content of all games: parse errors, number of entries per game and set,
 * and duplicates (same question / word / figure / song in several places).
 *
 *   node scripts/check-content.ts          → summary, exit code 1 on errors or duplicates
 *   node scripts/check-content.ts -v       → also every set
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSets, parseNumber } from '../server/games/quiz/questions.ts';
import { loadBluffSets } from '../server/games/bluff/index.ts';
import { loadWordSets } from '../server/games/draw/index.ts';
import { loadTabooSets } from '../server/games/taboo/index.ts';
import { loadPromptSets } from '../server/games/quip/index.ts';
import { loadPlaceSets } from '../server/games/geo/index.ts';
import { loadFigureSets } from '../server/games/whoami/figures.ts';
import { loadTextSets } from '../server/content.ts';
import { parseSongFile, BUILTIN_SONGS_DIR } from '../server/music.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const verbose = process.argv.includes('-v');

interface Check {
  game: string;
  sets: { title: string; file: string; errors: { line: number; msg: string }[]; [k: string]: any }[];
  field: string;
  label: (it: any) => string;
}

const norm = (s: string) => s.toLocaleLowerCase('de').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const checks: Check[] = [
  { game: 'Schätzomat / Quiz Poker', sets: loadSets(path.join(ROOT, 'questions'), null), field: 'questions', label: (q) => q.q },
  { game: 'Preisfieber', sets: loadSets(path.join(ROOT, 'content/preisfieber'), null), field: 'questions', label: (q) => q.q },
  { game: 'Lügenbaron', sets: loadBluffSets(null), field: 'questions', label: (q) => q.q },
  { game: 'Kritzeln', sets: loadWordSets(null), field: 'words', label: (w) => w.word },
  { game: 'Wortverbot', sets: loadTabooSets(null), field: 'cards', label: (c) => c.term },
  { game: 'Pointen-Duell', sets: loadPromptSets(null), field: 'prompts', label: (p) => p.prompt },
  { game: 'Kartenraten', sets: loadPlaceSets(null), field: 'places', label: (p) => p.name },
  { game: 'Wer bin ich?', sets: loadFigureSets(path.join(ROOT, 'figures'), null), field: 'figures', label: (f) => f.name },
  { game: 'Songquiz', sets: loadTextSets(BUILTIN_SONGS_DIR, null, parseSongFile, { field: 'songs', tag: 'songs' }), field: 'songs', label: (s) => `${s.artist} – ${s.title}` },
];

let bad = 0;
// built-in estimation questions need two hand-written hints (Quiz Poker) that do not state the answer
for (const s of checks[0].sets) {
  for (const q of s.questions) {
    const nums = (q.hints || []).flatMap((h: string) => (h.match(/\d[\d.,]*/g) || []).map((x) => parseNumber(x.replace(/[.,]$/, ''))));
    if (q.hints?.length !== 2 || nums.includes(q.a)) {
      bad++;
      console.log(`  ✗ ${path.basename(s.file)}: Hinweise fehlen oder verraten die Antwort – ${q.q}`);
    }
  }
}
for (const c of checks) {
  const seen = new Map<string, string>();
  const dups: string[] = [];
  let total = 0;
  for (const s of c.sets) {
    const items = s[c.field] as any[];
    total += items.length;
    if (verbose) console.log(`    ${String(items.length).padStart(4)}  ${s.title}`);
    for (const e of s.errors) {
      bad++;
      console.log(`  ✗ ${path.relative(ROOT, s.file)}:${e.line} ${e.msg}`);
    }
    for (const it of items) {
      const k = norm(c.label(it));
      const where = `${path.basename(s.file)}`;
      if (seen.has(k)) dups.push(`"${c.label(it)}" (${seen.get(k)} + ${where})`);
      else seen.set(k, where);
    }
  }
  console.log(`${String(total).padStart(5)}  ${c.game} (${c.sets.length} Sets)`);
  for (const d of dups) {
    bad++;
    console.log(`  ✗ doppelt: ${d}`);
  }
}
process.exit(bad ? 1 : 0);
