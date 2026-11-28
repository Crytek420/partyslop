import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RoundGame } from '../base.js';
import { loadTextSets, parseLineFile, pickFresh, rememberUsed, setsField, gameError, contentKey } from '../../content.js';
import { playerText, sameAnswer, norm } from '../../text.js';
import { shuffle } from '../../util.js';

const BUILTIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../content/luegenbaron');
const INTRO_MS = 14_000;
const SCORES_MS = 7_000;
const MAX_LIE = 60;
export const POINTS = { truth: 3, fooled: 2 };

/**
 * File format: Frage | Wahrheit | weitere richtige Schreibweisen (mit Komma getrennt) | Info
 */
export function parseBluffFile(text, fallbackTitle = 'Fragen') {
  const r = parseLineFile(text, fallbackTitle, (parts) => {
    const [q, a, alt = '', info = ''] = parts;
    if (!q || !a) return 'Frage oder Antwort fehlt';
    return { q, a, alt: alt.split(',').map((s) => s.trim()).filter(Boolean), info, key: contentKey(q) };
  });
  return { ...r, questions: r.items };
}

export const loadBluffSets = (customDir) => loadTextSets(BUILTIN_DIR, customDir, parseBluffFile, { field: 'questions', tag: 'bluff' });

export const isTruth = (text, q) => [q.a, ...q.alt].some((a) => sameAnswer(text, a, 0.85));

/**
 * Scores a round. options: [{ id, truth, authors: [pid] }], votes: Map pid -> option id.
 * Returns Map pid -> { points, foundTruth, fooled: [pid] }. Exported for tests.
 */
export function scoreBluff(options, votes, mult = 1) {
  const res = new Map();
  const get = (pid) => {
    if (!res.has(pid)) res.set(pid, { points: 0, foundTruth: false, fooled: [] });
    return res.get(pid);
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
class Bluff extends RoundGame {
  constructor(ctx, s) {
    super(ctx, s);
    const sets = loadBluffSets(ctx.config.bluffDir).filter((x) => s.sets.includes(x.id));
    this.questions = pickFresh(sets, s.rounds, ctx.data().recent || [], { field: 'questions' });
    if (!this.questions.length) throw gameError('bluff.errors.noQuestions');
    this.rounds = this.questions.length;
    this.round = 0;
    this.truthCount = new Map();
    this.gullible = new Map();
  }

  start() {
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

  write() {
    if (this.round >= this.rounds) return this.finish();
    this.q = this.questions[this.round++];
    this.phase = 'write';
    this.lies = new Map(); // pid -> text
    this.votes = new Map();
    this.audVotes = new Map();
    this.censored = new Set();
    this.endsAt = Date.now() + this.s.writeTime * 1000;
    this.broadcast();
    this.after(this.s.writeTime * 1000 + 300, () => this.vote());
  }

  base() {
    return { round: this.round, rounds: this.rounds, q: this.q.q, mult: this.mult, endsAt: this.endsAt };
  }

  hostView() {
    const b = { ...this.base(), key: `${this.phase}${this.round}`, screen: this.phase, players: this.ctx.participants() };
    if (this.phase === 'write') return { ...b, done: [...this.lies.keys()] };
    return {
      ...b,
      options: this.options.map((o) => ({ id: o.id, text: o.text, censored: this.censored.has(o.id) })),
      done: [...this.votes.keys()],
      audience: this.audVotes.size,
    };
  }

  playerView(pid) {
    const b = { ...this.base(), key: `${this.phase}${this.round}`, screen: this.phase };
    if (this.phase === 'write') return { ...b, lie: this.lies.get(pid) ?? null, max: MAX_LIE };
    const mine = this.options.find((o) => o.authors.includes(pid));
    return {
      ...b,
      options: this.visibleOptions().map((o) => ({ id: o.id, text: o.text, mine: o === mine })),
      vote: this.votes.get(pid) ?? null,
    };
  }

  audienceView(pid = null) {
    const b = { ...this.base(), key: `${this.phase}${this.round}`, screen: this.phase };
    if (this.phase === 'write') return b;
    return { ...b, options: this.visibleOptions().map((o) => ({ id: o.id, text: o.text })), vote: pid ? this.audVotes.get(pid) ?? null : null };
  }

  visibleOptions() {
    return this.options.filter((o) => !this.censored.has(o.id));
  }

  broadcast() {
    this.ctx.host(this.hostView());
    this.ctx.allPlayers((pid) => this.playerView(pid));
    this.ctx.audience(this.audienceView());
  }

  onPlayer(pid, msg) {
    if (msg.a === 'lie' && this.phase === 'write') return this.onLie(pid, msg);
    if (msg.a === 'vote' && this.phase === 'vote') return this.onVote(pid, msg);
    return undefined;
  }

  onLie(pid, msg) {
    if (this.lies.has(pid)) return;
    const text = playerText(msg.text, MAX_LIE);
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
    if (this.ctx.onlineParticipants().every((p) => this.lies.has(p))) this.after(800, () => this.vote());
  }

  // ------------------------------------------------------------------- vote

  vote() {
    if (this.phase !== 'write') return;
    this.phase = 'vote';
    // identical lies are merged (both authors share the fooled players)
    const groups = new Map();
    for (const [pid, text] of this.lies) {
      const k = norm(text);
      if (groups.has(k)) groups.get(k).authors.push(pid);
      else groups.set(k, { text, authors: [pid] });
    }
    const opts = [{ text: this.q.a, truth: true, authors: [] }, ...groups.values()];
    this.options = shuffle(opts).map((o, i) => ({ ...o, id: i }));
    this.endsAt = Date.now() + this.s.voteTime * 1000;
    this.broadcast();
    this.after(this.s.voteTime * 1000 + 300, () => this.reveal());
  }

  validVote(pid, id) {
    const o = this.options.find((x) => x.id === id);
    return o && !this.censored.has(o.id) && !o.authors.includes(pid);
  }

  onVote(pid, msg) {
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
    if (online.length && online.every((p) => this.votes.has(p))) this.after(900, () => this.reveal());
  }

  onAudience(pid, msg) {
    if (msg.a !== 'vote' || this.phase !== 'vote' || this.audVotes.has(pid)) return;
    const id = Number(msg.id);
    if (!this.validVote(pid, id)) return;
    this.audVotes.set(pid, id);
    this.ctx.playerEvent(pid, { e: 'voted', id });
    this.ctx.host(this.hostView());
  }

  onHost(msg) {
    if (msg.a === 'next') return this.skip();
    // the host can censor an answer during the vote: it disappears, its votes are void
    if (msg.a === 'censor' && this.phase === 'vote') {
      const o = this.options.find((x) => x.id === Number(msg.id));
      if (!o || o.truth || this.censored.has(o.id)) return;
      this.censored.add(o.id);
      for (const m of [this.votes, this.audVotes]) for (const [pid, id] of m) if (id === o.id) m.delete(pid);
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
    const order = [...opts].sort((a, b) => (a.truth - b.truth) || (this.votersOf(a.id).length - this.votersOf(b.id).length));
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
    const view = { screen: 'reveal', key: `reveal${this.round}`, round: this.round, rounds: this.rounds, q: this.q.q, info: this.q.info, truth: this.q.a, reveal, deltas, startedAt: Date.now() };
    ctx.host(view);
    ctx.allPlayers((pid) => {
      const r = res.get(pid);
      const voted = this.votes.get(pid);
      const o = opts.find((x) => x.id === voted);
      return {
        screen: 'reveal', key: `reveal${this.round}`, truth: this.q.a, info: this.q.info,
        points: r?.points || 0, foundTruth: !!r?.foundTruth, fooled: r?.fooled || [], votedFor: o ? { text: o.text, authors: o.authors } : null,
      };
    });
    ctx.audience({ screen: 'reveal', key: `reveal${this.round}`, truth: this.q.a, info: this.q.info });
    this.after(4_000 + reveal.length * 3_600, () => this.showScores(deltas));
  }

  votersOf(id) {
    return [...this.votes].filter(([, v]) => v === id).map(([pid]) => pid);
  }

  showScores(deltas) {
    this.phase = 'scores';
    const standings = this.standings().map((r) => ({ ...r, delta: deltas[r.pid] || 0 }));
    const last = this.round >= this.rounds;
    this.ctx.host({ screen: 'scores', key: `scores${this.round}`, standings, last });
    const by = new Map(standings.map((r) => [r.pid, r]));
    this.ctx.allPlayers((pid) => ({ screen: 'scores', key: `scores${this.round}`, ...(by.get(pid) || {}), players: standings.length }));
    this.ctx.audience({ screen: 'wait', key: `scores${this.round}` });
    this.after(SCORES_MS, () => this.write());
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    const standings = this.standings();
    const winners = standings.filter((r) => r.rank === 1 && r.score > 0);
    if (standings.length >= 3 && winners.length === 1) ctx.unlock(winners[0].pid, 'baron');
    if (this.rounds >= 3) for (const [pid, n] of this.truthCount) if (n === this.rounds) ctx.unlock(pid, 'detector');
    rememberUsed(ctx.data(), this.questions.map((q) => q.key));
    ctx.save();
    ctx.finish(standings.map((r) => ({ id: r.pid, score: r.score })));
  }

  // ---------------------------------------------------------------- plumbing

  onJoin(pid) {
    if (!this.scores.has(pid)) this.scores.set(pid, 0);
    if (this.phase === 'write' || this.phase === 'vote') {
      this.ctx.player(pid, this.playerView(pid));
      this.ctx.host(this.hostView());
    } else this.ctx.player(pid, { screen: 'wait', key: `w${this.round}` });
    return true;
  }

  onLeave() {
    if (this.phase === 'write' && this.ctx.onlineParticipants().every((p) => this.lies.has(p))) this.after(800, () => this.vote());
    if (this.phase === 'vote') this.checkVotes();
  }
}

export default {
  id: 'bluff',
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
