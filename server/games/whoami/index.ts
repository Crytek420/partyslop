import path from 'node:path';
import { loadFigureSets, pickFigures, matchesFigure, nameMask, maskView } from './figures.ts';
import { FaceCache } from './faces.ts';
import { shuffle } from '../../util.ts';
import { RoundGame } from '../base.ts';
import { builtinDir, gameError, setOption, type Picked } from '../../content.ts';
import type { Figure } from './figures.ts';
import type { Config } from '../../config.ts';
import type { GameDef } from '../../types.ts';
import type { ContentReport } from '../../report.ts';
import type {
  Guess,
  Solved,
  WhoAmIHostView,
  WhoAmIPhase,
  WhoAmIPlayerView,
  WhoAmISettings,
  WhoAmITypes,
} from '../../../shared/games/whoami.ts';

const BUILTIN_DIR = builtinDir('figures');
const INTRO_MS = 14_000;
const REVEAL_MS = 9_000;
const ALL_TRIED_MS = 1_200;
const FAST_LETTER_MS = 700;
const MAX_GUESS_LEN = 60;
const FIGURE_COLORS = ['#ff9a3c', '#4a8cff', '#6fdc4a', '#ff4f9a', '#3ee0d0', '#b36bff', '#ffd23f'];

let faceCache: FaceCache | null = null;
function faces(config: Config): FaceCache {
  if (!faceCache || faceCache.dir !== path.join(config.dataDir, 'cache', 'faces'))
    faceCache = new FaceCache(config);
  return faceCache;
}

/** Points for a correct answer in step `step` (1-based) of a figure with `hints` hints. */
export function pointsFor(step: number, hints: number): number {
  return step <= hints ? hints - step + 2 : 1;
}

/** Bonus for the order of correct answers: the quickest player gets the most. */
export const SPEED_BONUS = [3, 2, 1];
export const speedBonus = (order: number) => SPEED_BONUS[order] || 0;

/**
 * "Wer bin ich?" – a mystery figure is described hint by hint. Every player has one guess per
 * hint ("round"). The figure always runs to the end: after the last hint the name appears as
 * initials and the remaining letters pop in one by one. Everyone who gets it right scores –
 * the earlier the hint, the more points, plus a bonus for the quickest players. If the name
 * is complete and nobody got it, nobody scores.
 */
class WhoAmI extends RoundGame<WhoAmITypes, WhoAmISettings> {
  declare phase: WhoAmIPhase;
  figures: Picked<Figure>[];
  faces: FaceCache;
  /** figures shown so far */
  n = 0;
  /** pid → figures guessed in this game */
  solvedTotal = new Map<string, number>();
  fig!: Picked<Figure>;
  color = '';
  step = 0;
  /** pid → step of the last guess */
  tries = new Map<string, number>();
  feed: Guess[] = [];
  wrongCount = new Map<string, number>();
  chars: string[] = [];
  hidden = new Set<number>();
  letterOrder: number[] = [];
  /** pid → result for the current figure */
  solved = new Map<string, Solved>();
  stepAt = 0;
  endsAt: number | null = null;
  letterMs = 0;

  constructor(ctx: WhoAmI['ctx'], s: WhoAmISettings) {
    super(ctx, s);
    const sets = loadFigureSets(BUILTIN_DIR, ctx.config.figuresDir).filter((x) =>
      s.sets.includes(x.id),
    );
    this.figures = pickFigures(sets, s.figures, ctx.content());
    if (!this.figures.length) throw gameError('whoami.errors.noFigures', 'no figures');
    this.faces = faces(ctx.config);
    // look the faces up while the intro and the hints run
    for (const f of this.figures) this.faces.ensure(f);
  }

  override start() {
    for (const pid of this.ctx.participants()) this.scores.set(pid, 0);
    this.phase = 'intro';
    const endsAt = Date.now() + INTRO_MS;
    const info = { figures: this.figures.length, hintTime: this.s.hintTime };
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt, ...info });
    this.ctx.allPlayers(() => ({ screen: 'intro', key: 'intro', ...info }));
    this.after(INTRO_MS, () => this.nextFigure());
  }

  // ------------------------------------------------------------------ figure

  nextFigure(): void {
    if (this.n >= this.figures.length) return this.finish();
    this.fig = this.figures[this.n++];
    this.color = FIGURE_COLORS[(this.n - 1) % FIGURE_COLORS.length];
    this.step = 0;
    this.tries = new Map();
    this.feed = [];
    this.wrongCount = new Map();
    const { chars, hidden } = nameMask(this.fig.name);
    this.chars = chars;
    this.hidden = new Set(hidden);
    this.letterOrder = shuffle([...hidden]);
    this.solved = new Map();
    this.nextStep();
  }

  get hintCount() {
    return this.fig.hints.length;
  }

  /** Reveals the next hint, or starts the letter round after the last one. */
  nextStep() {
    this.step++;
    this.stepAt = Date.now();
    if (this.step <= this.hintCount) {
      this.phase = 'hint';
      this.endsAt = this.stepAt + this.s.hintTime * 1000;
      this.after(this.s.hintTime * 1000, () => this.nextStep());
      this.ctx.hostEvent({ e: 'hint', step: this.step });
    } else {
      this.phase = 'letters';
      this.letterMs = this.s.letterTime * 1000;
      this.scheduleLetter();
      this.ctx.hostEvent({ e: 'letters' });
    }
    this.broadcast();
  }

  scheduleLetter() {
    this.endsAt = Date.now() + this.letterMs;
    this.after(this.letterMs, () => this.popLetter());
  }

  popLetter() {
    const i = this.letterOrder.shift();
    if (i !== undefined) this.hidden.delete(i);
    this.ctx.hostEvent({ e: 'letter', i });
    if (!this.hidden.size) {
      // the full name is on screen and nobody got it
      this.endsAt = null;
      this.broadcast();
      this.after(1_500, () => this.reveal());
      return;
    }
    this.scheduleLetter();
    this.broadcast();
  }

  revealedHints() {
    return this.fig.hints.slice(0, Math.min(this.step, this.hintCount));
  }

  hostView(): WhoAmIHostView {
    return {
      screen: 'play',
      key: `f${this.n}`,
      figure: this.n,
      figures: this.figures.length,
      set: { title: this.fig.setTitle, icon: this.fig.setIcon },
      phase: this.phase,
      step: this.step,
      hintCount: this.hintCount,
      hints: this.revealedHints(),
      mask: this.phase === 'letters' ? maskView(this.chars, this.hidden) : null,
      lettersLeft: this.hidden.size,
      points: pointsFor(this.step, this.hintCount),
      stepAt: this.stepAt,
      endsAt: this.endsAt,
      // correct answers are shown without their text – the others are still guessing
      feed: this.feed.slice(-8).map((g) => (g.ok ? { ...g, text: null } : g)),
      tried: [...this.tries]
        .filter(([pid, st]) => st === this.step && !this.solved.has(pid))
        .map(([pid]) => pid),
      solved: [...this.solved].map(([pid, r]) => ({ pid, ...r })),
      players: this.ctx.participants(),
    };
  }

  playerView(pid: string): WhoAmIPlayerView {
    return {
      screen: 'play',
      key: `f${this.n}`,
      figure: this.n,
      figures: this.figures.length,
      phase: this.phase,
      step: this.step,
      hintCount: this.hintCount,
      hints: this.revealedHints(),
      mask: this.phase === 'letters' ? maskView(this.chars, this.hidden) : null,
      points: pointsFor(this.step, this.hintCount),
      endsAt: this.endsAt,
      tried: this.tries.get(pid) === this.step,
      solved: this.solved.get(pid) || null,
      solvedCount: this.solved.size,
      mine: this.feed
        .filter((g) => g.pid === pid)
        .map(({ text, ok, step }) => ({ text, ok, step })),
    };
  }

  broadcast() {
    this.ctx.host(this.hostView());
    this.ctx.allPlayers((pid) => this.playerView(pid));
  }

  // ------------------------------------------------------------------ guesses

  onPlayer(pid: string, msg: WhoAmITypes['playerMsg']) {
    if (msg.a !== 'guess' || (this.phase !== 'hint' && this.phase !== 'letters')) return;
    if (!this.scores.has(pid) || this.solved.has(pid) || this.tries.get(pid) === this.step) return;
    const text = String(msg.text ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_GUESS_LEN);
    if (!text) return;
    this.tries.set(pid, this.step);
    const ok = matchesFigure(text, this.fig);
    this.feed.push({ pid, text, ok, step: this.step });
    this.ctx.stat(pid, ok ? 'guessed' : 'wrong');
    if (ok) {
      this.solve(pid);
      this.broadcast();
      this.checkAllTried();
      return;
    }
    const wrong = (this.wrongCount.get(pid) || 0) + 1;
    this.wrongCount.set(pid, wrong);
    if (wrong === 4) this.ctx.unlock(pid, 'wild_guess');
    this.ctx.hostEvent({ e: 'wrong', pid, text });
    this.broadcast();
    this.checkAllTried();
  }

  solve(pid: string) {
    const { ctx } = this;
    const order = this.solved.size;
    const points = pointsFor(this.step, this.hintCount) + speedBonus(order);
    this.solved.set(pid, { step: this.step, points, order });
    this.scores.set(pid, (this.scores.get(pid) || 0) + points);
    const total = (this.solvedTotal.get(pid) || 0) + 1;
    this.solvedTotal.set(pid, total);
    if (this.step === 1) ctx.unlock(pid, 'mind_reader');
    if (Date.now() - this.stepAt <= 3_000) ctx.unlock(pid, 'quick');
    if (this.step > this.hintCount && this.hidden.size <= 2) ctx.unlock(pid, 'last_second');
    if (total === 3) ctx.unlock(pid, 'detective');
    ctx.hostEvent({ e: 'solved', pid, order });
    if (order === 0) {
      const n = this.n;
      ctx.moderate({
        kind: 'solved',
        what:
          this.step <= this.hintCount
            ? `${this.pname(pid)} hat die gesuchte Person als Erste(r) erkannt – schon bei Hinweis ${this.step} von ${this.hintCount}. Die anderen raten noch.`
            : `${this.pname(pid)} hat die gesuchte Person als Erste(r) erkannt – erst in der Buchstabenrunde. Die anderen raten noch.`,
        secrets: [this.fig.name],
        weight: 0.6,
        stale: () => this.n !== n || this.phase === 'reveal',
      });
    }
  }

  /**
   * Players who already know the answer are done. When everybody else has used the guess of
   * this round, move on quickly; when everybody has solved it, there is nothing left to wait for.
   */
  checkAllTried() {
    const online = this.ctx.onlineParticipants();
    if (!online.length) return;
    const open = online.filter((p) => !this.solved.has(p));
    if (!open.length) {
      this.after(1_500, () => this.reveal());
      return;
    }
    if (!open.every((p) => this.tries.get(p) === this.step)) return;
    if (this.phase === 'hint') this.after(ALL_TRIED_MS, () => this.nextStep());
    else if (this.letterMs > FAST_LETTER_MS) {
      this.letterMs = FAST_LETTER_MS;
      this.scheduleLetter();
      this.broadcast();
    }
  }

  // ------------------------------------------------------------------ reveal

  async reveal() {
    if (this.phase === 'reveal') return;
    const { ctx, fig } = this;
    this.phase = 'reveal';
    this.cancel?.();
    this.pending = null;
    const solvers = [...this.solved]
      .map(([pid, r]) => ({ pid, ...r }))
      .sort((a, b) => a.order - b.order);
    const standings = this.standings();
    // the face is normally ready long before; wait a moment if the game was very quick
    let face = this.faces.url(fig);
    if (!face && !fig.noImage) {
      face = await Promise.race([
        this.faces.ensure(fig),
        new Promise<null>((r) => setTimeout(() => r(null), 2_500)),
      ]);
      if (ctx.disposed) return;
    }
    const view: Extract<WhoAmIHostView, { screen: 'reveal' }> = {
      screen: 'reveal',
      key: `r${this.n}`,
      figure: this.n,
      figures: this.figures.length,
      name: fig.name,
      face,
      color: this.color,
      hints: fig.hints,
      hintCount: this.hintCount,
      solvers,
      winner: solvers[0]?.pid || null,
      standings: this.figures.length > 1 ? standings : null,
      last: this.n >= this.figures.length,
    };
    ctx.host(view);
    ctx.allPlayers((pid) => {
      const mine = this.solved.get(pid);
      return {
        screen: 'reveal',
        key: `r${this.n}`,
        name: fig.name,
        face,
        color: this.color,
        winner: view.winner,
        won: !!mine,
        first: mine?.order === 0,
        points: mine?.points || 0,
        solvers: solvers.length,
        score: this.scores.get(pid) || 0,
        figures: this.figures.length,
      };
    });
    this.after(REVEAL_MS + Math.min(4, solvers.length) * 600 + (view.standings ? 2_000 : 0), () =>
      this.nextFigure(),
    );
    const n = this.n;
    ctx.moderate({
      kind: 'reveal',
      what: solvers.length
        ? 'Die gesuchte Person wird aufgedeckt. Kommentiere kurz die Person oder wer sie (früh oder spät) erkannt hat.'
        : 'Die gesuchte Person wird aufgedeckt – niemand hat sie erkannt.',
      facts: {
        person: fig.name,
        hinweise: this.hintCount,
        erkannt: solvers.map((x) => ({
          name: this.pname(x.pid),
          beiHinweis: x.step <= this.hintCount ? x.step : 'Buchstabenrunde',
        })),
      },
      weight: 0.85,
      stale: () => this.n !== n,
    });
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    const standings = this.standings();
    const winners = standings.filter((r) => r.rank === 1 && r.score > 0);
    if (standings.length >= 3 && winners.length === 1) ctx.unlock(winners[0].pid, 'whoami_champ');
    ctx.content().markUsed(this.figures.map((f) => f.key));
    ctx.save();
    ctx.finish(standings.map((r) => ({ id: r.pid, score: r.score })));
  }

  // ------------------------------------------------------------------ plumbing

  report() {
    if (!this.fig) return null;
    return {
      set: this.fig.setTitle,
      custom: this.fig.setCustom,
      lines: [
        ['Figur', this.fig.name],
        ...this.fig.hints.map((h, i): [string, string] => [`Hinweis ${i + 1}`, h]),
      ] as ContentReport['lines'],
    };
  }

  onJoin(pid: string) {
    if (!this.scores.has(pid)) this.scores.set(pid, 0);
    if (this.phase === 'hint' || this.phase === 'letters') {
      this.ctx.player(pid, this.playerView(pid));
      this.ctx.host(this.hostView());
    } else this.ctx.player(pid, { screen: 'wait', key: `w${this.n}` });
    return true;
  }

  onLeave() {
    if (this.phase === 'hint' || this.phase === 'letters') this.checkAllTried();
  }
}

const whoami: GameDef<WhoAmISettings, WhoAmITypes> = {
  id: 'whoami',
  order: 40,
  demo: { figures: 1, hintTime: 5, letterTime: 1 },
  moderator: {
    talk: 0.4,
    about:
      'Wer bin ich?: Gesucht ist eine berühmte Figur, alle paar Sekunden gibt es einen neuen Hinweis. Wer sie früher errät, bekommt mehr Punkte.',
  },
  contentDirs: (config) => [BUILTIN_DIR, config.figuresDir],
  icon: '🕵️',
  minPlayers: 1,
  maxPlayers: 24,
  achievements: [
    { id: 'mind_reader', icon: '🔮' },
    { id: 'quick', icon: '⚡' },
    { id: 'last_second', icon: '⏱️' },
    { id: 'detective', icon: '🔍' },
    { id: 'whoami_champ', icon: '🌟' },
    { id: 'wild_guess', icon: '🎲' },
  ],
  stats: ['guessed', 'wrong'],

  async settingsSchema({ config }) {
    const sets = loadFigureSets(BUILTIN_DIR, config.figuresDir);
    return [
      { key: 'figures', type: 'number', min: 1, max: 20, step: 1, default: 1 },
      { key: 'hintTime', type: 'number', min: 5, max: 60, step: 5, default: 15, unit: 's' },
      { key: 'letterTime', type: 'number', min: 1, max: 10, step: 1, default: 3, unit: 's' },
      {
        key: 'sets',
        type: 'multi',
        options: sets.map((s) => setOption(s, s.figures.length)),
        default: sets.filter((s) => !s.custom).map((s) => s.id),
      },
    ];
  },

  create(ctx, settings) {
    return new WhoAmI(ctx, settings);
  },
};
export default whoami;
