import { loadSets, pickQuestions, type Question, type QuestionFile } from './questions.ts';
import { RoundGame } from '../base.ts';
import { builtinDir, gameError, setOption, type Picked, type SetSource } from '../../content.ts';
import type { Config } from '../../config.ts';
import type { GameDef } from '../../types.ts';
import type { ContentReport } from '../../report.ts';
import type { QuizHostView, QuizPlayerView, QuizTypes } from '../../../shared/games/quiz.ts';

export interface QuizSettings {
  rounds: number;
  answerTime: number;
  sets: string[];
}

export interface Answer {
  pid: string;
  value: number;
  /** ms after the question started */
  at: number;
}

export interface ScoredGuess extends Answer {
  diff: number;
  place: number | null;
  exact: boolean;
  points: number;
  wayOff: boolean;
  closeCall: boolean;
  over?: boolean;
}

/** What makes a quiz game: its texts (i18n namespace), content and scoring. */
export interface QuizVariant {
  ns: string;
  icon: string;
  loadSets(config: Config): (QuestionFile & SetSource)[];
  score(correct: number, answers: Answer[]): ScoredGuess[];
}

const BUILTIN_DIR = builtinDir('questions');

export const POINTS = { closest: 3, second: 1, exactBonus: 2 };
const INTRO_MS = 14_000;
const SCORES_MS = 6_500;

/**
 * Scores one round. Exported for tests.
 */
export function scoreRound(correct: number, answers: Answer[]): ScoredGuess[] {
  const guesses = answers.map(
    (a): ScoredGuess => ({
      ...a,
      diff: Math.abs(a.value - correct),
      place: null,
      exact: false,
      points: 0,
      wayOff: false,
      closeCall: false,
    }),
  );
  guesses.sort((x, y) => x.diff - y.diff || x.at - y.at);
  const distinct = [...new Set(guesses.map((g) => g.diff))];
  const eps = Math.max(1e-9, Math.abs(correct) * 1e-9);
  for (const g of guesses) {
    const place = distinct.indexOf(g.diff) + 1;
    g.place = place;
    g.exact = g.diff <= eps;
    g.points = 0;
    if (place === 1) g.points += POINTS.closest;
    else if (place === 2 && guesses.length > 2) g.points += POINTS.second;
    if (g.exact) g.points += POINTS.exactBonus;
    const ratio = correct !== 0 && g.value !== 0 ? g.value / correct : null;
    g.wayOff =
      ratio !== null
        ? ratio >= 10 || ratio <= 0.1
        : correct !== 0 && g.value === 0
          ? false
          : g.diff >= 1000;
    g.closeCall = !g.exact && correct !== 0 && g.diff / Math.abs(correct) <= 0.01;
  }
  return guesses;
}

/**
 * "Preisfieber" style scoring: the closest guess that is NOT higher than the real price wins.
 * Over-bidders get nothing. Exported for tests.
 */
export function scorePrice(correct: number, answers: Answer[]): ScoredGuess[] {
  const eps = Math.max(1e-9, Math.abs(correct) * 1e-9);
  const valid = answers.filter((a) => a.value <= correct + eps);
  const scored = scoreRound(correct, valid).map((g) => ({
    ...g,
    over: false,
    wayOff: g.value <= correct * 0.1,
  }));
  const over = answers
    .filter((a) => a.value > correct + eps)
    .map(
      (a): ScoredGuess => ({
        ...a,
        diff: a.value - correct,
        over: true,
        place: null,
        points: 0,
        exact: false,
        closeCall: false,
        wayOff: a.value >= correct * 10,
      }),
    )
    .sort((x, y) => x.diff - y.diff);
  return [...scored, ...over];
}

/** The default variant: the Schätzomat. Other games reuse the engine with their own content and scoring. */
export const QUIZ_VARIANT: QuizVariant = {
  ns: 'quiz',
  icon: '🔢',
  loadSets: (config) => loadSets(BUILTIN_DIR, config.questionsDir),
  score: scoreRound,
};

export class Quiz extends RoundGame<QuizTypes, QuizSettings> {
  v: QuizVariant;
  questions: Picked<Question>[];
  rounds: number;
  round = 0;
  /** pid → rounds won in a row */
  streak = new Map<string, number>();
  roundWins = new Map<string, number>();
  q!: Picked<Question>;
  answers = new Map<string, { value: number; at: number }>();
  startedAt = 0;
  endsAt = 0;

  constructor(ctx: Quiz['ctx'], s: QuizSettings, variant = QUIZ_VARIANT) {
    super(ctx, s);
    this.v = variant;
    const sets = variant.loadSets(ctx.config).filter((x) => s.sets.includes(x.id));
    this.questions = pickQuestions(sets, s.rounds, ctx.content());
    if (!this.questions.length) throw gameError(`${variant.ns}.errors.noQuestions`, 'no questions');
    this.rounds = this.questions.length;
  }

  override start() {
    for (const pid of this.ctx.participants()) this.scores.set(pid, 0);
    this.phase = 'intro';
    const endsAt = Date.now() + INTRO_MS;
    this.ctx.host({
      screen: 'intro',
      key: 'intro',
      ns: this.v.ns,
      icon: this.v.icon,
      rounds: this.rounds,
      answerTime: this.s.answerTime,
      endsAt,
      points: POINTS,
    });
    this.ctx.allPlayers(() => this.playerIntro());
    this.after(INTRO_MS, () => this.question());
  }

  playerIntro(): QuizPlayerView {
    return {
      screen: 'intro',
      key: 'intro',
      ns: this.v.ns,
      icon: this.v.icon,
      rounds: this.rounds,
      points: POINTS,
    };
  }

  // ------------------------------------------------------------------ question

  question(): void {
    if (this.round >= this.rounds) return this.finish();
    this.q = this.questions[this.round++];
    this.phase = 'question';
    this.answers = new Map();
    this.startedAt = Date.now();
    this.endsAt = this.startedAt + this.s.answerTime * 1000;
    this.ctx.host(this.hostQuestion());
    this.ctx.allPlayers((pid) => this.playerQuestion(pid));
    this.after(this.s.answerTime * 1000 + 250, () => this.reveal());
    const round = this.round;
    // the model never gets the answer here – it can only comment on the question
    this.ctx.moderate({
      kind: 'question',
      what:
        this.v.ns === 'price'
          ? `Produkt ${round} von ${this.rounds}: Alle schätzen jetzt den Preis. Kommentiere das Produkt kurz (ohne einen Preis zu schätzen oder zu verraten).`
          : `Frage ${round} von ${this.rounds}: Alle schätzen jetzt. Kommentiere die Frage kurz (ohne eine Zahl zu schätzen oder zu verraten).`,
      facts: { frage: this.q.q, einheit: this.q.unit || (this.q.year ? 'Jahr' : '') },
      hidden: [String(this.q.a)],
      weight: 0.25,
      stale: () => this.round !== round || this.phase !== 'question',
    });
  }

  hostQuestion(): QuizHostView {
    return {
      screen: 'question',
      key: `q${this.round}`,
      round: this.round,
      rounds: this.rounds,
      text: this.q.q,
      unit: this.q.unit,
      year: this.q.year,
      set: { title: this.q.setTitle, icon: this.q.setIcon },
      startedAt: this.startedAt,
      endsAt: this.endsAt,
      answered: [...this.answers.keys()],
      waiting: this.ctx.participants(),
    };
  }

  playerQuestion(pid: string): QuizPlayerView {
    const a = this.answers.get(pid);
    return {
      screen: 'question',
      key: `q${this.round}`,
      round: this.round,
      rounds: this.rounds,
      text: this.q.q,
      unit: this.q.unit,
      year: this.q.year,
      endsAt: this.endsAt,
      submitted: !!a,
      value: a ? a.value : null,
    };
  }

  onPlayer(pid: string, msg: QuizTypes['playerMsg']) {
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

  report() {
    if (!this.q) return null;
    return {
      set: this.q.setTitle,
      custom: this.q.setCustom,
      lines: [
        ['Frage', this.q.q],
        ['Antwort', `${this.q.a} ${this.q.unit}`.trim()],
        ['Info', this.q.info],
      ] as ContentReport['lines'],
    };
  }

  onJoin(pid: string) {
    if (!this.scores.has(pid)) this.scores.set(pid, 0);
    this.ctx.player(pid, this.currentPlayerView(pid));
    if (this.phase === 'question') this.ctx.host(this.hostQuestion());
    return true;
  }

  onLeave() {
    if (this.phase !== 'question') return;
    const online = this.ctx.onlineParticipants();
    if (online.length && online.every((p) => this.answers.has(p)))
      this.after(900, () => this.reveal());
  }

  currentPlayerView(pid: string): QuizPlayerView {
    switch (this.phase) {
      case 'question':
        return this.playerQuestion(pid);
      case 'intro':
        return this.playerIntro();
      default:
        return { screen: 'wait', key: `w${this.round}` };
    }
  }

  // -------------------------------------------------------------------- reveal

  reveal() {
    if (this.phase !== 'question') return;
    this.phase = 'reveal';
    const { ctx, q } = this;
    const guesses = this.v.score(
      q.a,
      [...this.answers].map(([pid, a]) => ({ pid, ...a })),
    );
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
      year: q.year,
      info: q.info,
      correct: q.a,
      guesses: guesses.map(({ pid, value, diff, points, place, exact, over }) => ({
        pid,
        value,
        diff,
        points,
        place,
        exact,
        over: !!over,
      })),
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
        year: q.year,
        mine: g
          ? {
              value: g.value,
              diff: g.diff,
              points: g.points,
              place: g.place,
              exact: g.exact,
              over: !!g.over,
            }
          : null,
        total: guesses.length,
      };
    });
    const round = this.round;
    const name = (pid: string) => ctx.profile(pid)?.name || '?';
    ctx.moderate({
      kind: 'reveal',
      what: !anyAnswer
        ? 'Die richtige Antwort wird aufgedeckt – aber niemand hat geantwortet.'
        : this.v.ns === 'price'
          ? 'Der echte Preis wird aufgedeckt. Wer drüber lag, geht leer aus. Greif das Auffälligste heraus – den besten Tipp, wer sich knapp überboten hat oder den wildesten Ausreißer.'
          : 'Die richtige Antwort wird aufgedeckt. Greif das Auffälligste heraus – den besten Tipp oder den peinlichsten Ausreißer.',
      facts: {
        frage: q.q,
        richtig: `${q.a}${q.unit ? ` ${q.unit}` : ''}`,
        info: q.info || undefined,
        tipps: guesses.map((g) => ({
          name: name(g.pid),
          tipp: g.value,
          abweichung: g.diff,
          platz: g.place,
          punkte: g.points,
          exakt: g.exact || undefined,
          zuHoch: g.over || undefined,
        })),
        keineAntwort: missing.map(name),
      },
      weight: 0.9,
      stale: () => this.round !== round,
    });
    const duration = anyAnswer ? Math.min(22_000, 8_500 + 650 * guesses.length) : 5_000;
    this.after(duration, () => this.showScores());
  }

  showScores() {
    this.phase = 'scores';
    const deltas = new Map<string, number>();
    // points of the round just played
    const guesses = this.v.score(
      this.q.a,
      [...this.answers].map(([pid, a]) => ({ pid, ...a })),
    );
    for (const g of guesses) deltas.set(g.pid, g.points);
    const standings = this.standings().map((r) => ({ ...r, delta: deltas.get(r.pid) || 0 }));
    const last = this.round >= this.rounds;
    this.ctx.host({
      screen: 'scores',
      key: `s${this.round}`,
      round: this.round,
      rounds: this.rounds,
      standings,
      last,
    });
    const byPid = new Map(standings.map((r) => [r.pid, r]));
    this.ctx.allPlayers((pid) => {
      const r = byPid.get(pid);
      return {
        screen: 'scores',
        key: `s${this.round}`,
        rank: r?.rank ?? null,
        score: r?.score ?? 0,
        delta: r?.delta ?? 0,
        players: standings.length,
        last,
      };
    });
    this.after(SCORES_MS, () => this.question());
    if (!last && standings.length > 1) {
      const round = this.round;
      const name = (pid: string) => this.ctx.profile(pid)?.name || '?';
      this.ctx.moderate({
        kind: 'standings',
        what: `Zwischenstand nach Runde ${round} von ${this.rounds}. Nur kurz: eine Auffälligkeit (Führung, Aufholjagd, Schlusslicht).`,
        facts: {
          stand: standings.map((r) => ({
            platz: r.rank,
            name: name(r.pid),
            punkte: r.score,
            dieseRunde: r.delta,
          })),
        },
        weight: 0.35,
        stale: () => this.round !== round || this.phase !== 'scores',
      });
    }
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    const standings = this.standings();
    const winners = standings.filter((r) => r.rank === 1);
    if (standings.length >= 3 && winners.length === 1) ctx.unlock(winners[0].pid, 'quiz_master');
    if (this.rounds >= 5) {
      for (const [pid, wins] of this.roundWins)
        if (wins === this.rounds) ctx.unlock(pid, 'flawless');
    }
    ctx.content().markUsed(this.questions.map((q) => q.key));
    ctx.save();
    ctx.finish(standings.map((r) => ({ id: r.pid, score: r.score })));
  }
}

const quiz: GameDef<QuizSettings, QuizTypes> = {
  id: 'quiz',
  order: 10,
  demo: { rounds: 3, answerTime: 10 },
  moderator: {
    talk: 0.85,
    about:
      'Schätzomat: Alle schätzen eine Zahl (Jahr, Höhe, Anzahl …), wer am nächsten dran ist, bekommt die meisten Punkte.',
  },
  contentDirs: (config) => [BUILTIN_DIR, config.questionsDir],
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
        options: sets.map((s) => setOption(s, s.questions.length)),
        default: sets.filter((s) => !s.custom).map((s) => s.id),
      },
    ];
  },

  create(ctx, settings) {
    return new Quiz(ctx, settings);
  },
};
export default quiz;
