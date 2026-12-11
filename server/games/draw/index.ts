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
  type SetSource,
} from '../../content.ts';
import type { GameDef, HostMsg } from '../../types.ts';
import type { ContentReport } from '../../report.ts';
import type {
  DrawAudienceView,
  DrawHostView,
  DrawPlayerView,
  DrawSettings,
  DrawTypes,
  FeedEntry,
  TurnBase,
  TurnEnd,
} from '../../../shared/games/draw.ts';
import type { PaintOp } from '../../../shared/draw-core.ts';

export interface Word {
  word: string;
  /** other accepted answers */
  alt: string[];
  key: string;
}
type WordFile = LineFile<Word> & { words: Word[] };
import { playerText, sameAnswer, closeAnswer } from '../../text.ts';
import { sanitizeOp, pushOp } from '../../../shared/draw-core.ts';
import { shuffle } from '../../util.ts';
import { drawingPng } from '../../moderator/index.ts';
import { leaksSecret } from '../../moderator/spoiler.ts';

const BUILTIN_DIR = builtinDir('kritzeln');
const INTRO_MS = 12_000;
const CHOOSE_MS = 15_000;
const TURN_END_MS = 7_000;
const MAX_GUESS = 40;
const MAX_FEED = 40;
const OPS_PER_MSG = 40;

/** Word list: one word per line, optional alternatives after "|" (comma separated). */
export function parseWordFile(text: string, fallbackTitle = 'Wörter'): WordFile {
  const r = parseLineFile(text, fallbackTitle, (parts): Word | string | null => {
    const [word, alt = ''] = parts;
    if (!word) return null;
    if ([...word].length > 30) return 'Wort zu lang (max. 30 Zeichen)';
    return {
      word,
      alt: alt
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      key: contentKey(word.toLowerCase()),
    };
  });
  return { ...r, words: r.items };
}

export const loadWordSets = (customDir: string | null) =>
  loadTextSets(BUILTIN_DIR, customDir, parseWordFile, { field: 'words', tag: 'kritzeln' });

/** Points for a correct guess: the faster, the more; the first guesser gets a bonus. */
export function guessPoints(left: number, total: number, order: number): number {
  const f = Math.max(0, Math.min(1, left / Math.max(1, total)));
  return 50 + Math.round(250 * f) + (order === 0 ? 50 : 0);
}

/** The drawer gets the average of the guessers' points, scaled by how many got it. */
export function drawerPoints(guesserPoints: number[], possible: number): number {
  if (!guesserPoints.length || !possible) return 0;
  const avg = guesserPoints.reduce((a, b) => a + b, 0) / guesserPoints.length;
  return Math.round(avg * (0.5 + 0.5 * (guesserPoints.length / possible)));
}

/** Letters shown as hints: order in which the hidden letters are revealed. */
export function hintOrder(word: string): number[] {
  const idx = [...word].map((ch, i) => (/[\p{L}\p{N}]/u.test(ch) ? i : -1)).filter((i) => i >= 0);
  return shuffle(idx);
}

export function maskWord(word: string, shown: Set<number>): (string | null)[] {
  return [...word].map((ch, i) => (/[\p{L}\p{N}]/u.test(ch) ? (shown.has(i) ? ch : null) : ch));
}

/**
 * "Kritzeln": one player draws a word on the phone, everybody else sees it live (TV and
 * phones) and types guesses. Letters are revealed over time. Everyone draws once per round.
 */
class Draw extends RoundGame<DrawTypes, DrawSettings> {
  sets: (WordFile & SetSource)[];
  round = 0;
  turnNo = 0;
  /** who still draws in this round */
  queue: string[] = [];
  /** keys of the words drawn in this game */
  used: string[] = [];
  /** pid → how often they guessed first */
  stats = new Map<string, { firsts: number }>();
  drawer = '';
  choices: Picked<Word>[] = [];
  word: Picked<Word> | null = null;
  /** the drawing so far */
  ops: PaintOp[] = [];
  feed: FeedEntry[] = [];
  /** pid → their correct guess */
  guessed = new Map<string, { points: number; order: number; at: number }>();
  audGuessed = new Set<string>();
  closeCount = new Map<string, number>();
  endsAt = 0;
  startedAt = 0;
  total = 0;
  /** letters in the order they are revealed */
  order: number[] = [];
  shown = new Set<number>();
  hintTimers: (() => void)[] = [];
  /** turn → saved file (VIP "save picture") */
  savedFile: Map<number, Promise<string>> | null = null;

  constructor(ctx: Draw['ctx'], s: DrawSettings) {
    super(ctx, s);
    this.sets = loadWordSets(ctx.config.wordsDir).filter((x) => s.sets.includes(x.id));
    const pool = this.sets.reduce((n, x) => n + x.words.length, 0);
    if (pool < 3) throw gameError('draw.errors.noWords');
  }

  override start() {
    this.initScores();
    this.phase = 'intro';
    const info = { rounds: this.s.rounds, drawTime: this.s.drawTime };
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt: Date.now() + INTRO_MS, ...info });
    this.ctx.allPlayers(() => ({ screen: 'intro', key: 'intro', ...info }));
    this.ctx.audience({ screen: 'intro', key: 'intro', ...info });
    this.after(INTRO_MS, () => this.nextTurn());
  }

  // ------------------------------------------------------------------- turns

  nextTurn(): void {
    while (!this.queue.length) {
      if (this.round >= this.s.rounds) return this.finish();
      this.round++;
      this.queue = shuffle(this.ctx.participants());
    }
    this.drawer = this.queue.shift()!;
    if (!this.ctx.isOnline(this.drawer)) return this.nextTurn();
    this.turnNo++;
    this.phase = 'choose';
    this.choices = pickFresh<Word>(this.sets, this.s.choices, this.ctx.content(), {
      field: 'words',
      exclude: new Set(this.used),
    });
    // small custom lists run out: then words may repeat
    if (!this.choices.length)
      this.choices = pickFresh<Word>(this.sets, this.s.choices, [], { field: 'words' });
    this.word = null;
    this.ops = [];
    this.feed = [];
    this.guessed = new Map();
    this.audGuessed = new Set();
    this.closeCount = new Map();
    this.endsAt = Date.now() + CHOOSE_MS;
    this.broadcast();
    this.after(CHOOSE_MS, () =>
      this.choose(this.choices[Math.floor(Math.random() * this.choices.length)].key),
    );
  }

  choose(key: string) {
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
    const maxHints = Math.max(
      0,
      Math.min(this.s.hints, this.order.length - Math.max(2, Math.ceil(this.order.length / 2))),
    );
    this.hintTimers = [];
    for (let k = 1; k <= maxHints; k++) {
      this.hintTimers.push(this.ctx.timer((this.total * k) / (maxHints + 1), () => this.hint()));
    }
    // the AI moderator looks at the picture twice per turn (if it is on)
    for (const f of [0.4, 0.75])
      this.hintTimers.push(this.ctx.timer(this.total * f, () => this.moderateDrawing()));
    const turn = this.turnNo;
    this.ctx.moderate({
      kind: 'turnStart',
      what: `${this.nameOf(this.drawer)} ist jetzt dran mit Malen. Das Wort ist geheim.`,
      secrets: this.secrets(),
      weight: 0.35,
      stale: () => this.turnNo !== turn || this.ops.length > 30,
    });
    this.ctx.broadcastEvent({ e: 'sync', ops: [] });
    this.ctx.hostEvent({ e: 'sync', ops: [] });
    this.broadcast();
    this.after(this.total, () => this.endTurn());
  }

  // ------------------------------------------------------------ AI moderator

  nameOf(pid: string): string {
    return this.ctx.profile(pid)?.name || '?';
  }

  /** the word and its alternatives (never said while the turn runs) */
  secrets(): string[] {
    return this.word ? [this.word.word, ...this.word.alt] : [];
  }

  /** wrong guesses that are safe to repeat (none that are close to the word) */
  wrongGuesses(): { name: string; tipp: string }[] {
    const secrets = this.secrets();
    return this.feed
      .filter(
        (f) =>
          f.text &&
          !f.ok &&
          !secrets.some((w) => closeAnswer(f.text, w)) &&
          !leaksSecret(f.text!, secrets),
      )
      .slice(-8)
      .map((f) => ({ name: this.nameOf(f.pid), tipp: f.text! }));
  }

  /** Mid-turn: the moderator comments on the picture so far (without giving the word away). */
  moderateDrawing() {
    if (this.phase !== 'draw') return;
    const turn = this.turnNo;
    const ops = [...this.ops];
    const left = Math.max(0, Math.round((this.endsAt - Date.now()) / 1000));
    const empty = ops.length < 4;
    this.ctx.moderate({
      kind: empty ? 'emptyCanvas' : 'drawing',
      what: empty
        ? `${this.nameOf(this.drawer)} soll malen, aber auf dem Bild ist noch fast nichts zu sehen.`
        : `${this.nameOf(this.drawer)} malt gerade das geheime Wort, das Bild ist angehängt. Kommentiere die Zeichnung (wie sieht sie aus, woran erinnert sie dich?) oder die bisherigen Tipps – ohne die Lösung zu verraten.`,
      facts: {
        sekundenUebrig: left,
        schonErraten: [...this.guessed.keys()].map((p) => this.nameOf(p)),
        falscheTipps: this.wrongGuesses(),
      },
      secrets: this.secrets(),
      image: empty ? undefined : () => drawingPng(ops),
      weight: empty ? 0.5 : 0.9,
      stale: () => this.phase !== 'draw' || this.turnNo !== turn,
    });
  }

  hint() {
    if (this.phase !== 'draw') return;
    const i = this.order.shift();
    if (i === undefined) return;
    this.shown.add(i);
    this.ctx.hostEvent({ e: 'hint' });
    this.broadcast();
  }

  mask(): (string | null)[] | null {
    return this.word ? maskWord(this.word.word, this.shown) : null;
  }

  base(): TurnBase {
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

  hostView(): DrawHostView {
    return {
      screen: 'turn',
      ...this.base(),
      scores: this.standings(),
      guessed: [...this.guessed.keys()],
      players: this.ctx.participants(),
    };
  }

  playerView(pid: string): DrawPlayerView {
    const b = { screen: 'turn' as const, ...this.base() };
    if (pid === this.drawer) {
      return {
        ...b,
        role: 'drawer',
        choices:
          this.phase === 'choose' ? this.choices.map((c) => ({ key: c.key, word: c.word })) : null,
        word: this.word?.word || null,
        guessedCount: this.guessed.size,
      };
    }
    const g = this.guessed.get(pid);
    return {
      ...b,
      role: 'guesser',
      solved: g ? { points: g.points } : null,
      word: g ? (this.word?.word ?? null) : null,
      score: this.scores.get(pid) || 0,
    };
  }

  audienceView(): DrawAudienceView {
    return { screen: 'turn', ...this.base(), role: 'audience' };
  }

  broadcast() {
    this.ctx.host(this.hostView());
    this.ctx.allPlayers((pid) => this.playerView(pid));
    this.ctx.audience(this.audienceView());
  }

  // --------------------------------------------------------------- messages

  onPlayer(pid: string, msg: DrawTypes['playerMsg']) {
    if (msg.a === 'sync') return this.ctx.playerEvent(pid, { e: 'sync', ops: this.ops });
    if (msg.a === 'save') return this.save(pid);
    if (pid === this.drawer) {
      if (msg.a === 'choose') return this.choose(String(msg.key));
      if (msg.a === 'draw' && this.phase === 'draw' && Array.isArray(msg.ops))
        return this.onOps(msg.ops);
      return undefined;
    }
    if (msg.a === 'guess') return this.onGuess(pid, msg.text, false);
    return undefined;
  }

  onAudience(pid: string, msg: DrawTypes['playerMsg']) {
    if (msg.a === 'sync') return this.ctx.playerEvent(pid, { e: 'sync', ops: this.ops });
    if (msg.a === 'save') return this.save(pid);
    if (msg.a === 'guess') return this.onGuess(pid, msg.text, true);
    return undefined;
  }

  /**
   * A VIP keeps the picture of the turn that just ended (PNG in DRAWINGS_DIR, e.g. on the NAS).
   * Once per turn – a second press answers with the same file.
   */
  save(pid: string) {
    const { ctx } = this;
    if (this.phase !== 'end' || !this.word || !this.ops.length || !ctx.profile(pid)?.vip) return;
    const turn = this.turnNo;
    this.savedFile ??= new Map();
    const file =
      this.savedFile.get(turn) ??
      ctx.saveDrawing(this.ops, {
        word: this.word.word,
        artist: ctx.profile(this.drawer)?.name || '?',
      });
    this.savedFile.set(turn, file);
    file.then(
      (name) => ctx.playerEvent(pid, { e: 'saved', file: name }),
      (e) => {
        console.warn('[draw] Bild nicht gespeichert:', (e as Error).message);
        this.savedFile?.delete(turn);
        ctx.playerEvent(pid, { e: 'saveFailed' });
      },
    );
  }

  onOps(raw: unknown[]) {
    const ops = raw
      .slice(0, OPS_PER_MSG)
      .map(sanitizeOp)
      .filter((op) => op !== null);
    if (!ops.length) return;
    for (const op of ops) pushOp(this.ops, op);
    this.ctx.hostEvent({ e: 'ops', ops });
    for (const pid of [...this.ctx.participants(), ...this.ctx.audienceMembers()]) {
      if (pid !== this.drawer) this.ctx.playerEvent(pid, { e: 'ops', ops });
    }
  }

  onGuess(pid: string, raw: unknown, audience: boolean) {
    if (this.phase !== 'draw' || this.guessed.has(pid) || this.audGuessed.has(pid)) return;
    const text = playerText(raw, MAX_GUESS, this.ctx.sfw);
    if (!text) return;
    const w = this.word!;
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

  solve(pid: string) {
    const { ctx } = this;
    const order = this.guessed.size;
    const left = this.endsAt - Date.now();
    const points = guessPoints(left, this.total, order);
    this.guessed.set(pid, { points, order, at: Date.now() - this.startedAt });
    this.addScore(pid, points);
    this.feed.push({ pid, ok: true, points });
    ctx.stat(pid, 'guessed');
    if (order === 0) {
      const turn = this.turnNo;
      ctx.moderate({
        kind: 'firstGuess',
        what: `${this.nameOf(pid)} hat das Wort als Erste(r) erraten – nach ${Math.round((Date.now() - this.startedAt) / 1000)} Sekunden. Die anderen raten noch.`,
        secrets: this.secrets(),
        weight: 0.3,
        stale: () => this.phase !== 'draw' || this.turnNo !== turn,
      });
    }
    if (Date.now() - this.startedAt <= 10_000) ctx.unlock(pid, 'eagle_eye');
    if (order === 0) {
      const st = this.stats.get(pid) || { firsts: 0 };
      st.firsts++;
      this.stats.set(pid, st);
      if (st.firsts === 3) ctx.unlock(pid, 'sniper');
    }
  }

  guessers(): string[] {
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
    const dp = wasDrawing
      ? drawerPoints(
          [...this.guessed.values()].map((g) => g.points),
          possible,
        )
      : 0;
    if (dp) this.addScore(this.drawer, dp);
    if (wasDrawing) {
      ctx.stat(this.drawer, 'drawn');
      if (possible >= 2 && this.guessed.size === possible) ctx.unlock(this.drawer, 'artist');
      if (possible >= 2 && this.guessed.size === 0) ctx.unlock(this.drawer, 'abstract');
    }
    const deltas: Record<string, number> = Object.fromEntries(
      [...this.guessed].map(([pid, g]) => [pid, g.points]),
    );
    if (dp) deltas[this.drawer] = dp;
    const view: TurnEnd = {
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
    if (wasDrawing && this.word) {
      const turn = this.turnNo;
      const ops = [...this.ops];
      const guessers = ctx.participants().filter((p) => p !== this.drawer);
      ctx.moderate({
        kind: 'turnEnd',
        what:
          ops.length < 4
            ? `Die Runde ist vorbei, ${this.nameOf(this.drawer)} hat praktisch nichts gemalt.`
            : `Die Runde ist vorbei, das fertige Bild ist angehängt. Jetzt darfst du das Wort nennen. Bewerte das Bild: Passt es zum Wort? Lob ehrlich, wenn es gut ist, sonst spotte.`,
        facts: {
          wort: this.word.word,
          maler: this.nameOf(this.drawer),
          erratenVon: [...this.guessed.keys()].map((p) => this.nameOf(p)),
          nichtErraten: guessers.filter((p) => !this.guessed.has(p)).map((p) => this.nameOf(p)),
          falscheTipps: this.wrongGuesses(),
        },
        image: ops.length < 4 ? undefined : () => drawingPng(ops),
        weight: 1,
        // still fine while the next drawer chooses – not once they draw
        stale: () => this.turnNo !== turn && this.phase === 'draw',
      });
    }
    this.after(TURN_END_MS, () => this.nextTurn());
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    const standings = this.standings();
    const winners = standings.filter((r) => r.rank === 1 && r.score > 0);
    if (standings.length >= 3 && winners.length === 1) ctx.unlock(winners[0].pid, 'picasso');
    ctx.content().markUsed(this.used);
    ctx.save();
    ctx.finish(standings.map((r) => ({ id: r.pid, score: r.score })));
  }

  // ---------------------------------------------------------------- plumbing

  override onHost(msg: HostMsg<DrawTypes>) {
    if (msg.a === 'sync') return this.ctx.hostEvent({ e: 'sync', ops: this.ops || [] });
    if (msg.a === 'next') {
      // "Weiter" during a turn ends it (e.g. when the drawer fell asleep)
      if (this.phase === 'draw' || this.phase === 'choose') return this.endTurn();
      return this.skip();
    }
    return undefined;
  }

  report() {
    const w = this.word;
    if (!w) return null;
    return {
      set: w.setTitle,
      custom: w.setCustom,
      lines: [
        ['Wort', w.word],
        ['Auch richtig', w.alt.join(', ')],
      ] as ContentReport['lines'],
    };
  }

  onJoin(pid: string) {
    if (!this.scores.has(pid)) this.scores.set(pid, 0);
    // late joiners draw in the next round
    if (this.phase === 'draw' || this.phase === 'choose') {
      this.ctx.player(pid, this.playerView(pid));
      this.ctx.host(this.hostView());
    } else this.ctx.player(pid, { screen: 'wait', key: `w${this.turnNo}` });
    return true;
  }

  onLeave(pid: string) {
    if (pid === this.drawer && (this.phase === 'draw' || this.phase === 'choose')) this.endTurn();
    else if (this.phase === 'draw') this.checkDone();
  }

  override dispose() {
    super.dispose();
    for (const c of this.hintTimers || []) c();
  }
}

const draw: GameDef<DrawSettings, DrawTypes> = {
  id: 'draw',
  order: 70,
  demo: { rounds: 1, drawTime: 30, choices: 3, hints: 2 },
  moderator: {
    talk: 1,
    about:
      'Kritzeln: Einer malt ein geheimes Wort live auf dem Handy, alle anderen sehen das Bild auf dem Fernseher und raten. Die Bilder sind kleine, grobe Pixelzeichnungen mit dem Finger.',
  },
  contentDirs: (config) => [BUILTIN_DIR, config.wordsDir],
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
export default draw;
