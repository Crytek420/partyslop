import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RoundGame } from '../base.js';
import { loadTextSets, parseLineFile, pickFresh, rememberUsed, setsField, gameError, contentKey } from '../../content.js';
import { playerText, sameAnswer, closeAnswer } from '../../text.js';
import { sanitizeOp, pushOp } from '../../../public/js/common/draw-core.js';
import { shuffle } from '../../util.js';

const BUILTIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../content/kritzeln');
const INTRO_MS = 12_000;
const CHOOSE_MS = 15_000;
const TURN_END_MS = 7_000;
const MAX_GUESS = 40;
const MAX_FEED = 40;
const OPS_PER_MSG = 40;

/** Word list: one word per line, optional alternatives after "|" (comma separated). */
export function parseWordFile(text, fallbackTitle = 'Wörter') {
  const r = parseLineFile(text, fallbackTitle, (parts) => {
    const [word, alt = ''] = parts;
    if (!word) return null;
    if ([...word].length > 30) return 'Wort zu lang (max. 30 Zeichen)';
    return { word, alt: alt.split(',').map((s) => s.trim()).filter(Boolean), key: contentKey(word.toLowerCase()) };
  });
  return { ...r, words: r.items };
}

export const loadWordSets = (customDir) => loadTextSets(BUILTIN_DIR, customDir, parseWordFile, { field: 'words', tag: 'kritzeln' });

/** Points for a correct guess: the faster, the more; the first guesser gets a bonus. */
export function guessPoints(left, total, order) {
  const f = Math.max(0, Math.min(1, left / Math.max(1, total)));
  return 50 + Math.round(250 * f) + (order === 0 ? 50 : 0);
}

/** The drawer gets the average of the guessers' points, scaled by how many got it. */
export function drawerPoints(guesserPoints, possible) {
  if (!guesserPoints.length || !possible) return 0;
  const avg = guesserPoints.reduce((a, b) => a + b, 0) / guesserPoints.length;
  return Math.round(avg * (0.5 + 0.5 * (guesserPoints.length / possible)));
}

/** Letters shown as hints: order in which the hidden letters are revealed. */
export function hintOrder(word) {
  const idx = [...word].map((ch, i) => (/[\p{L}\p{N}]/u.test(ch) ? i : -1)).filter((i) => i >= 0);
  return shuffle(idx);
}

export function maskWord(word, shown) {
  return [...word].map((ch, i) => (/[\p{L}\p{N}]/u.test(ch) ? (shown.has(i) ? ch : null) : ch));
}

/**
 * "Kritzeln": one player draws a word on the phone, everybody else sees it live (TV and
 * phones) and types guesses. Letters are revealed over time. Everyone draws once per round.
 */
class Draw extends RoundGame {
  constructor(ctx, s) {
    super(ctx, s);
    this.sets = loadWordSets(ctx.config.wordsDir).filter((x) => s.sets.includes(x.id));
    const pool = this.sets.reduce((n, x) => n + x.words.length, 0);
    if (pool < 3) throw gameError('draw.errors.noWords');
    this.round = 0;
    this.turnNo = 0;
    this.queue = [];
    this.used = [];
    this.stats = new Map(); // pid -> { firsts }
  }

  start() {
    this.initScores();
    this.phase = 'intro';
    const info = { rounds: this.s.rounds, drawTime: this.s.drawTime };
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt: Date.now() + INTRO_MS, ...info });
    this.ctx.allPlayers(() => ({ screen: 'intro', key: 'intro', ...info }));
    this.ctx.audience({ screen: 'intro', key: 'intro', ...info });
    this.after(INTRO_MS, () => this.nextTurn());
  }

  // ------------------------------------------------------------------- turns

  nextTurn() {
    while (!this.queue.length) {
      if (this.round >= this.s.rounds) return this.finish();
      this.round++;
      this.queue = shuffle(this.ctx.participants());
    }
    this.drawer = this.queue.shift();
    if (!this.ctx.isOnline(this.drawer)) return this.nextTurn();
    this.turnNo++;
    this.phase = 'choose';
    const exclude = new Set(this.used);
    this.choices = pickFresh(this.sets, 12, [...(this.ctx.data().recent || []), ...this.used], { field: 'words' })
      .filter((w) => !exclude.has(w.key)).slice(0, this.s.choices);
    // small custom lists run out: then words may repeat
    if (!this.choices.length) this.choices = pickFresh(this.sets, this.s.choices, [], { field: 'words' });
    this.word = null;
    this.ops = [];
    this.feed = [];
    this.guessed = new Map(); // pid -> { points, order, at }
    this.audGuessed = new Set();
    this.closeCount = new Map();
    this.endsAt = Date.now() + CHOOSE_MS;
    this.broadcast();
    this.after(CHOOSE_MS, () => this.choose(this.choices[Math.floor(Math.random() * this.choices.length)].key));
  }

  choose(key) {
    if (this.phase !== 'choose') return;
    const w = this.choices.find((c) => c.key === key);
    if (!w) return;
    this.word = w;
    this.used.push(w.key);
    this.phase = 'draw';
    this.startedAt = Date.now();
    this.total = this.s.drawTime * 1000;
    this.endsAt = this.startedAt + this.total;
    this.order = hintOrder(w.word);
    this.shown = new Set();
    // never reveal everything: at most all but two letters (or half of short words)
    const maxHints = Math.max(0, Math.min(this.s.hints, this.order.length - Math.max(2, Math.ceil(this.order.length / 2))));
    this.hintTimers = [];
    for (let k = 1; k <= maxHints; k++) {
      this.hintTimers.push(this.ctx.timer((this.total * k) / (maxHints + 1), () => this.hint()));
    }
    this.ctx.broadcastEvent({ e: 'sync', ops: [] });
    this.ctx.hostEvent({ e: 'sync', ops: [] });
    this.broadcast();
    this.after(this.total, () => this.endTurn());
  }

  hint() {
    if (this.phase !== 'draw') return;
    const i = this.order.shift();
    if (i === undefined) return;
    this.shown.add(i);
    this.ctx.hostEvent({ e: 'hint' });
    this.broadcast();
  }

  mask() {
    return this.word ? maskWord(this.word.word, this.shown) : null;
  }

  base() {
    return {
      key: `t${this.turnNo}`,
      phase: this.phase,
      round: this.round,
      rounds: this.s.rounds,
      drawer: this.drawer,
      endsAt: this.endsAt,
      mask: this.phase === 'draw' ? this.mask() : null,
      feed: this.feed.slice(-12),
    };
  }

  hostView() {
    return {
      screen: 'turn',
      ...this.base(),
      scores: this.standings(),
      guessed: [...this.guessed.keys()],
      players: this.ctx.participants(),
    };
  }

  playerView(pid) {
    const b = { screen: 'turn', ...this.base() };
    if (pid === this.drawer) {
      return { ...b, role: 'drawer', choices: this.phase === 'choose' ? this.choices.map((c) => ({ key: c.key, word: c.word })) : null, word: this.word?.word || null, guessedCount: this.guessed.size };
    }
    const g = this.guessed.get(pid);
    return { ...b, role: 'guesser', solved: g ? { points: g.points } : null, word: g ? this.word.word : null, score: this.scores.get(pid) || 0 };
  }

  audienceView() {
    return { screen: 'turn', ...this.base(), role: 'audience' };
  }

  broadcast() {
    this.ctx.host(this.hostView());
    this.ctx.allPlayers((pid) => this.playerView(pid));
    this.ctx.audience(this.audienceView());
  }

  // --------------------------------------------------------------- messages

  onPlayer(pid, msg) {
    if (msg.a === 'sync') return this.ctx.playerEvent(pid, { e: 'sync', ops: this.ops });
    if (pid === this.drawer) {
      if (msg.a === 'choose') return this.choose(String(msg.key));
      if (msg.a === 'draw' && this.phase === 'draw' && Array.isArray(msg.ops)) return this.onOps(msg.ops);
      return undefined;
    }
    if (msg.a === 'guess') return this.onGuess(pid, msg.text, false);
    return undefined;
  }

  onAudience(pid, msg) {
    if (msg.a === 'sync') return this.ctx.playerEvent(pid, { e: 'sync', ops: this.ops });
    if (msg.a === 'guess') return this.onGuess(pid, msg.text, true);
    return undefined;
  }

  onOps(raw) {
    const ops = raw.slice(0, OPS_PER_MSG).map(sanitizeOp).filter(Boolean);
    if (!ops.length) return;
    for (const op of ops) pushOp(this.ops, op);
    this.ctx.hostEvent({ e: 'ops', ops });
    for (const pid of [...this.ctx.participants(), ...this.ctx.audienceMembers()]) {
      if (pid !== this.drawer) this.ctx.playerEvent(pid, { e: 'ops', ops });
    }
  }

  onGuess(pid, raw, audience) {
    if (this.phase !== 'draw' || this.guessed.has(pid) || this.audGuessed.has(pid)) return;
    const text = playerText(raw, MAX_GUESS);
    if (!text) return;
    const w = this.word;
    const right = [w.word, ...w.alt].some((a) => sameAnswer(text, a, 0.88));
    if (right) {
      if (audience) {
        this.audGuessed.add(pid);
        this.feed.push({ pid, ok: true, audience: true });
      } else this.solve(pid);
      this.ctx.hostEvent({ e: 'solved', pid, audience });
      this.trimFeed();
      this.broadcast();
      this.checkDone();
      return;
    }
    if ([w.word, ...w.alt].some((a) => closeAnswer(text, a))) {
      // only the guesser sees "almost!" – everybody else just sees the guess
      this.ctx.playerEvent(pid, { e: 'close', text });
      const c = (this.closeCount.get(pid) || 0) + 1;
      this.closeCount.set(pid, c);
    }
    this.feed.push({ pid, text, audience });
    this.trimFeed();
    this.ctx.host(this.hostView());
    this.ctx.allPlayers((p) => this.playerView(p));
    this.ctx.audience(this.audienceView());
  }

  trimFeed() {
    if (this.feed.length > MAX_FEED) this.feed = this.feed.slice(-MAX_FEED);
  }

  solve(pid) {
    const { ctx } = this;
    const order = this.guessed.size;
    const left = this.endsAt - Date.now();
    const points = guessPoints(left, this.total, order);
    this.guessed.set(pid, { points, order, at: Date.now() - this.startedAt });
    this.addScore(pid, points);
    this.feed.push({ pid, ok: true, points });
    ctx.stat(pid, 'guessed');
    if (Date.now() - this.startedAt <= 10_000) ctx.unlock(pid, 'eagle_eye');
    if (order === 0) {
      const st = this.stats.get(pid) || { firsts: 0 };
      st.firsts++;
      this.stats.set(pid, st);
      if (st.firsts === 3) ctx.unlock(pid, 'sniper');
    }
  }

  guessers() {
    return this.ctx.onlineParticipants().filter((p) => p !== this.drawer);
  }

  checkDone() {
    const open = this.guessers().filter((p) => !this.guessed.has(p));
    if (!open.length && this.guessed.size) this.after(1_200, () => this.endTurn());
  }

  // ---------------------------------------------------------------- turn end

  endTurn() {
    if (this.phase !== 'draw' && this.phase !== 'choose') return;
    const { ctx } = this;
    const wasDrawing = this.phase === 'draw';
    this.phase = 'end';
    this.stopTimer();
    for (const c of this.hintTimers || []) c();
    const possible = ctx.participants().filter((p) => p !== this.drawer).length;
    const dp = wasDrawing ? drawerPoints([...this.guessed.values()].map((g) => g.points), possible) : 0;
    if (dp) this.addScore(this.drawer, dp);
    if (wasDrawing) {
      ctx.stat(this.drawer, 'drawn');
      if (possible >= 2 && this.guessed.size === possible) ctx.unlock(this.drawer, 'artist');
      if (possible >= 2 && this.guessed.size === 0) ctx.unlock(this.drawer, 'abstract');
    }
    const deltas = Object.fromEntries([...this.guessed].map(([pid, g]) => [pid, g.points]));
    if (dp) deltas[this.drawer] = dp;
    const view = {
      screen: 'end',
      key: `e${this.turnNo}`,
      word: this.word?.word || null,
      drawer: this.drawer,
      drawerPoints: dp,
      deltas,
      scores: this.standings(),
      round: this.round,
      rounds: this.s.rounds,
      last: !this.queue.length && this.round >= this.s.rounds,
    };
    ctx.host(view);
    ctx.allPlayers((pid) => ({ ...view, mine: deltas[pid] || 0 }));
    ctx.audience(view);
    this.after(TURN_END_MS, () => this.nextTurn());
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    const standings = this.standings();
    const winners = standings.filter((r) => r.rank === 1 && r.score > 0);
    if (standings.length >= 3 && winners.length === 1) ctx.unlock(winners[0].pid, 'picasso');
    rememberUsed(ctx.data(), this.used, 800);
    ctx.save();
    ctx.finish(standings.map((r) => ({ id: r.pid, score: r.score })));
  }

  // ---------------------------------------------------------------- plumbing

  onHost(msg) {
    if (msg.a === 'sync') return this.ctx.hostEvent({ e: 'sync', ops: this.ops || [] });
    if (msg.a === 'next') {
      // "Weiter" during a turn ends it (e.g. when the drawer fell asleep)
      if (this.phase === 'draw' || this.phase === 'choose') return this.endTurn();
      return this.skip();
    }
    return undefined;
  }

  onJoin(pid) {
    if (!this.scores.has(pid)) this.scores.set(pid, 0);
    // late joiners draw in the next round
    if (this.phase === 'draw' || this.phase === 'choose') {
      this.ctx.player(pid, this.playerView(pid));
      this.ctx.host(this.hostView());
    } else this.ctx.player(pid, { screen: 'wait', key: `w${this.turnNo}` });
    return true;
  }

  onLeave(pid) {
    if (pid === this.drawer && (this.phase === 'draw' || this.phase === 'choose')) this.endTurn();
    else if (this.phase === 'draw') this.checkDone();
  }

  dispose() {
    super.dispose();
    for (const c of this.hintTimers || []) c();
  }
}

export default {
  id: 'draw',
  icon: '🖍️',
  minPlayers: 2,
  maxPlayers: 16,
  audience: true,
  achievements: [
    { id: 'artist', icon: '🎨' },
    { id: 'eagle_eye', icon: '🦅' },
    { id: 'sniper', icon: '🎯' },
    { id: 'abstract', icon: '🌀' },
    { id: 'picasso', icon: '🖼️' },
  ],
  stats: ['guessed', 'drawn'],

  async settingsSchema({ config }) {
    const sets = loadWordSets(config.wordsDir);
    return [
      { key: 'rounds', type: 'number', min: 1, max: 6, step: 1, default: 2 },
      { key: 'drawTime', type: 'number', min: 30, max: 180, step: 10, default: 80, unit: 's' },
      { key: 'choices', type: 'number', min: 1, max: 4, step: 1, default: 3 },
      { key: 'hints', type: 'number', min: 0, max: 5, step: 1, default: 2 },
      setsField(sets, { field: 'words' }),
    ];
  },

  create(ctx, settings) {
    return new Draw(ctx, settings);
  },
};
