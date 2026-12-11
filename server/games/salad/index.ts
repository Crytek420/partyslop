import { RoundGame } from '../base.ts';
import {
  builtinDir,
  loadTextSets,
  parseLineFile,
  pickFresh,
  setsField,
  gameError,
  contentKey,
  type LineFile,
  type Picked,
} from '../../content.ts';
import { playerText } from '../../text.ts';
import { shuffle } from '../../util.ts';
import type { GameDef, HostMsg } from '../../types.ts';
import type { ContentReport } from '../../report.ts';
import {
  joinWords,
  type SaladResult,
  type SaladSettings,
  type SaladTypes,
  type Tile,
  type VoteOption,
  type Word,
} from '../../../shared/games/salad.ts';

type SaladMsg = SaladTypes['playerMsg'];

export interface Line {
  text: string;
  key: string;
}

const QUESTIONS_DIR = builtinDir('wortsalat');
const ICEBREAKERS_DIR = builtinDir('eisbrecher');
const INTRO_MS = 16_000;
const RESULT_MS = 8_000;
const SCORES_MS = 7_000;
/** icebreaker answers: at least this many words, at most MAX_SENTENCE characters */
export const MIN_WORDS = 5;
const MAX_SENTENCE = 100;
/** tiles per hand and per answer */
export const HAND_SIZE = 26;
export const MAX_TILES = 18;
export const POINTS = { vote: 100, win: 100, sweep: 200, mix: 150, supplier: 50, finalVote: 300 };

/** Fills thin hands (players who wrote nothing) – marked as nobody's words. */
const RESERVE = [
  'ich',
  'du',
  'und',
  'nicht',
  'immer',
  'mein',
  'sehr',
  'weil',
  'aber',
  'gerne',
  'nie',
  'Chef',
  'Kaffee',
  'heimlich',
  'ist',
  'habe',
  '!',
  '?',
  '.',
  ',',
];

// ------------------------------------------------------------------ content

function parseLines(text: string, fallbackTitle: string, max: number): LineFile<Line> {
  return parseLineFile(text, fallbackTitle, (parts): Line | string | null => {
    const line = parts.join(' | ').trim();
    if (!line) return null;
    if (line.length > max) return `Zeile zu lang (max. ${max} Zeichen)`;
    return { text: line, key: contentKey(line) };
  });
}

/** Question file: one question per line. */
export const parseQuestionFile = (text: string, fallbackTitle = 'Fragen') => {
  const r = parseLines(text, fallbackTitle, 140);
  return { ...r, questions: r.items };
};
/** Icebreaker file: one icebreaker per line. */
export const parseIcebreakerFile = (text: string, fallbackTitle = 'Eisbrecher') => {
  const r = parseLines(text, fallbackTitle, 140);
  return { ...r, icebreakers: r.items };
};

export const loadQuestionSets = (customDir: string | null) =>
  loadTextSets(QUESTIONS_DIR, customDir, parseQuestionFile, {
    field: 'questions',
    tag: 'wortsalat',
  });
export const loadIcebreakerSets = (customDir: string | null) =>
  loadTextSets(ICEBREAKERS_DIR, customDir, parseIcebreakerFile, {
    field: 'icebreakers',
    tag: 'eisbrecher',
  });

// ------------------------------------------------------------------ words

/** Words (letters, digits, inner hyphens/apostrophes) and single punctuation marks. */
const TOKEN_RE = /[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu;

/** Cuts a sentence into tiles: "Ich mag's, ehrlich!" → Ich, mag's, ",", ehrlich, "!" */
export function tokenize(text: string): string[] {
  return (String(text).match(TOKEN_RE) || []).filter((t) => t !== '-' && t !== '★');
}

export const isWord = (t: string) => /[\p{L}\p{N}]/u.test(t);
export const wordCount = (text: string) => tokenize(text).filter(isWord).length;

/**
 * Deals a hand to every player from the others' words: round robin over the authors (so every
 * other player is in every hand – the MIX bonus is always possible), no word twice in a hand.
 * Thin hands are filled from the reserve.
 */
export function dealHands(
  players: string[],
  words: Map<string, string[]>,
  size = HAND_SIZE,
): Map<string, Tile[]> {
  const hands = new Map<string, Tile[]>();
  for (const pid of players) {
    const queues = shuffle(players.filter((p) => p !== pid))
      .map((p) => ({ by: p, q: shuffle(words.get(p) || []) }))
      .filter((x) => x.q.length);
    const seen = new Set<string>();
    const picked: { text: string; by: string | null }[] = [];
    let punct = 0;
    while (picked.length < size && queues.some((x) => x.q.length)) {
      for (const x of queues) {
        if (picked.length >= size) break;
        // the next unused word of this author (at most 4 punctuation marks per hand)
        while (x.q.length) {
          const text = x.q.pop()!;
          const k = text.toLocaleLowerCase('de');
          if (seen.has(k) || (!isWord(text) && punct >= 4)) continue;
          seen.add(k);
          if (!isWord(text)) punct++;
          picked.push({ text, by: x.by });
          break;
        }
      }
    }
    for (const text of shuffle(RESERVE)) {
      if (picked.length >= Math.min(size, 14)) break;
      if (!seen.has(text.toLocaleLowerCase('de'))) picked.push({ text, by: null });
    }
    // something to end a sentence with
    if (!picked.some((t) => /^[.!?]$/.test(t.text))) picked.push({ text: '!', by: null });
    hands.set(
      pid,
      shuffle(picked).map((t, i) => ({ id: `h${i}`, ...t })),
    );
  }
  return hands;
}

/** The words of the question as tiles (q0, q1 …). */
export const questionTiles = (q: string): Tile[] =>
  tokenize(q).map((text, i) => ({ id: `q${i}`, text, by: null }));

/** Tile ids → words. null when an id is unknown, used twice, or there are too many / none. */
export function buildAnswer(ids: unknown, hand: Tile[], qTiles: Tile[]): Word[] | null {
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_TILES) return null;
  const all = new Map([...hand, ...qTiles].map((t) => [t.id, t]));
  const used = new Set<string>();
  const out: Word[] = [];
  for (const id of ids) {
    const t = typeof id === 'string' ? all.get(id) : undefined;
    if (!t || used.has(t.id)) return null;
    used.add(t.id);
    out.push({ text: t.text, by: t.by });
  }
  return out.some((w) => isWord(w.text)) ? out : null;
}

/** The different players whose words are in an answer (not the builder). */
export const authorsOf = (words: Word[], builder: string) => [
  ...new Set(words.map((w) => w.by).filter((b): b is string => !!b && b !== builder)),
];

/** How many authors an answer needs for the MIX bonus: 3 – or all others with only 3 players. */
export const mixNeeded = (players: number) => Math.max(2, Math.min(3, players - 1));

// ------------------------------------------------------------------ scoring

export interface DuelScore {
  points: Record<string, number>;
  winner: string | null;
  sweep: string | null;
  forfeit: boolean;
  mix: string[];
  suppliers: { pid: string; points: number }[];
}

/**
 * Scores a duel (or, with `final`, the final round where everybody answered). answers: pid → words
 * (null = none), votes: voter → pid voted for. Exported for tests.
 */
export function scoreDuel(
  authors: string[],
  answers: Record<string, Word[] | null | undefined>,
  votes: Map<string, string>,
  { mult = 1, need = 3, final = false } = {},
): DuelScore {
  const points: Record<string, number> = Object.fromEntries(authors.map((p) => [p, 0]));
  const add = (p: string, n: number) => {
    points[p] = (points[p] || 0) + n;
  };
  const answered = authors.filter((p) => answers[p]?.length);
  const count: Record<string, number> = Object.fromEntries(authors.map((p) => [p, 0]));
  for (const v of votes.values()) if (v in count && answers[v]?.length) count[v]++;
  const mix = answered.filter((p) => authorsOf(answers[p]!, p).length >= need);
  for (const p of mix) add(p, POINTS.mix * mult);
  let winner: string | null = null;
  let sweep: string | null = null;
  let forfeit = false;
  if (final) {
    for (const p of answered) add(p, count[p] * POINTS.finalVote);
    const best = Math.max(0, ...answered.map((p) => count[p]));
    const top = answered.filter((p) => count[p] === best);
    if (best > 0 && top.length === 1) winner = top[0];
  } else if (answered.length < 2) {
    // without an answer the other one wins by default
    forfeit = true;
    winner = answered[0] ?? null;
    if (winner) add(winner, (POINTS.win + POINTS.sweep) * mult);
  } else {
    for (const p of answered) add(p, count[p] * POINTS.vote * mult);
    const [a, b] = answered;
    if (count[a] !== count[b]) winner = count[a] > count[b] ? a : b;
    if (winner) add(winner, POINTS.win * mult);
    const total = count[a] + count[b];
    if (winner && total >= 2 && count[winner] === total) {
      sweep = winner;
      add(winner, POINTS.sweep * mult);
    }
  }
  // the players whose words made the winning answer get a share
  const suppliers =
    winner && !forfeit
      ? authorsOf(answers[winner]!, winner).map((pid) => ({ pid, points: POINTS.supplier * mult }))
      : [];
  for (const s of suppliers) add(s.pid, s.points);
  return { points, winner, sweep, forfeit, mix, suppliers };
}

/** Every player gets two items, every item two players: item i → players i and i+1. */
export function pairUp<P>(players: string[], items: P[]): { item: P; authors: string[] }[] {
  return players.map((_, i) => ({
    item: items[i],
    authors: [players[i], players[(i + 1) % players.length]],
  }));
}

// ------------------------------------------------------------------ game

interface Duel {
  question: Picked<Line>;
  qTiles: Tile[];
  authors: string[];
}

/**
 * "Wortsalat": icebreaker sentences are cut into word tiles and dealt to the others, who answer
 * questions with them. Two answers face off, everybody else votes. Words of three different
 * players in one answer earn the MIX bonus, words in a winning answer earn their author a share.
 */
class Salad extends RoundGame<SaladTypes, SaladSettings> {
  questions: Picked<Line>[];
  icebreakers: Picked<Line>[];
  round = 0;
  totalRounds: number;
  players: string[] = [];
  /** icebreakers of this round: index → authors, and pid → index → sentence */
  ice: { item: Picked<Line>; authors: string[] }[] = [];
  sentences: Record<string, string>[] = [];
  hands = new Map<string, Tile[]>();
  duels: Duel[] = [];
  /** duel index → pid → words */
  answers: Record<string, Word[]>[] = [];
  endsAt = 0;
  duelNo = -1;
  votes = new Map<string, number>();
  audVotes = new Map<string, number>();
  censored = new Set<number>();
  options: { pid: string; words: Word[] | null }[] = [];
  /** pid → how often their words were in a winning answer */
  supplied = new Map<string, number>();
  need: number;

  constructor(ctx: Salad['ctx'], s: SaladSettings) {
    super(ctx, s);
    const n = ctx.participants().length;
    this.totalRounds = s.rounds + (s.finalRound ? 1 : 0);
    this.need = mixNeeded(n);
    const sets = loadQuestionSets(ctx.config.saladDir).filter((x) => s.sets.includes(x.id));
    const needQ = n * s.rounds + (s.finalRound ? 1 : 0);
    this.questions = pickFresh<Line>(sets, needQ, ctx.content(), { field: 'questions' });
    if (this.questions.length < needQ) throw gameError('salad.errors.noQuestions');
    const needIce = n * this.totalRounds;
    this.icebreakers = pickFresh<Line>(
      loadIcebreakerSets(ctx.config.icebreakerDir).filter((x) => !(ctx.sfw && x.nsfw)),
      needIce,
      ctx.content('salad-ice'),
      { field: 'icebreakers' },
    );
    // few icebreakers: reuse them (other players, other answers)
    if (!this.icebreakers.length) throw gameError('salad.errors.noQuestions');
    while (this.icebreakers.length < needIce)
      this.icebreakers.push(...this.icebreakers.slice(0, needIce - this.icebreakers.length));
  }

  usedQ: string[] = [];
  usedIce: string[] = [];

  override start() {
    this.initScores();
    this.phase = 'intro';
    const info = {
      rounds: this.s.rounds,
      finalRound: this.s.finalRound,
      points: POINTS,
      minWords: MIN_WORDS,
      mixAuthors: this.need,
    };
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt: Date.now() + INTRO_MS, ...info });
    this.ctx.allPlayers(() => ({ screen: 'intro', key: 'intro', ...info }));
    this.ctx.audience({ screen: 'intro', key: 'intro', ...info });
    this.after(INTRO_MS, () => this.nextRound());
  }

  get isFinal() {
    return this.s.finalRound && this.round === this.totalRounds;
  }

  base(key: string) {
    return { key, round: this.round, rounds: this.totalRounds, final: this.isFinal };
  }

  // ------------------------------------------------------------------ write

  nextRound(): void {
    if (this.round >= this.totalRounds) return this.finish();
    this.round++;
    this.phase = 'write';
    this.players = shuffle(this.ctx.participants());
    const items = this.icebreakers.splice(0, this.players.length);
    this.usedIce.push(...items.map((x) => x.key));
    this.ice = pairUp(this.players, items);
    this.sentences = this.ice.map(() => ({}));
    this.endsAt = Date.now() + this.s.writeTime * 1000;
    this.broadcastWrite();
    this.after(this.s.writeTime * 1000 + 300, () => this.startBuild());
  }

  iceTodo(pid: string) {
    return this.ice
      .map((d, i) => ({ i, d }))
      .filter(({ i, d }) => d.authors.includes(pid) && this.sentences[i][pid] === undefined);
  }

  broadcastWrite() {
    const parts = this.ctx.participants();
    const key = `w${this.round}`;
    this.ctx.host({
      screen: 'write',
      ...this.base(key),
      endsAt: this.endsAt,
      players: parts,
      done: parts.filter((p) => !this.iceTodo(p).length),
    });
    this.ctx.allPlayers((pid) => {
      const todo = this.iceTodo(pid);
      const count = this.ice.filter((d) => d.authors.includes(pid)).length;
      return {
        screen: 'write',
        ...this.base(key),
        endsAt: this.endsAt,
        max: MAX_SENTENCE,
        minWords: MIN_WORDS,
        current: todo[0] ? { i: todo[0].i, prompt: todo[0].d.item.text } : null,
        count,
        answered: count - todo.length,
      };
    });
    this.ctx.audience({ screen: 'wait', key });
  }

  onWrite(pid: string, msg: Extract<SaladMsg, { a: 'write' }>) {
    const i = Number(msg.i);
    const d = this.ice[i];
    if (!d || !d.authors.includes(pid) || this.sentences[i][pid] !== undefined) return;
    const text = playerText(msg.text, MAX_SENTENCE, this.ctx.sfw);
    if (wordCount(text) < MIN_WORDS) {
      this.ctx.playerEvent(pid, { e: 'short', minWords: MIN_WORDS });
      return;
    }
    this.sentences[i][pid] = text;
    this.ctx.stat(pid, 'sentences');
    if (!this.iceTodo(pid).length) this.ctx.hostEvent({ e: 'done', pid });
    this.broadcastWrite();
    if (this.ctx.onlineParticipants().every((p) => !this.iceTodo(p).length))
      this.after(900, () => this.startBuild());
  }

  // ------------------------------------------------------------------ build

  startBuild() {
    if (this.phase !== 'write') return;
    this.phase = 'build';
    const words = new Map<string, string[]>();
    for (const s of this.sentences)
      for (const [pid, text] of Object.entries(s))
        words.set(pid, [...(words.get(pid) || []), ...tokenize(text)]);
    this.hands = dealHands(this.players, words);
    const pick = (q: Picked<Line>) => {
      this.usedQ.push(q.key);
      return { question: q, qTiles: questionTiles(q.text) };
    };
    if (this.isFinal)
      this.duels = [{ ...pick(this.questions.shift()!), authors: [...this.players] }];
    else
      this.duels = pairUp(this.players, this.questions.splice(0, this.players.length)).map((d) => ({
        ...pick(d.item),
        authors: d.authors,
      }));
    this.answers = this.duels.map(() => ({}));
    this.endsAt = Date.now() + this.s.buildTime * 1000;
    this.broadcastBuild();
    this.after(this.s.buildTime * 1000 + 300, () => this.startVotes());
  }

  todo(pid: string) {
    return this.duels
      .map((d, i) => ({ i, d }))
      .filter(({ i, d }) => d.authors.includes(pid) && this.answers[i][pid] === undefined);
  }

  broadcastBuild() {
    const parts = this.ctx.participants();
    const key = `b${this.round}`;
    const words = [...this.hands.values()].reduce((n, h) => n + h.length, 0);
    this.ctx.host({
      screen: 'build',
      ...this.base(key),
      endsAt: this.endsAt,
      players: parts,
      done: parts.filter((p) => !this.todo(p).length),
      words,
    });
    this.ctx.allPlayers((pid) => {
      const todo = this.todo(pid);
      const count = this.duels.filter((d) => d.authors.includes(pid)).length;
      const cur = todo[0];
      return {
        screen: 'build',
        ...this.base(key),
        endsAt: this.endsAt,
        maxTiles: MAX_TILES,
        mixAuthors: this.need,
        hand: this.hands.get(pid) || [],
        current: cur ? { i: cur.i, question: cur.d.question.text, qTiles: cur.d.qTiles } : null,
        count,
        answered: count - todo.length,
      };
    });
    this.ctx.audience({ screen: 'wait', key });
  }

  onAnswer(pid: string, msg: Extract<SaladMsg, { a: 'answer' }>) {
    const i = Number(msg.i);
    const d = this.duels[i];
    if (!d || !d.authors.includes(pid) || this.answers[i][pid] !== undefined) return;
    const words = buildAnswer(msg.tiles, this.hands.get(pid) || [], d.qTiles);
    if (!words) return;
    this.answers[i][pid] = words;
    this.ctx.stat(pid, 'answers');
    if (!this.todo(pid).length) this.ctx.hostEvent({ e: 'done', pid });
    this.broadcastBuild();
    if (this.ctx.onlineParticipants().every((p) => !this.todo(p).length))
      this.after(900, () => this.startVotes());
  }

  onPlayer(pid: string, msg: SaladMsg) {
    if (msg.a === 'write' && this.phase === 'write') return this.onWrite(pid, msg);
    if (msg.a === 'answer' && this.phase === 'build') return this.onAnswer(pid, msg);
    if (msg.a === 'vote' && this.phase === 'vote') return this.onVote(pid, msg, false);
    return undefined;
  }

  // ------------------------------------------------------------------- vote

  startVotes() {
    if (this.phase !== 'build') return;
    this.duelNo = -1;
    this.nextDuel();
  }

  nextDuel(): void {
    this.duelNo++;
    if (this.duelNo >= this.duels.length) return this.showScores();
    this.phase = 'vote';
    this.votes = new Map();
    this.audVotes = new Map();
    this.censored = new Set();
    const d = this.duels[this.duelNo];
    const ans = this.answers[this.duelNo];
    this.options = shuffle(d.authors.map((pid) => ({ pid, words: ans[pid] ?? null })));
    const answered = this.options.filter((o) => o.words).length;
    this.endsAt = Date.now() + this.s.voteTime * 1000;
    if (answered < 2 || (!this.isFinal && !this.voters().length)) return this.result();
    this.broadcastVote();
    this.after(this.s.voteTime * 1000 + 300, () => this.result());
  }

  voters(): string[] {
    const d = this.duels[this.duelNo];
    return this.ctx.participants().filter((p) => this.isFinal || !d.authors.includes(p));
  }

  optionView(): VoteOption[] {
    return this.options.map((o, id) => ({
      id,
      text: this.censored.has(id) || !o.words ? null : joinWords(o.words.map((w) => w.text)),
      censored: this.censored.has(id),
    }));
  }

  voteBase() {
    const d = this.duels[this.duelNo];
    return {
      screen: 'vote' as const,
      ...this.base(`v${this.round}-${this.duelNo}`),
      duel: this.duelNo + 1,
      duels: this.duels.length,
      question: d.question.text,
      endsAt: this.endsAt,
    };
  }

  hostVoteView() {
    return {
      ...this.voteBase(),
      options: this.optionView(),
      voters: this.voters(),
      done: [...this.votes.keys()],
      audience: this.audVotes.size,
    };
  }

  broadcastVote() {
    const base = this.voteBase();
    const voters = this.voters();
    this.ctx.host(this.hostVoteView());
    this.ctx.allPlayers((pid) => ({
      ...base,
      options: this.optionView(),
      mine: this.options.findIndex((o) => o.pid === pid),
      canVote: voters.includes(pid),
      vote: this.votes.get(pid) ?? null,
    }));
    this.ctx.audience({ ...base, options: this.optionView(), mine: -1, canVote: true, vote: null });
  }

  onVote(pid: string, msg: Extract<SaladMsg, { a: 'vote' }>, audience: boolean) {
    const id = Number(msg.id);
    const o = this.options[id];
    if (!o || !o.words || this.censored.has(id) || o.pid === pid) return;
    if (audience) {
      if (this.audVotes.has(pid)) return;
      this.audVotes.set(pid, id);
      this.ctx.playerEvent(pid, { e: 'voted', id });
      this.ctx.host(this.hostVoteView());
      return;
    }
    if (!this.voters().includes(pid) || this.votes.has(pid)) return;
    this.votes.set(pid, id);
    this.ctx.hostEvent({ e: 'vote', pid });
    this.broadcastVote();
    if (this.voters().every((p) => !this.ctx.isOnline(p) || this.votes.has(p)))
      this.after(800, () => this.result());
  }

  onAudience(pid: string, msg: SaladMsg) {
    if (msg.a === 'vote' && this.phase === 'vote') this.onVote(pid, msg, true);
  }

  override onHost(msg: HostMsg<SaladTypes>) {
    if (msg.a === 'next') return this.skip();
    if (msg.a === 'censor' && this.phase === 'vote') {
      const id = Number(msg.id);
      if (!this.options[id] || this.censored.has(id)) return undefined;
      this.censored.add(id);
      for (const m of [this.votes, this.audVotes])
        for (const [p, v] of m) if (v === id) m.delete(p);
      this.broadcastVote();
    }
    return undefined;
  }

  // ----------------------------------------------------------------- result

  result() {
    if (this.phase !== 'vote') return;
    this.phase = 'result';
    this.stopTimer();
    const { ctx } = this;
    const d = this.duels[this.duelNo];
    const votes = new Map(
      [...this.votes]
        .filter(([, id]) => !this.censored.has(id))
        .map(([v, id]) => [v, this.options[id].pid]),
    );
    const answers = Object.fromEntries(
      this.options.map((o, id) => [o.pid, this.censored.has(id) ? null : o.words]),
    );
    const res = scoreDuel(d.authors, answers, votes, {
      mult: this.isFinal ? 1 : this.round,
      need: this.need,
      final: this.isFinal,
    });
    for (const [pid, n] of Object.entries(res.points)) if (n) this.addScore(pid, n);
    if (res.sweep) {
      ctx.unlock(res.sweep, 'volltreffer');
      ctx.stat(res.sweep, 'sweeps');
    }
    if (res.winner) ctx.stat(res.winner, 'duelsWon');
    for (const p of res.mix) {
      ctx.stat(p, 'mixes');
      if (authorsOf(answers[p]!, p).length >= 4) ctx.unlock(p, 'salatbar');
    }
    for (const s of res.suppliers) {
      ctx.stat(s.pid, 'supplied');
      const n = (this.supplied.get(s.pid) || 0) + 1;
      this.supplied.set(s.pid, n);
      if (n === 3) ctx.unlock(s.pid, 'ghostwriter');
    }
    const view: SaladResult = {
      screen: 'result',
      ...this.base(`r${this.round}-${this.duelNo}`),
      question: d.question.text,
      options: this.options
        .map((o, id) => {
          const words = this.censored.has(id) ? [] : o.words || [];
          return {
            pid: o.pid,
            words,
            text: words.length ? joinWords(words.map((w) => w.text)) : null,
            censored: this.censored.has(id),
            voters: [...votes].filter(([, p]) => p === o.pid).map(([v]) => v),
            audience: [...this.audVotes.values()].filter((x) => x === id).length,
            points: res.points[o.pid] || 0,
            mix: res.mix.includes(o.pid),
          };
        })
        .sort((a, b) => b.voters.length - a.voters.length || b.points - a.points),
      suppliers: res.suppliers,
      sweep: res.sweep,
      forfeit: res.forfeit,
    };
    ctx.host(view);
    ctx.allPlayers((pid) => ({ ...view, mine: res.points[pid] ?? null }));
    ctx.audience(view);
    this.after(RESULT_MS + (this.isFinal ? 3_000 : 0), () => this.nextDuel());
    const duel = this.duelNo;
    ctx.moderate({
      kind: 'result',
      what: `${res.sweep ? `${this.pname(res.sweep)} hat alle Stimmen abgeräumt! ` : ''}Zwei aus Wort-Schnipseln gebaute Antworten auf dieselbe Frage, das Ergebnis steht. Kommentiere das Highlight kurz.`,
      facts: {
        frage: d.question.text,
        finale: this.isFinal || undefined,
        antworten: view.options.map((o) => ({
          name: this.pname(o.pid),
          text: o.text,
          stimmen: o.voters.length,
        })),
      },
      weight: res.sweep ? 0.9 : 0.6,
      stale: () => this.duelNo !== duel,
    });
  }

  showScores() {
    this.phase = 'scores';
    const standings = this.standings();
    const last = this.round >= this.totalRounds;
    this.ctx.host({ screen: 'scores', key: `s${this.round}`, standings, last });
    const by = new Map(standings.map((r) => [r.pid, r]));
    this.ctx.allPlayers((pid) => ({
      screen: 'scores',
      key: `s${this.round}`,
      ...(by.get(pid) || {}),
      players: standings.length,
    }));
    this.ctx.audience({ screen: 'wait', key: `s${this.round}` });
    this.after(SCORES_MS, () => this.nextRound());
    this.modStandings(this.round, this.totalRounds);
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    const standings = this.standings();
    const winners = standings.filter((r) => r.rank === 1 && r.score > 0);
    if (standings.length >= 3 && winners.length === 1) ctx.unlock(winners[0].pid, 'chefkoch');
    ctx.content().markUsed(this.usedQ);
    ctx.content('salad-ice').markUsed(this.usedIce);
    ctx.save();
    ctx.finish(standings.map((r) => ({ id: r.pid, score: r.score })));
  }

  report() {
    // while writing: the icebreakers of the round; afterwards the question(s) on screen
    const all =
      this.phase === 'write'
        ? this.ice.map((x) => x.item)
        : this.duels[this.duelNo]
          ? [this.duels[this.duelNo].question]
          : this.duels.map((x) => x.question);
    if (!all.length) return null;
    const lines = all.filter((p) => !p.setCustom);
    if (!lines.length) return { set: all[0].setTitle, custom: true, lines: [] };
    return {
      set: lines[0].setTitle,
      lines: lines.map((p, i): [string, string] => [
        lines.length > 1 ? `Frage ${i + 1}` : 'Frage',
        p.text,
      ]) as ContentReport['lines'],
    };
  }

  onJoin() {
    // the words are already dealt – late joiners vote along as audience
    return false;
  }

  onLeave() {
    if (
      this.phase === 'write' &&
      this.ctx.onlineParticipants().every((p) => !this.iceTodo(p).length)
    )
      this.after(900, () => this.startBuild());
    if (this.phase === 'build' && this.ctx.onlineParticipants().every((p) => !this.todo(p).length))
      this.after(900, () => this.startVotes());
    if (
      this.phase === 'vote' &&
      this.voters().every((p) => !this.ctx.isOnline(p) || this.votes.has(p))
    )
      this.after(800, () => this.result());
  }
}

const salad: GameDef<SaladSettings, SaladTypes> = {
  id: 'salad',
  order: 170,
  demo: { rounds: 1, writeTime: 30, buildTime: 45, voteTime: 10, finalRound: false },
  moderator: {
    talk: 0.5,
    about:
      'Wortsalat: Die Spieler beantworten Eisbrecher-Fragen, die Sätze werden in Wort-Schnipsel zerlegt; aus den Schnipseln der anderen bauen alle Antworten auf neue Fragen, je zwei Antworten treten gegeneinander an und alle stimmen ab.',
  },
  contentDirs: (config) => [QUESTIONS_DIR, config.saladDir],
  icon: '🥗',
  minPlayers: 3,
  maxPlayers: 10,
  audience: true,
  achievements: [
    { id: 'volltreffer', icon: '🎯' },
    { id: 'salatbar', icon: '🥗' },
    { id: 'ghostwriter', icon: '✒️' },
    { id: 'chefkoch', icon: '👨‍🍳' },
  ],
  stats: ['duelsWon', 'mixes', 'supplied', 'sweeps', 'answers'],

  async settingsSchema({ config }) {
    const sets = loadQuestionSets(config.saladDir);
    return [
      { key: 'rounds', type: 'number', min: 1, max: 3, step: 1, default: 2 },
      { key: 'writeTime', type: 'number', min: 30, max: 150, step: 15, default: 75, unit: 's' },
      { key: 'buildTime', type: 'number', min: 45, max: 180, step: 15, default: 100, unit: 's' },
      { key: 'voteTime', type: 'number', min: 10, max: 60, step: 5, default: 20, unit: 's' },
      { key: 'finalRound', type: 'bool', default: true },
      setsField(sets, { field: 'questions' }),
    ];
  },

  create(ctx, settings) {
    return new Salad(ctx, settings);
  },
};
export default salad;
