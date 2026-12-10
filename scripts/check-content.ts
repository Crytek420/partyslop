/**
 * Checks the built-in content of all games: parse errors, number of entries per game and set,
 * and duplicates (same question / word / figure / song in several places).
 *
 *   node scripts/check-content.ts          → summary, exit code 1 on errors or duplicates
 *   node scripts/check-content.ts -v       → also every set
 *   node scripts/check-content.ts -s       → also warn about similar questions
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSets, parseNumber } from '../server/games/quiz/questions.ts';
import { loadBluffSets } from '../server/games/bluff/index.ts';
import { loadWordSets } from '../server/games/draw/index.ts';
import { loadTabooSets } from '../server/games/taboo/index.ts';
import { loadPromptSets } from '../server/games/quip/index.ts';
import { loadStarterSets } from '../server/games/mutter/index.ts';
import { loadQuestionSets, loadIcebreakerSets } from '../server/games/salad/index.ts';
import { loadTopicSets } from '../server/games/rap/index.ts';
import { loadPlaceSets } from '../server/games/geo/index.ts';
import { loadFigureSets } from '../server/games/whoami/figures.ts';
import { builtinDir, loadTextSets } from '../server/content.ts';
import { parseSongFile, BUILTIN_SONGS_DIR } from '../server/music.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const verbose = process.argv.includes('-v');

interface Check {
  game: string;
  sets: {
    title: string;
    file: string;
    errors: { line: number; msg: string }[];
    [k: string]: any;
  }[];
  field: string;
  label: (it: any) => string;
}

const norm = (s: string) =>
  s
    .toLocaleLowerCase('de')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const checks: Check[] = [
  {
    game: 'Schätzomat / Quiz Poker',
    sets: loadSets(builtinDir('questions'), null),
    field: 'questions',
    label: (q) => q.q,
  },
  {
    game: 'Preisfieber',
    sets: loadSets(builtinDir('preisfieber'), null),
    field: 'questions',
    label: (q) => q.q,
  },
  { game: 'Lügenbaron', sets: loadBluffSets(null), field: 'questions', label: (q) => q.q },
  { game: 'Kritzeln', sets: loadWordSets(null), field: 'words', label: (w) => w.word },
  { game: 'Wortverbot', sets: loadTabooSets(null), field: 'cards', label: (c) => c.term },
  { game: 'Pointen-Duell', sets: loadPromptSets(null), field: 'prompts', label: (p) => p.prompt },
  { game: 'Deine Mutter Battle', sets: loadStarterSets(null), field: 'starters', label: (p) => p },
  {
    game: 'Wortsalat (Fragen)',
    sets: loadQuestionSets(null),
    field: 'questions',
    label: (q) => q.text,
  },
  {
    game: 'Wortsalat (Eisbrecher)',
    sets: loadIcebreakerSets(null),
    field: 'icebreakers',
    label: (q) => q.text,
  },
  { game: 'Reimschlacht', sets: loadTopicSets(null), field: 'topics', label: (t) => t.topic },
  { game: 'Kartenraten', sets: loadPlaceSets(null), field: 'places', label: (p) => p.name },
  {
    game: 'Wer bin ich?',
    sets: loadFigureSets(builtinDir('figures'), null),
    field: 'figures',
    label: (f) => f.name,
  },
  {
    game: 'Songquiz',
    sets: loadTextSets(BUILTIN_SONGS_DIR, null, parseSongFile, { field: 'songs', tag: 'songs' }),
    field: 'songs',
    label: (s) => `${s.artist} – ${s.title}`,
  },
];

let bad = 0;
// built-in estimation questions need two hand-written hints (Quiz Poker) that do not state the answer
for (const s of checks[0].sets) {
  // test/unit.test.ts requires at least 10 questions per built-in set
  if (s.questions.length < 10) {
    bad++;
    console.log(`  ✗ ${path.basename(s.file)}: nur ${s.questions.length} Fragen (mindestens 10)`);
  }
  for (const q of s.questions) {
    const nums = (q.hints || []).flatMap((h: string) =>
      (h.match(/\d[\d.,]*/g) || []).map((x) => parseNumber(x.replace(/[.,]$/, ''))),
    );
    const WORDS: Record<string, number> = {
      zwei: 2,
      drei: 3,
      vier: 4,
      fünf: 5,
      sechs: 6,
      sieben: 7,
      acht: 8,
      neun: 9,
      zehn: 10,
      elf: 11,
      zwölf: 12,
      zwanzig: 20,
      dreißig: 30,
      vierzig: 40,
      fünfzig: 50,
      hundert: 100,
      tausend: 1000,
    };
    for (const h of q.hints || [])
      for (const w of h.toLocaleLowerCase('de').split(/[^\p{L}]+/u))
        if (w in WORDS) nums.push(WORDS[w]);
    // leftovers from drafting, e.g. "Wie viele … nein: In welchem Jahr …"
    if (/…\s*nein\b|\bnein:|\?.*\?/i.test(q.q.replace(/„[^“]*“/g, ''))) {
      bad++;
      console.log(`  ✗ ${path.basename(s.file)}: Frage sieht nach Entwurfsresten aus – ${q.q}`);
    }
    if (q.hints?.length !== 2 || nums.includes(q.a)) {
      bad++;
      console.log(
        `  ✗ ${path.basename(s.file)}: Hinweise fehlen oder verraten die Antwort – ${q.q}`,
      );
    }
  }
}
// near duplicates among the questions (same important words) – only a warning, with -s
if (process.argv.includes('-s')) {
  const STOP = new Set([
    'wie',
    'viele',
    'viel',
    'ungefähr',
    'welchem',
    'jahr',
    'eine',
    'einer',
    'einem',
    'einen',
    'der',
    'die',
    'das',
    'den',
    'dem',
    'des',
    'hat',
    'ist',
    'war',
    'wurde',
    'mit',
    'von',
    'auf',
    'für',
    'und',
    'oder',
    'stand',
    'insgesamt',
    'pro',
  ]);
  const words = (q: string) =>
    new Set(
      norm(q)
        .split(' ')
        .filter((w) => w.length > 2 && !STOP.has(w)),
    );
  const all = checks.slice(0, 2).flatMap((c) =>
    c.sets.flatMap((s) =>
      (s[c.field] as any[]).map((it) => ({
        q: c.label(it) as string,
        a: it.a,
        f: path.basename(s.file),
        w: words(c.label(it)),
      })),
    ),
  );
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const [x, y] = [all[i], all[j]];
      const inter = [...x.w].filter((w) => y.w.has(w)).length;
      const sim = inter / Math.max(1, Math.min(x.w.size, y.w.size));
      if (Math.min(x.w.size, y.w.size) >= 3 && sim >= 0.75 && (sim === 1 || x.a === y.a))
        console.log(`  ~ ähnlich: "${x.q}" (${x.f}) ↔ "${y.q}" (${y.f})`);
    }
  }
}
// "Wer bin ich?": a hint must never contain the full name (same rule as test/whoami.test.ts)
for (const s of checks.find((c) => c.field === 'figures')!.sets) {
  for (const f of s.figures) {
    for (const h of f.hints) {
      if (h.toLowerCase().includes(f.name.toLowerCase())) {
        bad++;
        console.log(`  ✗ ${path.basename(s.file)}: Hinweis enthält den Namen – ${f.name}: ${h}`);
      }
    }
  }
}
// "Wer bin ich?": warn when a hint contains the name or an accepted alias (with -s)
for (const s of process.argv.includes('-s')
  ? checks.find((c) => c.field === 'figures')!.sets
  : []) {
  for (const f of s.figures) {
    const names = [f.name, ...f.aliases]
      .map((n: string) => norm(n))
      .filter((n: string) => n.length >= 4);
    for (const h of f.hints) {
      const text = ` ${norm(h)} `;
      const hit = names.find((n: string) => text.includes(` ${n} `));
      if (hit) {
        console.log(`  ~ ${path.basename(s.file)}: Hinweis verrät "${hit}" – ${f.name}: ${h}`);
      }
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
