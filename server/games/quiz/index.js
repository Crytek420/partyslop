import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSets, pickQuestions } from './questions.js';

const BUILTIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../questions');

export const POINTS = { closest: 3, second: 1, exactBonus: 2 };
const INTRO_MS = 14_000;
const SCORES_MS = 6_500;

/**
 * Scores one round. Exported for tests.
 * @param {number} correct
 * @param {{pid:string, value:number, at:number}[]} answers  at = ms after question start
 */
export function scoreRound(correct, answers) {
  const guesses = answers.map((a) => ({ ...a, diff: Math.abs(a.value - correct) }));
  guesses.sort((x, y) => x.diff - y.diff || x.at - y.at);
  const distinct = [...new Set(guesses.map((g) => g.diff))];
  const eps = Math.max(1e-9, Math.abs(correct) * 1e-9);
  for (const g of guesses) {
    g.place = distinct.indexOf(g.diff) + 1;
    g.exact = g.diff <= eps;
    g.points = 0;
    if (g.place === 1) g.points += POINTS.closest;
    else if (g.place === 2 && guesses.length > 2) g.points += POINTS.second;
    if (g.exact) g.points += POINTS.exactBonus;
    const ratio = correct !== 0 && g.value !== 0 ? g.value / correct : null;
    g.wayOff = ratio !== null ? (ratio >= 10 || ratio <= 0.1) : (correct !== 0 && g.value === 0 ? false : g.diff >= 1000);
    g.closeCall = !g.exact && correct !== 0 && g.diff / Math.abs(correct) <= 0.01;
  }
  return guesses;
}

/**
 * "Preisfieber" style scoring: the closest guess that is NOT higher than the real price wins.
 * Over-bidders get nothing. Exported for tests.
 */
export function scorePrice(correct, answers) {
  const eps = Math.max(1e-9, Math.abs(correct) * 1e-9);
  const valid = answers.filter((a) => a.value <= correct + eps);
  const scored = scoreRound(correct, valid).map((g) => ({ ...g, over: false, wayOff: g.value <= correct * 0.1 }));
  const over = answers.filter((a) => a.value > correct + eps).map((a) => ({
    ...a, diff: a.value - correct, over: true, place: null, points: 0, exact: false, closeCall: false, wayOff: a.value >= correct * 10,
  })).sort((x, y) => x.diff - y.diff);
  return [...scored, ...over];
}

/** The default variant: the Schätzomat. Other games reuse the engine with their own content and scoring. */
export const QUIZ_VARIANT = {
  ns: 'quiz',
  icon: '🔢',
  loadSets: (config) => loadSets(BUILTIN_DIR, config.questionsDir),
  score: scoreRound,
};

export class Quiz {
  constructor(ctx, s, variant = QUIZ_VARIANT) {
    this.ctx = ctx;
    this.s = s;
    this.v = variant;
    const sets = variant.loadSets(ctx.config).filter((x) => s.sets.includes(x.id));
    const data = ctx.data();
    this.questions = pickQuestions(sets, s.rounds, data.recent || []);
    if (!this.questions.length) {
      const err = new Error('no questions');
      err.i18nKey = `${variant.ns}.errors.noQuestions`;
      throw err;
    }
    this.rounds = this.questions.length;
    this.round = 0;
    this.scores = new Map();
    this.streak = new Map();
    this.roundWins = new Map();
    this.phase = 'init';
    this.cancel = null;
    this.pending = null;
  }

  start() {
    for (const pid of this.ctx.participants()) this.scores.set(pid, 0);
    this.phase = 'intro';
    const endsAt = Date.now() + INTRO_MS;
    this.ctx.host({ screen: 'intro', key: 'intro', ns: this.v.ns, icon: this.v.icon, rounds: this.rounds, answerTime: this.s.answerTime, endsAt, points: POINTS });
    this.ctx.allPlayers(() => this.playerIntro());
    this.after(INTRO_MS, () => this.question());
  }

  playerIntro() {
    return { screen: 'intro', key: 'intro', ns: this.v.ns, icon: this.v.icon, rounds: this.rounds, points: POINTS };
  }

  after(ms, fn) {
    this.cancel?.();
    this.pending = fn;
    this.cancel = this.ctx.timer(ms, () => {
      this.pending = null;
      this.cancel = null;
      fn();
    });
  }

  skip() {
    if (!this.pending) return;
    const fn = this.pending;
    this.cancel?.();
    this.pending = null;
    this.cancel = null;
    fn();
  }

  // ------------------------------------------------------------------ question

  question() {
    if (this.round >= this.rounds) return this.finish();
    this.q = this.questions[this.round++];
    this.phase = 'question';
    this.answers = new Map();
    this.startedAt = Date.now();
    this.endsAt = this.startedAt + this.s.answerTime * 1000;
    this.ctx.host(this.hostQuestion());
    this.ctx.allPlayers((pid) => this.playerQuestion(pid));
    this.after(this.s.answerTime * 1000 + 250, () => this.reveal());
  }

  hostQuestion() {
    return {
      screen: 'question',
      key: `q${this.round}`,
      round: this.round,
      rounds: this.rounds,
      text: this.q.q,
      unit: this.q.unit,
      set: { title: this.q.setTitle, icon: this.q.setIcon },
      startedAt: this.startedAt,
      endsAt: this.endsAt,
      answered: [...this.answers.keys()],
      waiting: this.ctx.participants(),
    };
  }

  playerQuestion(pid) {
    const a = this.answers.get(pid);
    return {
      screen: 'question',
      key: `q${this.round}`,
      round: this.round,
      rounds: this.rounds,
      text: this.q.q,
      unit: this.q.unit,
      endsAt: this.endsAt,
      submitted: !!a,
      value: a ? a.value : null,
    };
  }

  onPlayer(pid, msg) {
    if (msg.a !== 'answer' || this.phase !== 'question' || this.answers.has(pid)) return;
    const value = Number(msg.value);
    if (!Number.isFinite(value) || Math.abs(value) > 1e15) return;
    this.answers.set(pid, { value, at: Date.now() - this.startedAt });
    this.ctx.player(pid, this.playerQuestion(pid));
    this.ctx.host(this.hostQuestion());
    this.ctx.hostEvent({ e: 'answered', pid });
    const waitingFor = this.ctx.onlineParticipants().filter((p) => !this.answers.has(p));
    if (waitingFor.length === 0) this.after(900, () => this.reveal());
  }

  onJoin(pid) {
    if (!this.scores.has(pid)) this.scores.set(pid, 0);
    this.ctx.player(pid, this.currentPlayerView(pid));
    if (this.phase === 'question') this.ctx.host(this.hostQuestion());
    return true;
  }

  onReconnect(pid) {
    // views are kept by the room, nothing to do
    return pid;
  }

  onLeave() {
    if (this.phase !== 'question') return;
    const online = this.ctx.onlineParticipants();
    if (online.length && online.every((p) => this.answers.has(p))) this.after(900, () => this.reveal());
  }

  currentPlayerView(pid) {
    switch (this.phase) {
      case 'question': return this.playerQuestion(pid);
      case 'intro': return this.playerIntro();
      default: return { screen: 'wait', key: `w${this.round}` };
    }
  }

  onHost(msg) {
    if (msg.a === 'next') this.skip();
  }

  // -------------------------------------------------------------------- reveal

  reveal() {
    if (this.phase !== 'question') return;
    this.phase = 'reveal';
    const { ctx, q } = this;
    const guesses = this.v.score(q.a, [...this.answers].map(([pid, a]) => ({ pid, ...a })));
    const anyAnswer = guesses.length > 0;

    for (const g of guesses) {
      this.scores.set(g.pid, (this.scores.get(g.pid) || 0) + g.points);
      ctx.stat(g.pid, 'answers');
      if (g.exact) {
        ctx.stat(g.pid, 'perfect');
        ctx.unlock(g.pid, 'perfect_answer');
      }
      if (g.closeCall) ctx.unlock(g.pid, 'close_call');
      if (g.wayOff) ctx.unlock(g.pid, 'way_off');
      if (g.place === 1) {
        ctx.stat(g.pid, 'roundsWon');
        this.roundWins.set(g.pid, (this.roundWins.get(g.pid) || 0) + 1);
        const st = (this.streak.get(g.pid) || 0) + 1;
        this.streak.set(g.pid, st);
        if (st === 3) ctx.unlock(g.pid, 'streak');
        if (g.at <= 5000) ctx.unlock(g.pid, 'quick_draw');
      } else {
        this.streak.set(g.pid, 0);
      }
    }
    for (const pid of ctx.participants()) if (!this.answers.has(pid)) this.streak.set(pid, 0);

    const missing = ctx.participants().filter((pid) => !this.answers.has(pid));
    ctx.host({
      screen: 'reveal',
      key: `r${this.round}`,
      round: this.round,
      rounds: this.rounds,
      text: q.q,
      unit: q.unit,
      info: q.info,
      correct: q.a,
      guesses: guesses.map(({ pid, value, diff, points, place, exact, over }) => ({ pid, value, diff, points, place, exact, over: !!over })),
      missing,
    });
    const byPid = new Map(guesses.map((g) => [g.pid, g]));
    ctx.allPlayers((pid) => {
      const g = byPid.get(pid);
      return {
        screen: 'reveal',
        key: `r${this.round}`,
        correct: q.a,
        unit: q.unit,
        mine: g ? { value: g.value, diff: g.diff, points: g.points, place: g.place, exact: g.exact, over: !!g.over } : null,
        total: guesses.length,
      };
    });
    const duration = anyAnswer ? Math.min(22_000, 8_500 + 650 * guesses.length) : 5_000;
    this.after(duration, () => this.showScores());
  }

  standings() {
    const arr = [...this.scores].map(([pid, score]) => ({ pid, score }));
    arr.sort((a, b) => b.score - a.score);
    let last = null;
    let rank = 0;
    arr.forEach((r, i) => {
      if (r.score !== last) rank = i + 1;
      r.rank = rank;
      last = r.score;
    });
    return arr;
  }

  showScores() {
    this.phase = 'scores';
    const deltas = new Map();
    // points of the round just played
    const guesses = this.v.score(this.q.a, [...this.answers].map(([pid, a]) => ({ pid, ...a })));
    for (const g of guesses) deltas.set(g.pid, g.points);
    const standings = this.standings().map((r) => ({ ...r, delta: deltas.get(r.pid) || 0 }));
    const last = this.round >= this.rounds;
    this.ctx.host({ screen: 'scores', key: `s${this.round}`, round: this.round, rounds: this.rounds, standings, last });
    const byPid = new Map(standings.map((r) => [r.pid, r]));
    this.ctx.allPlayers((pid) => ({ screen: 'scores', key: `s${this.round}`, ...(byPid.get(pid) || { rank: null, score: 0, delta: 0 }), players: standings.length, last }));
    this.after(SCORES_MS, () => this.question());
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    const standings = this.standings();
    const winners = standings.filter((r) => r.rank === 1);
    if (standings.length >= 3 && winners.length === 1) ctx.unlock(winners[0].pid, 'quiz_master');
    if (this.rounds >= 5) {
      for (const [pid, wins] of this.roundWins) if (wins === this.rounds) ctx.unlock(pid, 'flawless');
    }
    const data = ctx.data();
    data.recent = [...(data.recent || []).filter((k) => !this.questions.some((q) => q.key === k)), ...this.questions.map((q) => q.key)].slice(-600);
    ctx.save();
    ctx.finish(standings.map((r) => ({ id: r.pid, score: r.score })));
  }

  dispose() {
    this.cancel?.();
  }
}

export default {
  id: 'quiz',
  icon: '🔢',
  minPlayers: 1,
  maxPlayers: 24,
  achievements: [
    { id: 'perfect_answer', icon: '🎯' },
    { id: 'close_call', icon: '🤏' },
    { id: 'quick_draw', icon: '⚡' },
    { id: 'streak', icon: '🔥' },
    { id: 'quiz_master', icon: '🧠' },
    { id: 'flawless', icon: '💎' },
    { id: 'way_off', icon: '🙈' },
  ],
  /** Keys in profile.stats.games.quiz shown in the profile (labels: quiz.stats.<key>) */
  stats: ['roundsWon', 'perfect', 'answers'],

  async settingsSchema({ config }) {
    const sets = loadSets(BUILTIN_DIR, config.questionsDir);
    return [
      { key: 'rounds', type: 'number', min: 1, max: 50, step: 1, default: 10 },
      { key: 'answerTime', type: 'number', min: 10, max: 180, step: 5, default: 30, unit: 's' },
      {
        key: 'sets',
        type: 'multi',
        options: sets.map((s) => ({
          value: s.id,
          label: s.title,
          icon: s.icon,
          desc: s.description,
          count: s.questions.length,
          custom: s.custom,
          errors: s.errors.length,
        })),
        default: sets.filter((s) => !s.custom).map((s) => s.id),
      },
    ];
  },

  create(ctx, settings) {
    return new Quiz(ctx, settings);
  },
};
