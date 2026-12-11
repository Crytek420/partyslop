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
  BluffAudienceView,
  BluffHostView,
  BluffPlayerView,
  BluffSettings,
  BluffTypes,
} from '../../../shared/games/bluff.ts';

export interface BluffQuestion {
  q: string;
  /** the truth */
  a: string;
  /** other accepted spellings of the truth */
  alt: string[];
  info: string;
  key: string;
}

/** An answer to vote for: the truth or a (merged) lie. */
export interface BluffOption {
  id: number;
  text: string;
  truth: boolean;
  authors: string[];
}

type BluffMsg = BluffTypes['playerMsg'];
import { playerText, sameAnswer, norm } from '../../text.ts';
import { shuffle } from '../../util.ts';

const BUILTIN_DIR = builtinDir('luegenbaron');
const INTRO_MS = 14_000;
const SCORES_MS = 7_000;
const MAX_LIE = 60;
export const POINTS = { truth: 3, fooled: 2 };

/**
 * File format: Frage | Wahrheit | weitere richtige Schreibweisen (mit Komma getrennt) | Info
 */
export function parseBluffFile(
  text: string,
  fallbackTitle = 'Fragen',
): LineFile<BluffQuestion> & { questions: BluffQuestion[] } {
  const r = parseLineFile(text, fallbackTitle, (parts): BluffQuestion | string => {
    const [q, a, alt = '', info = ''] = parts;
    if (!q || !a) return 'Frage oder Antwort fehlt';
    return {
      q,
      a,
      alt: alt
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      info,
      key: contentKey(q),
    };
  });
  return { ...r, questions: r.items };
}

export const loadBluffSets = (customDir: string | null) =>
  loadTextSets(BUILTIN_DIR, customDir, parseBluffFile, { field: 'questions', tag: 'bluff' });

export const isTruth = (text: string, q: Pick<BluffQuestion, 'a' | 'alt'>) =>
  [q.a, ...q.alt].some((a) => sameAnswer(text, a, 0.85));

/**
 * Scores a round. options: [{ id, truth, authors: [pid] }], votes: Map pid -> option id.
 * Returns Map pid -> { points, foundTruth, fooled: [pid] }. Exported for tests.
 */
export function scoreBluff(
  options: Omit<BluffOption, 'text'>[],
  votes: Map<string, number>,
  mult = 1,
) {
  const res = new Map<string, { points: number; foundTruth: boolean; fooled: string[] }>();
  const get = (pid: string) => {
    if (!res.has(pid)) res.set(pid, { points: 0, foundTruth: false, fooled: [] });
    return res.get(pid)!;
  };
  const byId = new Map(options.map((o) => [o.id, o]));
  for (const [pid, oid] of votes) {
    const o = byId.get(oid);
    if (!o) continue;
    if (o.truth) {
      const r = get(pid);
      r.foundTruth = true;
      r.points += POINTS.truth * mult;
    } else {
      for (const a of o.authors) {
        if (a === pid) continue;
        const r = get(a);
        r.fooled.push(pid);
        r.points += POINTS.fooled * mult;
      }
    }
  }
  return res;
}

/**
 * "Lügenbaron": an obscure question with a surprising true answer. Everyone invents a
 * believable lie, then everyone has to find the truth among all answers. Points for finding
 * the truth and for every player who falls for your lie. The audience votes along.
 */
class Bluff extends RoundGame<BluffTypes, BluffSettings> {
  questions: Picked<BluffQuestion>[];
  rounds: number;
  round = 0;
  truthCount = new Map<string, number>();
  gullible = new Map<string, number>();
  q!: Picked<BluffQuestion>;
  /** pid → lie */
  lies = new Map<string, string>();
  /** pid → option id */
  votes = new Map<string, number>();
  audVotes = new Map<string, number>();
  /** option ids the host censored */
  censored = new Set<number>();
  options: BluffOption[] = [];
  endsAt = 0;

  constructor(ctx: Bluff['ctx'], s: BluffSettings) {
    super(ctx, s);
    const sets = loadBluffSets(ctx.config.bluffDir).filter((x) => s.sets.includes(x.id));
    this.questions = pickFresh<BluffQuestion>(sets, s.rounds, ctx.content(), {
      field: 'questions',
    });
    if (!this.questions.length) throw gameError('bluff.errors.noQuestions');
    this.rounds = this.questions.length;
  }

  override start() {
    this.initScores();
    this.phase = 'intro';
    const info = { rounds: this.rounds, points: POINTS };
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt: Date.now() + INTRO_MS, ...info });
    this.ctx.allPlayers(() => ({ screen: 'intro', key: 'intro', ...info }));
    this.ctx.audience({ screen: 'intro', key: 'intro', ...info });
    this.after(INTRO_MS, () => this.write());
  }

  get mult() {
    return this.s.doubleLast && this.round === this.rounds && this.rounds > 2 ? 2 : 1;
  }

  // ------------------------------------------------------------------ write

  write(): void {
    if (this.round >= this.rounds) return this.finish();
    this.q = this.questions[this.round++];
    this.phase = 'write';
    this.lies = new Map();
    this.votes = new Map();
    this.audVotes = new Map();
    this.censored = new Set();
    this.endsAt = Date.now() + this.s.writeTime * 1000;
    this.broadcast();
    this.after(this.s.writeTime * 1000 + 300, () => this.vote());
    const round = this.round;
    this.ctx.moderate({
      kind: 'question',
      what: 'Neue Frage: Alle erfinden jetzt eine glaubwürdige falsche Antwort. Kommentiere kurz die Frage – ohne die echte Antwort zu raten oder anzudeuten.',
      facts: { frage: this.q.q },
      hidden: [this.q.a],
      weight: 0.3,
      stale: () => this.round !== round || this.phase !== 'write',
    });
  }

  base() {
    return {
      round: this.round,
      rounds: this.rounds,
      q: this.q.q,
      mult: this.mult,
      endsAt: this.endsAt,
    };
  }

  hostView(): BluffHostView {
    const b = {
      ...this.base(),
      key: `${this.phase}${this.round}`,
      players: this.ctx.participants(),
    };
    if (this.phase === 'write') return { ...b, screen: 'write', done: [...this.lies.keys()] };
    return {
      ...b,
      screen: 'vote',
      options: this.options.map((o) => ({
        id: o.id,
        text: o.text,
        censored: this.censored.has(o.id),
      })),
      done: [...this.votes.keys()],
      audience: this.audVotes.size,
    };
  }

  playerView(pid: string): BluffPlayerView {
    const b = { ...this.base(), key: `${this.phase}${this.round}` };
    if (this.phase === 'write')
      return { ...b, screen: 'write', lie: this.lies.get(pid) ?? null, max: MAX_LIE };
    const mine = this.options.find((o) => o.authors.includes(pid));
    return {
      ...b,
      screen: 'vote',
      options: this.visibleOptions().map((o) => ({ id: o.id, text: o.text, mine: o === mine })),
      vote: this.votes.get(pid) ?? null,
    };
  }

  audienceView(pid: string | null = null): BluffAudienceView {
    const b = { ...this.base(), key: `${this.phase}${this.round}` };
    if (this.phase === 'write') return { ...b, screen: 'write' };
    return {
      ...b,
      screen: 'vote',
      options: this.visibleOptions().map((o) => ({ id: o.id, text: o.text })),
      vote: pid ? (this.audVotes.get(pid) ?? null) : null,
    };
  }

  visibleOptions() {
    return this.options.filter((o) => !this.censored.has(o.id));
  }

  broadcast() {
    this.ctx.host(this.hostView());
    this.ctx.allPlayers((pid) => this.playerView(pid));
    this.ctx.audience(this.audienceView());
  }

  onPlayer(pid: string, msg: BluffMsg) {
    if (msg.a === 'lie' && this.phase === 'write') return this.onLie(pid, msg);
    if (msg.a === 'vote' && this.phase === 'vote') return this.onVote(pid, msg);
    return undefined;
  }

  onLie(pid: string, msg: Extract<BluffMsg, { a: 'lie' }>) {
    if (this.lies.has(pid)) return;
    const text = playerText(msg.text, MAX_LIE, this.ctx.sfw);
    if (!text) return;
    if (isTruth(text, this.q)) {
      // you can't lie with the truth – but you know it, which deserves a badge
      this.ctx.unlock(pid, 'honest');
      this.ctx.playerEvent(pid, { e: 'truth' });
      return;
    }
    this.lies.set(pid, text);
    this.ctx.stat(pid, 'lies');
    this.ctx.hostEvent({ e: 'done', pid });
    this.ctx.player(pid, this.playerView(pid));
    this.ctx.host(this.hostView());
    if (this.ctx.onlineParticipants().every((p) => this.lies.has(p)))
      this.after(800, () => this.vote());
  }

  // ------------------------------------------------------------------- vote

  vote() {
    if (this.phase !== 'write') return;
    this.phase = 'vote';
    // identical lies are merged (both authors share the fooled players)
    const groups = new Map<string, { text: string; truth: boolean; authors: string[] }>();
    for (const [pid, text] of this.lies) {
      const k = norm(text);
      if (groups.has(k)) groups.get(k)!.authors.push(pid);
      else groups.set(k, { text, truth: false, authors: [pid] });
    }
    const opts = [{ text: this.q.a, truth: true, authors: [] as string[] }, ...groups.values()];
    this.options = shuffle(opts).map((o, i) => ({ ...o, id: i }));
    this.endsAt = Date.now() + this.s.voteTime * 1000;
    this.broadcast();
    this.after(this.s.voteTime * 1000 + 300, () => this.reveal());
  }

  validVote(pid: string, id: number): boolean {
    const o = this.options.find((x) => x.id === id);
    return !!o && !this.censored.has(o.id) && !o.authors.includes(pid);
  }

  onVote(pid: string, msg: Extract<BluffMsg, { a: 'vote' }>) {
    const id = Number(msg.id);
    if (this.votes.has(pid) || !this.validVote(pid, id)) return;
    this.votes.set(pid, id);
    this.ctx.hostEvent({ e: 'done', pid });
    this.ctx.player(pid, this.playerView(pid));
    this.ctx.host(this.hostView());
    this.checkVotes();
  }

  checkVotes() {
    const online = this.ctx.onlineParticipants();
    // somebody whose own lie is the only other option cannot vote meaningfully – nobody is in that spot
    if (online.length && online.every((p) => this.votes.has(p)))
      this.after(900, () => this.reveal());
  }

  onAudience(pid: string, msg: BluffMsg) {
    if (msg.a !== 'vote' || this.phase !== 'vote' || this.audVotes.has(pid)) return;
    const id = Number(msg.id);
    if (!this.validVote(pid, id)) return;
    this.audVotes.set(pid, id);
    this.ctx.playerEvent(pid, { e: 'voted', id });
    this.ctx.host(this.hostView());
  }

  override onHost(msg: HostMsg<BluffTypes>) {
    if (msg.a === 'next') return this.skip();
    // the host can censor an answer during the vote: it disappears, its votes are void
    if (msg.a === 'censor' && this.phase === 'vote') {
      const o = this.options.find((x) => x.id === Number(msg.id));
      if (!o || o.truth || this.censored.has(o.id)) return;
      this.censored.add(o.id);
      for (const m of [this.votes, this.audVotes])
        for (const [pid, id] of m) if (id === o.id) m.delete(pid);
      this.broadcast();
    }
    return undefined;
  }

  // ----------------------------------------------------------------- reveal

  reveal() {
    if (this.phase !== 'vote') return;
    this.phase = 'reveal';
    const { ctx } = this;
    const opts = this.visibleOptions();
    const res = scoreBluff(opts, this.votes, this.mult);
    const players = ctx.participants();
    for (const [pid, r] of res) {
      this.addScore(pid, r.points);
      if (r.fooled.length) ctx.stat(pid, 'fooled', r.fooled.length);
      const others = players.filter((p) => p !== pid && this.votes.has(p));
      if (others.length >= 2 && r.fooled.length === others.length) ctx.unlock(pid, 'pinocchio');
    }
    for (const [pid, id] of this.votes) {
      const o = opts.find((x) => x.id === id);
      if (o?.truth) {
        ctx.stat(pid, 'truths');
        this.truthCount.set(pid, (this.truthCount.get(pid) || 0) + 1);
      } else {
        const g = (this.gullible.get(pid) || 0) + 1;
        this.gullible.set(pid, g);
        if (g === 3) ctx.unlock(pid, 'gullible');
      }
    }
    // lies first (least convincing first), the truth last
    const order = [...opts].sort(
      (a, b) =>
        Number(a.truth) - Number(b.truth) ||
        this.votersOf(a.id).length - this.votersOf(b.id).length,
    );
    const reveal = order.map((o) => ({
      id: o.id,
      text: o.text,
      truth: o.truth,
      authors: o.authors,
      voters: this.votersOf(o.id),
      audience: [...this.audVotes.values()].filter((x) => x === o.id).length,
      points: o.truth ? POINTS.truth * this.mult : POINTS.fooled * this.mult,
    }));
    const deltas = Object.fromEntries([...res].map(([pid, r]) => [pid, r.points]));
    const view: BluffHostView = {
      screen: 'reveal',
      key: `reveal${this.round}`,
      round: this.round,
      rounds: this.rounds,
      q: this.q.q,
      info: this.q.info,
      truth: this.q.a,
      reveal,
      deltas,
      startedAt: Date.now(),
    };
    ctx.host(view);
    ctx.allPlayers((pid) => {
      const r = res.get(pid);
      const voted = this.votes.get(pid);
      const o = opts.find((x) => x.id === voted);
      return {
        screen: 'reveal',
        key: `reveal${this.round}`,
        truth: this.q.a,
        info: this.q.info,
        points: r?.points || 0,
        foundTruth: !!r?.foundTruth,
        fooled: r?.fooled || [],
        votedFor: o ? { text: o.text, authors: o.authors } : null,
      };
    });
    ctx.audience({
      screen: 'reveal',
      key: `reveal${this.round}`,
      truth: this.q.a,
      info: this.q.info,
    });
    this.after(4_000 + reveal.length * 3_600, () => this.showScores(deltas));
    // commented on the scores screen – during the reveal it would give the truth away early
    this.modReveal = {
      frage: this.q.q,
      wahrheit: this.q.a,
      luegen: reveal
        .filter((o) => !o.truth)
        .map((o) => ({
          von: o.authors.map((p) => this.pname(p)),
          text: o.text,
          reingefallen: o.voters.map((p) => this.pname(p)),
        })),
      wahrheitErkannt: reveal.find((o) => o.truth)?.voters.map((p) => this.pname(p)) || [],
    };
  }

  modReveal: Record<string, unknown> | null = null;

  votersOf(id: number): string[] {
    return [...this.votes].filter(([, v]) => v === id).map(([pid]) => pid);
  }

  showScores(deltas: Record<string, number>) {
    this.phase = 'scores';
    const standings = this.standings().map((r) => ({ ...r, delta: deltas[r.pid] || 0 }));
    const last = this.round >= this.rounds;
    this.ctx.host({ screen: 'scores', key: `scores${this.round}`, standings, last });
    const by = new Map(standings.map((r) => [r.pid, r]));
    this.ctx.allPlayers((pid) => ({
      screen: 'scores',
      key: `scores${this.round}`,
      ...(by.get(pid) || {}),
      players: standings.length,
    }));
    this.ctx.audience({ screen: 'wait', key: `scores${this.round}` });
    this.after(SCORES_MS, () => this.write());
    if (this.modReveal) {
      const round = this.round;
      this.ctx.moderate({
        kind: 'reveal',
        what: 'Die Auflösung ist durch. Greif das Highlight heraus – die Lüge, auf die die meisten reingefallen sind, wer die Wahrheit erkannt hat oder wer auf alles hereinfällt.',
        facts: this.modReveal,
        weight: 0.85,
        stale: () => this.round !== round || this.phase !== 'scores',
      });
      this.modReveal = null;
    }
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    const standings = this.standings();
    const winners = standings.filter((r) => r.rank === 1 && r.score > 0);
    if (standings.length >= 3 && winners.length === 1) ctx.unlock(winners[0].pid, 'baron');
    if (this.rounds >= 3)
      for (const [pid, n] of this.truthCount) if (n === this.rounds) ctx.unlock(pid, 'detector');
    ctx.content().markUsed(this.questions.map((q) => q.key));
    ctx.save();
    ctx.finish(standings.map((r) => ({ id: r.pid, score: r.score })));
  }

  // ---------------------------------------------------------------- plumbing

  report() {
    if (!this.q) return null;
    return {
      set: this.q.setTitle,
      custom: this.q.setCustom,
      lines: [
        ['Frage', this.q.q],
        ['Wahrheit', this.q.a],
        ['Info', this.q.info],
      ] as ContentReport['lines'],
    };
  }

  onJoin(pid: string) {
    if (!this.scores.has(pid)) this.scores.set(pid, 0);
    if (this.phase === 'write' || this.phase === 'vote') {
      this.ctx.player(pid, this.playerView(pid));
      this.ctx.host(this.hostView());
    } else this.ctx.player(pid, { screen: 'wait', key: `w${this.round}` });
    return true;
  }

  onLeave() {
    if (this.phase === 'write' && this.ctx.onlineParticipants().every((p) => this.lies.has(p)))
      this.after(800, () => this.vote());
    if (this.phase === 'vote') this.checkVotes();
  }
}

const bluff: GameDef<BluffSettings, BluffTypes> = {
  id: 'bluff',
  order: 50,
  demo: { rounds: 1, writeTime: 20, voteTime: 10, doubleLast: false },
  moderator: {
    talk: 0.5,
    about:
      'Lügenbaron: Zu einer kuriosen Frage erfinden alle eine falsche Antwort, dann muss man die echte unter den Lügen finden.',
  },
  contentDirs: (config) => [BUILTIN_DIR, config.bluffDir],
  icon: '🤥',
  minPlayers: 2,
  maxPlayers: 12,
  audience: true,
  achievements: [
    { id: 'pinocchio', icon: '🤥' },
    { id: 'detector', icon: '🔎' },
    { id: 'honest', icon: '😇' },
    { id: 'gullible', icon: '🐑' },
    { id: 'baron', icon: '🎩' },
  ],
  stats: ['fooled', 'truths', 'lies'],

  async settingsSchema({ config }) {
    const sets = loadBluffSets(config.bluffDir);
    return [
      { key: 'rounds', type: 'number', min: 1, max: 20, step: 1, default: 6 },
      { key: 'writeTime', type: 'number', min: 20, max: 180, step: 10, default: 60, unit: 's' },
      { key: 'voteTime', type: 'number', min: 10, max: 90, step: 5, default: 30, unit: 's' },
      { key: 'doubleLast', type: 'bool', default: true },
      setsField(sets, { field: 'questions' }),
    ];
  },

  create(ctx, settings) {
    return new Bluff(ctx, settings);
  },
};
export default bluff;
