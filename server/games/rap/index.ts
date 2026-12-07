import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RoundGame } from '../base.ts';
import { loadTextSets, parseLineFile, pickFresh, setsField, gameError, contentKey, type LineFile, type Picked } from '../../content.ts';
import { playerText } from '../../text.ts';
import { shuffle } from '../../util.ts';
import { mp3DurationMs } from './mp3.ts';
import { wavDurationMs } from '../../moderator/realtime.ts';
import { rhymes } from '../../../shared/rhyme.ts';
import { BAR_MS, type Bar, type BarTask, type RapSettings, type RapTypes, type ResultView, type VerseTiming, type VoteOption, type WordTask } from '../../../shared/games/rap.ts';
import type { GameDef, HostMsg } from '../../types.ts';
import type { ContentReport } from '../../report.ts';

const BUILTIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../content/reimschlacht');
const INTRO_MS = 16_000;
const RESULT_MS = 8_000;
const SCORES_MS = 7_000;
/** waiting for the voices at most this long */
const PREP_MAX_MS = 25_000;
const INTRO_BARS = 2;
const GAP_MS = 900;
export const MAX_WORD = 24;
export const MAX_BAR = 70;
/** 🔥/🍅 per phone and verse */
const MAX_REACTS = 15;
/** what a rapper says without a punchline */
export const STUTTER = 'Äh… ähm… äh…';
export const POINTS = { vote: 100, win: 100, sweep: 200, rhyme: 50 };
/** Realtime API voices – a different one per rapper */
const VOICES = ['cedar', 'marin', 'ash', 'coral', 'verse', 'sage', 'echo', 'shimmer'];
const RAP_STYLE = 'Du bist ein deutscher Battle-Rapper auf einer Bühne. Rappe den Text auf Deutsch – rhythmisch, druckvoll, '
  + 'mit viel Selbstbewusstsein und Angeberei, im Takt von etwa 90 BPM. Jede Zeile ist ein Takt: betone das letzte Wort '
  + 'jeder Zeile (den Reim) deutlich und mach danach eine kurze Pause. Zeilen, die nur aus „Äh… ähm“ bestehen, stotterst du verlegen.';

/** One word a rapper has to rhyme on: question for the word giver, examples (stand-ins), the setup line. */
export interface Slot {
  question: string;
  examples: string[];
  pre: string;
  post: string;
}

export interface Topic {
  topic: string;
  slots: Slot[];
  key: string;
}

/**
 * Battle file: one battle per line – "Thema | Frage [Beispiel, Beispiel] :: Zeile mit ___ | …"
 * (two slots). ___ is the word of the opponent and must end the line (punctuation may follow).
 */
export function parseTopicFile(text: string, fallbackTitle = 'Reimschlacht'): LineFile<Topic> & { topics: Topic[] } {
  const r = parseLineFile(text, fallbackTitle, (parts): Topic | string | null => {
    if (parts.length === 1 && !parts[0].trim()) return null;
    if (parts.length !== 3) return 'Format: Thema | Frage [Beispiele] :: Zeile ___ | Frage [Beispiele] :: Zeile ___';
    const topic = parts[0].trim();
    if (!topic || topic.length > 40) return 'Thema fehlt oder ist zu lang (max. 40 Zeichen)';
    const slots: Slot[] = [];
    for (const raw of parts.slice(1)) {
      const [q, line, ...rest] = raw.split('::').map((s) => s.trim());
      if (!q || !line || rest.length) return `„${raw.trim()}“: Frage und Zeile mit :: trennen`;
      const m = /^(.+?)\s*\[([^\]]+)\]$/.exec(q);
      if (!m) return `„${q}“: Beispiele in [eckigen Klammern] fehlen`;
      const examples = m[2].split(',').map((s) => s.trim()).filter(Boolean);
      if (!examples.length || examples.some((e) => e.length > MAX_WORD)) return `„${q}“: Beispiele fehlen oder sind zu lang (max. ${MAX_WORD} Zeichen)`;
      const gap = line.split('___');
      if (gap.length !== 2) return `„${line}“: genau eine Lücke ___ nötig`;
      if (!/^[\s.,!?…»«“”"')]*$/.test(gap[1])) return `„${line}“: die Lücke ___ muss am Zeilenende stehen`;
      if (line.length > 70) return `„${line}“: Zeile zu lang (max. 70 Zeichen)`;
      slots.push({ question: m[1], examples, pre: gap[0], post: gap[1].trim() });
    }
    return { topic, slots, key: contentKey(topic + slots.map((s) => s.pre).join('|')) };
  });
  return { ...r, topics: r.items };
}

export const loadTopicSets = (customDir: string | null) => loadTextSets(BUILTIN_DIR, customDir, parseTopicFile, { field: 'topics', tag: 'reimschlacht' });

/** Pairs of rappers; with an odd number the last battle has three. */
export function pairUp<T>(players: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i + 1 < players.length; i += 2) out.push(players.slice(i, i + 2));
  if (players.length % 2 && out.length) out[out.length - 1].push(players[players.length - 1]);
  else if (players.length === 1) out.push([...players]);
  return out;
}

export interface BattleScore {
  points: Record<string, number>;
  winner: string | null;
  sweep: string | null;
  forfeit: boolean;
}

/**
 * Scores a battle. verses: pid → has a verse (at least one punchline, not censored);
 * votes: voter → pid; rhymed: pid → punchlines that rhyme. Exported for tests.
 */
export function scoreBattle(rappers: string[], verses: Record<string, boolean>, votes: Map<string, string>, rhymed: Record<string, number>, mult = 1): BattleScore {
  const points: Record<string, number> = Object.fromEntries(rappers.map((p) => [p, verses[p] ? (rhymed[p] || 0) * POINTS.rhyme * mult : 0]));
  const live = rappers.filter((p) => verses[p]);
  if (live.length < 2) {
    const w = live[0] ?? null;
    if (w) points[w] += (POINTS.win + POINTS.sweep) * mult;
    return { points, winner: w, sweep: null, forfeit: true };
  }
  const count: Record<string, number> = Object.fromEntries(rappers.map((p) => [p, 0]));
  for (const v of votes.values()) if (v in count && verses[v]) count[v]++;
  for (const p of rappers) points[p] += count[p] * POINTS.vote * mult;
  const max = Math.max(...rappers.map((p) => count[p]));
  const top = rappers.filter((p) => count[p] === max);
  const winner = max > 0 && top.length === 1 ? top[0] : null;
  if (winner) points[winner] += POINTS.win * mult;
  const total = rappers.reduce((n, p) => n + count[p], 0);
  const sweep = winner && total >= 2 && count[winner] === total ? winner : null;
  if (sweep) points[sweep] += POINTS.sweep * mult;
  return { points, winner, sweep, forfeit: false };
}

interface Battle {
  topic: Picked<Topic>;
  rappers: string[];
  /** words[r][j]: the word rapper r has to rhyme on in bar j (given by the rapper after r) */
  words: (string | undefined)[][];
  /** stand-ins for missing words */
  wordBy: (string | null)[][];
  punches: (string | undefined)[][];
  bars: Bar[][];
  audio: (Buffer | null)[];
  timing: VerseTiming[];
  fire: number[];
  boo: number[];
}

type RapMsg = RapTypes['playerMsg'];

/**
 * "Reimschlacht": rap battles. Every round the players are paired up (a battle of three with an
 * odd number); everybody gives their opponent two words to rhyme on, then writes the punchlines
 * under their own setup lines. The TV performs the battles over a beat (rapped by the server's
 * voice if there is one), the others throw 🔥/🍅 and vote for the better verse.
 */
class Rap extends RoundGame<RapTypes, RapSettings> {
  topics: Picked<Topic>[];
  usedKeys: string[];
  round = 0;
  battles: Battle[] = [];
  battleNo = -1;
  active = -1;
  endsAt = 0;
  voice: boolean;
  voiceOf = new Map<string, string>();
  votes = new Map<string, number>();
  audVotes = new Map<string, number>();
  censored = new Set<number>();
  /** pid → reactions in the current verse */
  reacts = new Map<string, { n: number; at: number }>();
  sweeps = new Map<string, number>();

  constructor(ctx: Rap['ctx'], s: RapSettings) {
    super(ctx, s);
    const sets = loadTopicSets(ctx.config.rapDir).filter((x) => s.sets.includes(x.id));
    const need = pairUp(ctx.participants()).length * s.rounds;
    this.topics = pickFresh<Topic>(sets, need, ctx.content(), { field: 'topics' });
    if (this.topics.length < need) throw gameError('rap.errors.noTopics');
    this.usedKeys = this.topics.map((t) => t.key);
    this.voice = !!s.voice && ctx.canSpeak();
    ctx.participants().forEach((pid, i) => this.voiceOf.set(pid, VOICES[i % VOICES.length]));
  }

  override start() {
    this.initScores();
    this.phase = 'intro';
    const info = { rounds: this.s.rounds, points: POINTS, voice: this.voice };
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt: Date.now() + INTRO_MS, ...info });
    this.ctx.allPlayers(() => ({ screen: 'intro', key: 'intro', ...info }));
    this.ctx.audience({ screen: 'intro', key: 'intro', ...info });
    this.after(INTRO_MS, () => this.nextRound());
  }

  get mult() {
    return this.round;
  }

  base() {
    return { round: this.round, rounds: this.s.rounds };
  }

  /** The battle and seat of a player in this round. */
  seat(pid: string): { b: number; r: number } | null {
    for (let b = 0; b < this.battles.length; b++) {
      const r = this.battles[b].rappers.indexOf(pid);
      if (r >= 0) return { b, r };
    }
    return null;
  }

  // ------------------------------------------------------------------ words

  nextRound(): void {
    if (this.round >= this.s.rounds) return this.finish();
    this.round++;
    this.battles = pairUp(shuffle(this.ctx.participants())).map((rappers) => ({
      topic: this.topics.shift()!,
      rappers,
      words: rappers.map(() => []),
      wordBy: rappers.map(() => []),
      punches: rappers.map(() => []),
      bars: [],
      audio: [],
      timing: [],
      fire: rappers.map(() => 0),
      boo: rappers.map(() => 0),
    }));
    this.phase = 'words';
    this.endsAt = Date.now() + this.s.wordTime * 1000;
    this.broadcastWords();
    this.after(this.s.wordTime * 1000 + 300, () => this.startWrite());
  }

  /** The rapper a player gives words to: the one before them in their battle. */
  target(pid: string): { b: number; t: number } | null {
    const s = this.seat(pid);
    if (!s) return null;
    const k = this.battles[s.b].rappers.length;
    return { b: s.b, t: (s.r - 1 + k) % k };
  }

  wordTasks(pid: string): WordTask[] {
    const tg = this.target(pid);
    if (!tg) return [];
    const bt = this.battles[tg.b];
    return bt.topic.slots.map((sl, i) => ({ i, question: sl.question, examples: sl.examples.slice(0, 3), pre: sl.pre, post: sl.post, target: bt.rappers[tg.t] }));
  }

  wordsLeft(pid: string): WordTask[] {
    const tg = this.target(pid);
    if (!tg) return [];
    return this.wordTasks(pid).filter((w) => this.battles[tg.b].words[tg.t][w.i] === undefined);
  }

  broadcastWords() {
    const done = this.ctx.participants().filter((p) => !this.wordsLeft(p).length);
    const key = `w${this.round}`;
    this.ctx.host({ screen: 'words', key, ...this.base(), endsAt: this.endsAt, players: this.ctx.participants(), done });
    this.ctx.allPlayers((pid) => {
      const all = this.wordTasks(pid);
      const left = this.wordsLeft(pid);
      const s = this.seat(pid);
      const bt = s ? this.battles[s.b] : null;
      return {
        screen: 'words', key, ...this.base(), endsAt: this.endsAt, topic: bt?.topic.topic || '', opponent: left[0]?.target || all[0]?.target || '',
        current: left[0] || null, count: all.length, answered: all.length - left.length, max: MAX_WORD,
      };
    });
    this.ctx.audience({ screen: 'wait', key });
  }

  onWord(pid: string, msg: Extract<RapMsg, { a: 'word' }>) {
    const tg = this.target(pid);
    const i = Number(msg.i);
    if (!tg || !Number.isInteger(i)) return;
    const bt = this.battles[tg.b];
    if (!bt.topic.slots[i] || bt.words[tg.t][i] !== undefined) return;
    const text = playerText(msg.text, MAX_WORD, this.ctx.sfw);
    if (!/\p{L}/u.test(text)) return;
    bt.words[tg.t][i] = text;
    bt.wordBy[tg.t][i] = pid;
    if (!this.wordsLeft(pid).length) this.ctx.hostEvent({ e: 'done', pid });
    this.broadcastWords();
    if (this.ctx.onlineParticipants().every((p) => !this.wordsLeft(p).length)) this.after(700, () => this.startWrite());
  }

  // ------------------------------------------------------------------ bars

  startWrite() {
    if (this.phase !== 'words') return;
    // missing words: a stand-in from the examples
    for (const bt of this.battles) {
      bt.rappers.forEach((_, r) => bt.topic.slots.forEach((sl, j) => {
        if (bt.words[r][j] === undefined) {
          bt.words[r][j] = sl.examples[Math.floor(Math.random() * sl.examples.length)];
          bt.wordBy[r][j] = null;
        }
      }));
    }
    this.phase = 'write';
    this.endsAt = Date.now() + this.s.writeTime * 1000;
    this.broadcastWrite();
    this.after(this.s.writeTime * 1000 + 300, () => this.startBattles());
  }

  barTasks(pid: string): BarTask[] {
    const s = this.seat(pid);
    if (!s) return [];
    const bt = this.battles[s.b];
    return bt.topic.slots.map((sl, i) => ({ i, pre: sl.pre, word: bt.words[s.r][i] || '', post: sl.post, wordBy: bt.wordBy[s.r][i] ?? null }));
  }

  barsLeft(pid: string): BarTask[] {
    const s = this.seat(pid);
    if (!s) return [];
    return this.barTasks(pid).filter((t) => this.battles[s.b].punches[s.r][t.i] === undefined);
  }

  broadcastWrite() {
    const done = this.ctx.participants().filter((p) => !this.barsLeft(p).length);
    const key = `b${this.round}`;
    this.ctx.host({ screen: 'write', key, ...this.base(), endsAt: this.endsAt, players: this.ctx.participants(), done });
    this.ctx.allPlayers((pid) => {
      const all = this.barTasks(pid);
      const left = this.barsLeft(pid);
      const s = this.seat(pid);
      return {
        screen: 'write', key, ...this.base(), endsAt: this.endsAt, topic: s ? this.battles[s.b].topic.topic : '',
        current: left[0] || null, count: all.length, answered: all.length - left.length, max: MAX_BAR,
      };
    });
    this.ctx.audience({ screen: 'wait', key });
  }

  onBar(pid: string, msg: Extract<RapMsg, { a: 'bar' }>) {
    const s = this.seat(pid);
    const i = Number(msg.i);
    if (!s || !Number.isInteger(i)) return;
    const bt = this.battles[s.b];
    if (!bt.topic.slots[i] || bt.punches[s.r][i] !== undefined) return;
    const text = playerText(msg.text, MAX_BAR, this.ctx.sfw);
    if (!/\p{L}/u.test(text)) return;
    bt.punches[s.r][i] = text;
    this.ctx.stat(pid, 'bars');
    if (!this.barsLeft(pid).length) this.ctx.hostEvent({ e: 'done', pid });
    this.broadcastWrite();
    if (this.ctx.onlineParticipants().every((p) => !this.barsLeft(p).length)) this.after(700, () => this.startBattles());
  }

  // --------------------------------------------------------------- battles

  startBattles() {
    if (this.phase !== 'write') return;
    for (const bt of this.battles) {
      bt.bars = bt.rappers.map((_, r) => bt.topic.slots.map((sl, j): Bar => {
        const word = bt.words[r][j] || '';
        const punch = bt.punches[r][j] ?? null;
        return { pre: sl.pre, word, post: sl.post, wordBy: bt.wordBy[r][j] ?? null, punch, rhymes: !!punch && rhymes(`${sl.pre}${word}`, punch) };
      }));
      bt.audio = bt.rappers.map(() => null);
    }
    this.battleNo = -1;
    if (!this.voice) return this.nextBattle();
    // the voices: all verses at once, but not longer than PREP_MAX_MS
    this.phase = 'prep';
    const key = `p${this.round}`;
    this.ctx.host({ screen: 'prep', key, ...this.base() });
    this.ctx.allPlayers(() => ({ screen: 'prep', key, ...this.base() }));
    this.ctx.audience({ screen: 'wait', key });
    this.after(PREP_MAX_MS, () => this.nextBattle());
    const round = this.round;
    const jobs = this.battles.flatMap((bt) => bt.rappers.map(async (pid, r) => {
      const text = bt.bars[r].flatMap((b) => [`${b.pre}${b.word}${b.post}`, b.punch ?? STUTTER]).join('\n');
      bt.audio[r] = await this.ctx.speak(text, { voice: this.voiceOf.get(pid) || VOICES[0], instructions: RAP_STYLE, kind: 'rap' });
    }));
    Promise.allSettled(jobs).then(() => {
      if (this.phase === 'prep' && this.round === round && !this.ctx.disposed) this.skip();
    });
  }

  get battle(): Battle {
    return this.battles[this.battleNo];
  }

  nextBattle(): void {
    this.battleNo++;
    if (this.battleNo >= this.battles.length) return this.showScores();
    const bt = this.battle;
    this.phase = 'battle';
    this.active = -1;
    // verse r: one bar to step up, then a line per bar – or as long as the rapped voice
    let t = Date.now() + 300 + INTRO_BARS * BAR_MS;
    bt.timing = bt.rappers.map((_, r) => {
      const lines = bt.bars[r].length * 2;
      const ms = bt.audio[r] ? wavDurationMs(bt.audio[r]!) || mp3DurationMs(bt.audio[r]!) : 0;
      const lineMs = ms ? Math.max(900, ms / lines) : BAR_MS;
      const at = t + BAR_MS;
      t = at + lineMs * lines + GAP_MS;
      return { at, lineMs, lines };
    });
    this.broadcastBattle();
    this.after(bt.timing[0].at - BAR_MS - Date.now(), () => this.verse(0));
  }

  verse(r: number) {
    const bt = this.battle;
    this.active = r;
    this.reacts = new Map();
    // after a skip ("Weiter") or a late timer: move this and the following verses to now
    const shift = Date.now() + BAR_MS - bt.timing[r].at;
    for (let k = r; k < bt.timing.length; k++) bt.timing[k].at += shift;
    this.broadcastBattle();
    const audio = bt.audio[r];
    this.ctx.hostEvent({ e: 'verse', i: r, audio: audio ? audio.toString('base64') : null });
    const tm = bt.timing[r];
    const end = tm.at + tm.lineMs * tm.lines + GAP_MS - Date.now();
    if (r + 1 < bt.rappers.length) this.after(end, () => this.verse(r + 1));
    else this.after(end, () => this.startVote());
  }

  battleBase() {
    const bt = this.battle;
    return { ...this.base(), battle: this.battleNo + 1, battles: this.battles.length, topic: bt.topic.topic };
  }

  broadcastBattle() {
    const bt = this.battle;
    const key = `f${this.round}-${this.battleNo}`;
    this.ctx.host({
      screen: 'battle', key, ...this.battleBase(), rappers: bt.rappers,
      verses: bt.rappers.map((pid, r) => ({ pid, bars: bt.bars[r] })), timing: bt.timing, active: this.active, fire: bt.fire, boo: bt.boo,
    });
    const activePid = this.active >= 0 ? bt.rappers[this.active] : null;
    const phone = (pid: string | null) => ({ screen: 'battle' as const, key, ...this.base(), topic: bt.topic.topic, rappers: bt.rappers, active: activePid, canReact: !!activePid && activePid !== pid });
    this.ctx.allPlayers((pid) => phone(pid));
    this.ctx.audience(phone(null));
  }

  onReact(pid: string, kind: unknown) {
    if (this.phase !== 'battle' || this.active < 0 || (kind !== 'fire' && kind !== 'boo')) return;
    const bt = this.battle;
    if (bt.rappers[this.active] === pid) return;
    const now = Date.now();
    const r = this.reacts.get(pid) || { n: 0, at: 0 };
    if (r.n >= MAX_REACTS || now - r.at < 150) return;
    this.reacts.set(pid, { n: r.n + 1, at: now });
    (kind === 'fire' ? bt.fire : bt.boo)[this.active]++;
    this.ctx.hostEvent({ e: 'react', kind, to: this.active });
  }

  // ------------------------------------------------------------------- vote

  /** Everybody outside the battle; if nobody is (three players), the rappers vote for each other. */
  voters(): string[] {
    const bt = this.battle;
    const out = this.ctx.participants().filter((p) => !bt.rappers.includes(p));
    return out.length ? out : [...bt.rappers];
  }

  hasVerse(r: number): boolean {
    return !this.censored.has(r) && this.battle.bars[r].some((b) => b.punch);
  }

  startVote() {
    if (this.phase !== 'battle') return;
    const bt = this.battle;
    this.phase = 'vote';
    this.votes = new Map();
    this.audVotes = new Map();
    this.censored = new Set();
    this.active = -1;
    this.endsAt = Date.now() + this.s.voteTime * 1000;
    // a verse against silence needs no vote
    if (bt.rappers.filter((_, r) => this.hasVerse(r)).length < 2) return this.result();
    this.broadcastVote();
    this.after(this.s.voteTime * 1000 + 300, () => this.result());
  }

  options(): VoteOption[] {
    const bt = this.battle;
    return bt.rappers.map((pid, id) => ({ id, pid, bars: this.censored.has(id) ? [] : bt.bars[id], censored: this.censored.has(id) }));
  }

  voteBase() {
    return { screen: 'vote' as const, key: `v${this.round}-${this.battleNo}`, ...this.battleBase(), endsAt: this.endsAt, options: this.options() };
  }

  broadcastVote() {
    const base = this.voteBase();
    const voters = this.voters();
    this.ctx.host({ ...base, voters, done: [...this.votes.keys()], audience: this.audVotes.size });
    this.ctx.allPlayers((pid) => ({ ...base, mine: this.battle.rappers.indexOf(pid), canVote: voters.includes(pid), vote: this.votes.get(pid) ?? null }));
    this.ctx.audience({ ...base, mine: -1, canVote: true, vote: null });
  }

  onVote(pid: string, msg: Extract<RapMsg, { a: 'vote' }>, audience: boolean) {
    const id = Number(msg.id);
    const bt = this.battle;
    if (!bt?.rappers[id] || !this.hasVerse(id) || bt.rappers[id] === pid) return;
    if (audience) {
      if (this.audVotes.has(pid)) return;
      this.audVotes.set(pid, id);
      this.ctx.playerEvent(pid, { e: 'voted', id });
      this.broadcastVote();
      return;
    }
    if (!this.voters().includes(pid) || this.votes.has(pid)) return;
    this.votes.set(pid, id);
    this.ctx.hostEvent({ e: 'vote', pid });
    this.broadcastVote();
    if (this.voters().every((p) => !this.ctx.isOnline(p) || this.votes.has(p))) this.after(800, () => this.result());
  }

  override onHost(msg: HostMsg<RapTypes>) {
    if (msg.a === 'next') return this.skip();
    // censor a verse during the vote: it can't get votes anymore (votes for it are dropped)
    if (msg.a === 'censor' && this.phase === 'vote') {
      const id = Number(msg.id);
      if (!this.battle.rappers[id] || this.censored.has(id)) return undefined;
      this.censored.add(id);
      for (const m of [this.votes, this.audVotes]) for (const [p, v] of m) if (v === id) m.delete(p);
      if (this.battle.rappers.filter((_, r) => this.hasVerse(r)).length < 2) return this.result();
      this.broadcastVote();
    }
    return undefined;
  }

  onPlayer(pid: string, msg: RapMsg) {
    if (msg.a === 'word' && this.phase === 'words') return this.onWord(pid, msg);
    if (msg.a === 'bar' && this.phase === 'write') return this.onBar(pid, msg);
    if (msg.a === 'vote' && this.phase === 'vote') return this.onVote(pid, msg, false);
    if (msg.a === 'react') return this.onReact(pid, msg.kind);
    return undefined;
  }

  onAudience(pid: string, msg: RapMsg) {
    if (msg.a === 'vote' && this.phase === 'vote') this.onVote(pid, msg, true);
    if (msg.a === 'react') this.onReact(pid, msg.kind);
  }

  // ----------------------------------------------------------------- result

  result() {
    if (this.phase !== 'vote') return;
    this.phase = 'result';
    this.stopTimer();
    const { ctx } = this;
    const bt = this.battle;
    const verses = Object.fromEntries(bt.rappers.map((p, r) => [p, this.hasVerse(r)]));
    const votes = new Map([...this.votes].filter(([, id]) => !this.censored.has(id)).map(([v, id]) => [v, bt.rappers[id]]));
    const rhymed = Object.fromEntries(bt.rappers.map((p, r) => [p, bt.bars[r].filter((b) => b.rhymes).length]));
    const res = scoreBattle(bt.rappers, verses, votes, rhymed, this.mult);
    for (const [pid, n] of Object.entries(res.points)) if (n) this.addScore(pid, n);
    bt.rappers.forEach((pid, r) => {
      if (rhymed[pid]) ctx.stat(pid, 'rhymes', rhymed[pid]);
      if (bt.fire[r]) ctx.stat(pid, 'fire', bt.fire[r]);
      if (verses[pid] && rhymed[pid] === bt.bars[r].length) ctx.unlock(pid, 'reimmaschine');
      if (bt.fire[r] >= 15) ctx.unlock(pid, 'hitze');
      if (!bt.bars[r].some((b) => b.punch)) ctx.unlock(pid, 'stotterer');
    });
    if (res.winner) ctx.stat(res.winner, 'battlesWon');
    if (res.sweep) {
      ctx.unlock(res.sweep, 'micdrop');
      ctx.stat(res.sweep, 'sweeps');
      this.sweeps.set(res.sweep, (this.sweeps.get(res.sweep) || 0) + 1);
    }
    const view: ResultView = {
      screen: 'result', key: `r${this.round}-${this.battleNo}`, ...this.battleBase(),
      options: this.options().map((o) => ({
        ...o,
        voters: [...votes].filter(([, p]) => p === o.pid).map(([v]) => v),
        audience: [...this.audVotes.values()].filter((x) => x === o.id).length,
        points: res.points[o.pid] || 0,
        rhymes: verses[o.pid] ? rhymed[o.pid] : 0,
        fire: bt.fire[o.id],
        boo: bt.boo[o.id],
      })),
      winner: res.winner,
      sweep: res.sweep,
      forfeit: res.forfeit,
    };
    ctx.host(view);
    ctx.allPlayers((pid) => ({ ...view, mine: res.points[pid] ?? null }));
    ctx.audience(view);
    const name = (pid: string) => ctx.profile(pid)?.name || '?';
    const no = this.battleNo;
    ctx.moderate({
      kind: 'battle',
      what: res.winner ? 'Ein Rap-Battle ist entschieden.' : 'Ein Rap-Battle endet unentschieden.',
      facts: {
        thema: bt.topic.topic,
        sieger: res.winner ? name(res.winner) : null,
        alleStimmen: !!res.sweep,
        verse: bt.rappers.map((p, r) => ({ rapper: name(p), punchlines: bt.bars[r].map((b) => b.punch).filter(Boolean), stimmen: view.options[r].voters.length, feuer: bt.fire[r] })),
      },
      weight: res.sweep ? 0.8 : 0.5,
      stale: () => this.phase !== 'result' || this.battleNo !== no,
    });
    this.after(RESULT_MS, () => this.nextBattle());
  }

  showScores() {
    this.phase = 'scores';
    const standings = this.standings();
    const last = this.round >= this.s.rounds;
    this.ctx.host({ screen: 'scores', key: `s${this.round}`, standings, last });
    const by = new Map(standings.map((r) => [r.pid, r]));
    this.ctx.allPlayers((pid) => ({ screen: 'scores', key: `s${this.round}`, ...(by.get(pid) || {}), players: standings.length }));
    this.ctx.audience({ screen: 'wait', key: `s${this.round}` });
    this.after(SCORES_MS, () => this.nextRound());
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    const standings = this.standings();
    const winners = standings.filter((r) => r.rank === 1 && r.score > 0);
    if (standings.length >= 3 && winners.length === 1) ctx.unlock(winners[0].pid, 'champion');
    ctx.content().markUsed(this.usedKeys);
    ctx.save();
    ctx.finish(standings.map((r) => ({ id: r.pid, score: r.score })));
  }

  report() {
    const bt = this.battle;
    const topics = bt ? [bt.topic] : this.battles.map((x) => x.topic);
    if (!topics.length) return null;
    const own = topics.filter((t) => !t.setCustom);
    if (!own.length) return { set: topics[0].setTitle, custom: true, lines: [] };
    return { set: own[0].setTitle, lines: own.map((t): [string, string] => [t.topic, t.slots.map((s) => `${s.question}: ${s.pre}___${s.post}`).join(' / ')]) as ContentReport['lines'] };
  }

  onJoin() {
    // the battles are already paired up – late joiners watch and vote along as audience
    return false;
  }

  onLeave() {
    if (this.phase === 'words' && this.ctx.onlineParticipants().every((p) => !this.wordsLeft(p).length)) this.after(700, () => this.startWrite());
    if (this.phase === 'write' && this.ctx.onlineParticipants().every((p) => !this.barsLeft(p).length)) this.after(700, () => this.startBattles());
    if (this.phase === 'vote' && this.voters().every((p) => !this.ctx.isOnline(p) || this.votes.has(p))) this.after(800, () => this.result());
  }
}

const rap: GameDef<RapSettings, RapTypes> = {
  id: 'rap',
  /** BETA: only in :beta images (or with BETA_GAMES=1), marked with a badge */
  beta: true,
  icon: '📻',
  minPlayers: 3,
  maxPlayers: 10,
  audience: true,
  achievements: [
    { id: 'micdrop', icon: '🎤' },
    { id: 'reimmaschine', icon: '🎯' },
    { id: 'hitze', icon: '🔥' },
    { id: 'champion', icon: '👑' },
    { id: 'stotterer', icon: '😶', secret: true },
  ],
  stats: ['battlesWon', 'sweeps', 'rhymes', 'fire', 'bars'],

  async settingsSchema({ config, moderator, i18n }) {
    const sets = loadTopicSets(config.rapDir);
    const voice = !!moderator?.tts;
    return [
      { key: 'rounds', type: 'number', min: 1, max: 3, step: 1, default: 2 },
      { key: 'wordTime', type: 'number', min: 20, max: 90, step: 10, default: 40, unit: 's' },
      { key: 'writeTime', type: 'number', min: 45, max: 180, step: 15, default: 90, unit: 's' },
      { key: 'voteTime', type: 'number', min: 10, max: 60, step: 5, default: 20, unit: 's' },
      voice ? { key: 'voice', type: 'bool', default: true } : { key: 'voiceInfo', type: 'info', icon: '🔇', text: i18n.t('rap.settings.noVoice') },
      setsField(sets, { field: 'topics' }),
    ];
  },

  create(ctx, settings) {
    return new Rap(ctx, settings);
  },
};
export default rap;
