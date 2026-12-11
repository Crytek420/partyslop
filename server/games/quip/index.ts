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
import type { GameDef, HostMsg } from '../../types.ts';
import type { ContentReport } from '../../report.ts';
import type {
  QuipResult,
  QuipSettings,
  QuipTypes,
  VoteOption,
} from '../../../shared/games/quip.ts';

export interface Prompt {
  prompt: string;
  key: string;
}

/** Two (or, in the final, all) players answering the same prompt. */
interface Duel {
  prompt: Picked<Prompt>;
  authors: string[];
}

export interface DuelScore {
  points: Record<string, number>;
  sweep?: string | null;
  jinx?: boolean;
  winner?: string | null;
  forfeit?: boolean;
  count?: Record<string, number>;
}

type QuipMsg = QuipTypes['playerMsg'];
import { playerText, norm } from '../../text.ts';
import { shuffle } from '../../util.ts';

const BUILTIN_DIR = builtinDir('pointenduell');
const INTRO_MS = 14_000;
const RESULT_MS = 7_000;
const SCORES_MS = 7_000;
const MAX_ANSWER = 60;
export const POINTS = { vote: 100, win: 100, sweep: 200, finalVote: 300 };

/** Prompt file: one sentence per line, "___" marks the gap (optional – otherwise it's a question). */
export function parsePromptFile(
  text: string,
  fallbackTitle = 'Pointen',
): LineFile<Prompt> & { prompts: Prompt[] } {
  const r = parseLineFile(text, fallbackTitle, (parts): Prompt | string | null => {
    const prompt = parts.join(' | ').trim();
    if (!prompt) return null;
    if (prompt.length > 160) return 'Satz zu lang (max. 160 Zeichen)';
    return { prompt, key: contentKey(prompt) };
  });
  return { ...r, prompts: r.items };
}

export const loadPromptSets = (customDir: string | null) =>
  loadTextSets(BUILTIN_DIR, customDir, parsePromptFile, { field: 'prompts', tag: 'pointenduell' });

/** Every player gets two prompts, every prompt two players: prompt i → players i and i+1. */
export function assignPrompts<P>(
  players: string[],
  prompts: P[],
): { prompt: P; authors: string[] }[] {
  return players.map((_, i) => ({
    prompt: prompts[i],
    authors: [players[i], players[(i + 1) % players.length]],
  }));
}

/**
 * Scores a duel. answers: { [pid]: text|null }, votes: Map voter -> pid voted for.
 * Returns { points: { pid: n }, sweep: pid|null, jinx: bool, winner: pid|null }. Exported for tests.
 */
export function scoreDuel(
  authors: string[],
  answers: Record<string, string | null | undefined>,
  votes: Map<string, string>,
  mult = 1,
): DuelScore {
  const [a, b] = authors;
  const points: Record<string, number> = { [a]: 0, [b]: 0 };
  const ta = answers[a];
  const tb = answers[b];
  // only really identical answers (after normalizing case, accents, punctuation) cancel each other
  if (ta && tb && norm(ta) === norm(tb)) return { points, sweep: null, jinx: true, winner: null };
  // without an answer the other one wins by default
  if (!ta || !tb) {
    const w = ta ? a : tb ? b : null;
    if (w) points[w] = (POINTS.win + POINTS.sweep) * mult;
    return { points, sweep: null, jinx: false, winner: w, forfeit: true };
  }
  const count: Record<string, number> = { [a]: 0, [b]: 0 };
  for (const v of votes.values()) if (v in count) count[v]++;
  points[a] = count[a] * POINTS.vote * mult;
  points[b] = count[b] * POINTS.vote * mult;
  const total = count[a] + count[b];
  let winner: string | null = null;
  if (count[a] !== count[b]) winner = count[a] > count[b] ? a : b;
  if (winner) points[winner] += POINTS.win * mult;
  const sweep = winner && total >= 2 && count[winner] === total ? winner : null;
  if (sweep) points[sweep] += POINTS.sweep * mult;
  return { points, sweep, jinx: false, winner, count };
}

/**
 * "Pointen Duell": complete funny sentences. Two answers to the same prompt face off, everybody
 * else votes for the funnier one. A final round lets everybody answer the same prompt.
 */
class Quip extends RoundGame<QuipTypes, QuipSettings> {
  prompts: Picked<Prompt>[];
  /** keys of all prompts picked for this game */
  usedKeys: string[];
  round = 0;
  totalRounds: number;
  sweeps = new Map<string, number>();
  players: string[] = [];
  duels: Duel[] = [];
  /** duel index → pid → answer */
  answers: Record<string, string>[] = [];
  endsAt = 0;
  duelNo = -1;
  /** voter → option id */
  votes = new Map<string, number>();
  audVotes = new Map<string, number>();
  censored = new Set<number>();
  options: { pid: string; text: string | null }[] = [];

  constructor(ctx: Quip['ctx'], s: QuipSettings) {
    super(ctx, s);
    const sets = loadPromptSets(ctx.config.quipDir).filter((x) => s.sets.includes(x.id));
    const n = ctx.participants().length;
    const need = n * s.rounds + (s.finalRound ? 1 : 0);
    this.prompts = pickFresh<Prompt>(sets, need, ctx.content(), { field: 'prompts' });
    if (this.prompts.length < need) throw gameError('quip.errors.noPrompts');
    this.usedKeys = this.prompts.map((p) => p.key);
    this.totalRounds = s.rounds + (s.finalRound ? 1 : 0);
  }

  override start() {
    this.initScores();
    this.phase = 'intro';
    const info = { rounds: this.s.rounds, finalRound: this.s.finalRound, points: POINTS };
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt: Date.now() + INTRO_MS, ...info });
    this.ctx.allPlayers(() => ({ screen: 'intro', key: 'intro', ...info }));
    this.ctx.audience({ screen: 'intro', key: 'intro', ...info });
    this.after(INTRO_MS, () => this.nextRound());
  }

  get isFinal() {
    return this.s.finalRound && this.round === this.totalRounds;
  }

  get mult() {
    return this.round;
  }

  // ------------------------------------------------------------------ write

  nextRound(): void {
    if (this.round >= this.totalRounds) return this.finish();
    this.round++;
    this.phase = 'write';
    this.players = shuffle(this.ctx.participants());
    if (this.isFinal) {
      this.duels = [{ prompt: this.prompts.shift()!, authors: [...this.players] }];
    } else {
      this.duels = assignPrompts(this.players, this.prompts.splice(0, this.players.length));
    }
    this.answers = this.duels.map(() => ({}));
    this.endsAt = Date.now() + this.s.writeTime * 1000;
    this.broadcastWrite();
    this.after(this.s.writeTime * 1000 + 300, () => this.startVotes());
  }

  /** The prompts a player still has to answer: [{ i, prompt }] */
  todo(pid: string): { i: number; prompt: string; authors: string[] }[] {
    return this.duels
      .map((d, i) => ({ i, prompt: d.prompt.prompt, authors: d.authors }))
      .filter((d) => d.authors.includes(pid) && this.answers[d.i][pid] === undefined);
  }

  myPrompts(pid: string) {
    return this.duels
      .map((d, i) => ({ i, prompt: d.prompt.prompt, authors: d.authors }))
      .filter((d) => d.authors.includes(pid));
  }

  broadcastWrite() {
    const done = this.ctx.participants().filter((p) => !this.todo(p).length);
    this.ctx.host({
      screen: 'write',
      key: `w${this.round}`,
      round: this.round,
      rounds: this.totalRounds,
      final: this.isFinal,
      endsAt: this.endsAt,
      players: this.ctx.participants(),
      done,
    });
    this.ctx.allPlayers((pid) => {
      const todo = this.todo(pid);
      return {
        screen: 'write',
        key: `w${this.round}`,
        round: this.round,
        rounds: this.totalRounds,
        final: this.isFinal,
        endsAt: this.endsAt,
        max: MAX_ANSWER,
        current: todo[0] ? { i: todo[0].i, prompt: todo[0].prompt } : null,
        count: this.myPrompts(pid).length,
        answered: this.myPrompts(pid).length - todo.length,
      };
    });
    this.ctx.audience({ screen: 'wait', key: `w${this.round}` });
  }

  onPlayer(pid: string, msg: QuipMsg) {
    if (msg.a === 'answer' && this.phase === 'write') return this.onAnswer(pid, msg);
    if (msg.a === 'vote' && this.phase === 'vote') return this.onVote(pid, msg, false);
    return undefined;
  }

  onAnswer(pid: string, msg: Extract<QuipMsg, { a: 'answer' }>) {
    const i = Number(msg.i);
    const d = this.duels[i];
    if (!d || !d.authors.includes(pid) || this.answers[i][pid] !== undefined) return;
    const text = playerText(msg.text, MAX_ANSWER, this.ctx.sfw);
    if (!text) return;
    this.answers[i][pid] = text;
    this.ctx.stat(pid, 'answers');
    if (!this.todo(pid).length) this.ctx.hostEvent({ e: 'done', pid });
    this.broadcastWrite();
    if (this.ctx.onlineParticipants().every((p) => !this.todo(p).length))
      this.after(900, () => this.startVotes());
  }

  // ------------------------------------------------------------------- vote

  startVotes() {
    if (this.phase !== 'write') return;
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
    // the options: answers in random order, without names (missing answers are shown as such)
    this.options = shuffle(d.authors.map((pid) => ({ pid, text: ans[pid] ?? null })));
    // without two real answers (or in a duel nobody can vote) there is nothing to vote on
    const voters = this.voters();
    const answered = this.options.filter((o) => o.text).length;
    this.endsAt = Date.now() + this.s.voteTime * 1000;
    if (!this.isFinal && (answered < 2 || !voters.length)) return this.result();
    if (this.isFinal && answered < 2) return this.result();
    this.broadcastVote();
    this.after(this.s.voteTime * 1000 + 300, () => this.result());
    const duel = this.duelNo;
    this.ctx.moderate({
      kind: 'duel',
      what: 'Zwei Pointen zur selben Vorlage, alle stimmen gerade ab. Kommentiere kurz eine der Pointen – ohne zu sagen oder zu raten, wer sie geschrieben hat.',
      facts: { vorlage: d.prompt.prompt, pointen: this.options.map((o) => o.text).filter(Boolean) },
      hidden: d.authors.map((p) => this.pname(p)),
      weight: 0.35,
      stale: () => this.duelNo !== duel || this.phase !== 'vote',
    });
  }

  voters(): string[] {
    const d = this.duels[this.duelNo];
    return this.ctx.participants().filter((p) => this.isFinal || !d.authors.includes(p));
  }

  optionView(): VoteOption[] {
    return this.options.map((o, id) => ({
      id,
      text: this.censored.has(id) ? null : o.text,
      censored: this.censored.has(id),
    }));
  }

  voteBase() {
    const d = this.duels[this.duelNo];
    return {
      screen: 'vote' as const,
      key: `v${this.round}-${this.duelNo}`,
      round: this.round,
      rounds: this.totalRounds,
      final: this.isFinal,
      duel: this.duelNo + 1,
      duels: this.duels.length,
      prompt: d.prompt.prompt,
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
    this.ctx.host(this.hostVoteView());
    this.ctx.allPlayers((pid) => {
      const mine = this.options.findIndex((o) => o.pid === pid);
      const canVote = this.voters().includes(pid);
      return {
        ...base,
        options: this.optionView(),
        mine,
        canVote,
        vote: this.votes.get(pid) ?? null,
      };
    });
    this.ctx.audience({ ...base, options: this.optionView(), mine: -1, canVote: true, vote: null });
  }

  validVote(pid: string, id: number): boolean {
    const o = this.options[id];
    return !!o && !!o.text && !this.censored.has(id) && o.pid !== pid;
  }

  onVote(pid: string, msg: Extract<QuipMsg, { a: 'vote' }>, audience: boolean) {
    const id = Number(msg.id);
    if (!this.validVote(pid, id)) return;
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
    const open = this.voters().filter((p) => this.ctx.isOnline(p) && !this.votes.has(p));
    if (!open.length) this.after(800, () => this.result());
  }

  onAudience(pid: string, msg: QuipMsg) {
    if (msg.a === 'vote' && this.phase === 'vote') this.onVote(pid, msg, true);
  }

  override onHost(msg: HostMsg<QuipTypes>) {
    if (msg.a === 'next') return this.skip();
    // censor an answer during the vote: it can't get votes anymore (votes for it are dropped)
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
    if (this.phase !== 'vote' && this.phase !== 'write') return;
    this.phase = 'result';
    this.stopTimer();
    const { ctx } = this;
    const d = this.duels[this.duelNo];
    // votes are counted per author; censored answers get nothing
    const votes = new Map(
      [...this.votes]
        .filter(([, id]) => !this.censored.has(id))
        .map(([v, id]) => [v, this.options[id].pid]),
    );
    const answers = Object.fromEntries(
      this.options.map((o, id) => [o.pid, this.censored.has(id) ? null : o.text]),
    );
    let res: DuelScore;
    if (this.isFinal) {
      const points: Record<string, number> = Object.fromEntries(d.authors.map((p) => [p, 0]));
      for (const pid of votes.values()) points[pid] += POINTS.finalVote;
      res = { points };
    } else res = scoreDuel(d.authors, answers, votes, this.mult);
    for (const [pid, n] of Object.entries(res.points)) {
      if (n) this.addScore(pid, n);
    }
    if (res.sweep) {
      ctx.unlock(res.sweep, 'pointe');
      ctx.stat(res.sweep, 'sweeps');
      this.sweeps.set(res.sweep, (this.sweeps.get(res.sweep) || 0) + 1);
    }
    if (res.jinx) for (const p of d.authors) ctx.unlock(p, 'jinx');
    if (res.winner) ctx.stat(res.winner, 'duelsWon');
    const view: QuipResult = {
      screen: 'result',
      key: `r${this.round}-${this.duelNo}`,
      round: this.round,
      rounds: this.totalRounds,
      final: this.isFinal,
      prompt: d.prompt.prompt,
      options: this.options
        .map((o, id) => ({
          pid: o.pid,
          text: this.censored.has(id) ? null : o.text,
          censored: this.censored.has(id),
          voters: [...votes].filter(([, p]) => p === o.pid).map(([v]) => v),
          audience: [...this.audVotes.values()].filter((x) => x === id).length,
          points: res.points[o.pid] || 0,
        }))
        .sort((a, b) => b.voters.length - a.voters.length),
      sweep: res.sweep || null,
      jinx: !!res.jinx,
      forfeit: !!res.forfeit,
    };
    ctx.host(view);
    ctx.allPlayers((pid) => ({ ...view, mine: res.points[pid] ?? null }));
    ctx.audience(view);
    this.after(RESULT_MS + (this.isFinal ? 3_000 : 0), () => this.nextDuel());
    const duel = this.duelNo;
    ctx.moderate({
      kind: 'result',
      what: `${res.jinx ? 'Beide haben genau dasselbe geschrieben (Jinx)! ' : res.sweep ? `${this.pname(res.sweep)} hat alle Stimmen abgeräumt! ` : ''}Das Ergebnis des Duells steht. Kommentiere das Highlight kurz.`,
      facts: {
        vorlage: d.prompt.prompt,
        finale: this.isFinal || undefined,
        pointen: view.options.map((o) => ({
          name: this.pname(o.pid),
          text: o.text,
          stimmen: o.voters.length,
        })),
      },
      weight: res.sweep || res.jinx ? 0.9 : 0.6,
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
    if (standings.length >= 3 && winners.length === 1) ctx.unlock(winners[0].pid, 'comedian');
    ctx.content().markUsed(this.usedKeys);
    ctx.save();
    ctx.finish(standings.map((r) => ({ id: r.pid, score: r.score })));
  }

  report() {
    // during a vote: the prompt on screen; while writing: all prompts of the round
    const d = this.duels[this.duelNo];
    const all = d ? [d.prompt] : this.duels.map((x) => x.prompt);
    if (!all.length) return null;
    // own prompts are not reported; if only own prompts are on screen, say so
    const prompts = all.filter((p) => !p.setCustom);
    if (!prompts.length) return { set: all[0].setTitle, custom: true, lines: [] };
    return {
      set: prompts[0].setTitle,
      lines: prompts.map((p, i): [string, string] => [
        prompts.length > 1 ? `Satz ${i + 1}` : 'Satz',
        p.prompt,
      ]) as ContentReport['lines'],
    };
  }

  onJoin() {
    // the prompts are already handed out – late joiners vote along as audience
    return false;
  }

  onLeave() {
    if (this.phase === 'write' && this.ctx.onlineParticipants().every((p) => !this.todo(p).length))
      this.after(900, () => this.startVotes());
    if (
      this.phase === 'vote' &&
      this.voters().every((p) => !this.ctx.isOnline(p) || this.votes.has(p))
    )
      this.after(800, () => this.result());
  }
}

const quip: GameDef<QuipSettings, QuipTypes> = {
  id: 'quip',
  order: 110,
  demo: { rounds: 1, writeTime: 30, voteTime: 10, finalRound: false },
  moderator: {
    talk: 0.5,
    about:
      'Pointen Duell: Je zwei Spieler schreiben eine Pointe zur selben Vorlage, alle anderen stimmen ab.',
  },
  contentDirs: (config) => [BUILTIN_DIR, config.quipDir],
  icon: '🎤',
  minPlayers: 3,
  maxPlayers: 12,
  audience: true,
  achievements: [
    { id: 'pointe', icon: '💥' },
    { id: 'jinx', icon: '👯' },
    { id: 'comedian', icon: '🎤' },
  ],
  stats: ['duelsWon', 'sweeps', 'answers'],

  async settingsSchema({ config }) {
    const sets = loadPromptSets(config.quipDir);
    return [
      { key: 'rounds', type: 'number', min: 1, max: 3, step: 1, default: 2 },
      { key: 'writeTime', type: 'number', min: 30, max: 180, step: 15, default: 90, unit: 's' },
      { key: 'voteTime', type: 'number', min: 10, max: 60, step: 5, default: 20, unit: 's' },
      { key: 'finalRound', type: 'bool', default: true },
      setsField(sets, { field: 'prompts' }),
    ];
  },

  create(ctx, settings) {
    return new Quip(ctx, settings);
  },
};
export default quip;
