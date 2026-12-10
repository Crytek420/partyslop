import { RoundGame } from '../base.ts';
import {
  builtinDir,
  loadTextSets,
  parseLineFile,
  setsField,
  gameError,
  type LineFile,
} from '../../content.ts';
import { playerText } from '../../text.ts';
import { shuffle } from '../../util.ts';
import { wavDurationMs } from '../../moderator/realtime.ts';
import { mp3DurationMs } from '../rap/mp3.ts';
import type { Deps, GameDef, HostMsg } from '../../types.ts';
import type { SchemaField } from '../../../shared/protocol.ts';
import type { TranscribeSession } from '../../moderator/transcribe.ts';
import {
  MAX_BOO,
  MAX_FIRE,
  type Fighter,
  type Joke,
  type JokeHighlight,
  type MatchView,
  type MutterPlayerMsg,
  type MutterSettings,
  type MutterTypes,
  type StageInfo,
  type Turn,
} from '../../../shared/games/mutter.ts';
import {
  bracketSize,
  bracketStages,
  roundWinner,
  hypeFor,
  judgeVotes,
  parseRating,
  readMsOf,
  roastLevel,
  roundRobin,
  roundsToWin,
  seedPairs,
  stageBestOf,
} from './rules.ts';

const BUILTIN_DIR = builtinDir('deinemutter');
const INTRO_MS = 16_000;
const MATCHUP_MS = 6_000;
const PICK_MS = 20_000;
const COUNTDOWN_MS = 3_000;
const FREESTYLE_MS = 25_000;
/** after a freestyle stop: the transcription may take this long */
const FREESTYLE_FINISH_MS = 6_000;
/** the roast animation after the vote */
const ROAST_MS = 3_000;
const ROUND_MS = 2_500;
const RESULT_MS = 7_000;
const STANDINGS_MS = 7_000;
const BRACKET_MS = 7_000;
const SUMMARY_MS = 12_000;
/** the AI judge may answer this long after the vote ended */
const JUDGE_WAIT_MS = 6_000;
export const MAX_JOKE = 140;
export const MAX_JOKES = 30;
const STARTERS_SHOWN = 5;
/** a freestyle chunk: 24 kHz PCM16, at most ~1 s */
const MAX_PCM_B64 = 64_000;

const READ_VOICE = 'ash';
export const READ_STYLE =
  'Du bist ein Roast-Battle-Rapper und Stand-up-Comedian auf einer Bühne. Lies den Witz auf Deutsch vor – genau so, wie er dasteht, ' +
  'frech, mit Comedy-Timing: Setup locker, kurze Pause vor der Pointe, die Pointe mit voller Wucht. Nichts hinzufügen: kein Lachen, keine Kommentare.';
export const JUDGE_SYSTEM =
  'Du bist Juror bei einem „Deine Mutter“-Roast-Battle auf einer Party. Bewerte den Witz von 1 bis 10: 10 = das Publikum tobt, ' +
  '5 = solide, 1 = peinlich. Belohne Witz, Überraschung, Timing und wenn er den vorigen Witz des Gegners übertrumpft. ' +
  'Antworte nur mit der Zahl.';

/** Starter file: one sentence start per line ("Deine Mutter ist so fett,"). */
export function parseStarterFile(
  text: string,
  fallbackTitle = 'Satzanfänge',
): LineFile<{ text: string }> & { starters: string[] } {
  const r = parseLineFile<{ text: string }>(text, fallbackTitle, (parts) => {
    const s = parts.join(' | ').trim();
    if (!s) return null;
    if (s.length > 80) return 'Satzanfang zu lang (max. 80 Zeichen)';
    return { text: s };
  });
  return { ...r, starters: r.items.map((x) => x.text) };
}

export const loadStarterSets = (customDir: string | null) =>
  loadTextSets(BUILTIN_DIR, customDir, parseStarterFile, { field: 'starters', tag: 'deinemutter' });

interface Match {
  a: string;
  b: string;
  stage: StageInfo;
  /** best of X rounds (tournament: more in later stages with `escalate`) */
  bestOf: number;
}

/** A joke as it was fired (for the summary). */
interface Fired extends JokeHighlight {
  n: number;
}

/** The running match. */
interface Live {
  m: Match;
  f: Record<string, Fighter>;
  round: number;
  suddenDeath: boolean;
  /** who opens the current round */
  opener: string;
  /** the first joke of the current round */
  first: { pid: string; net: number; freestyle: boolean } | null;
  /** net 🔥 per player in this battle (tie breaker) */
  net: Record<string, number>;
  turn: Turn | null;
  turnN: number;
}

/** Reactions of one voter on the current joke. */
interface Reacts {
  fire: number;
  boo: number;
}

/**
 * "Deine Mutter Battle": everybody writes a pool of jokes, then 1v1 battles – Quick Battle (round
 * robin, most 🔥 wins) or Tournament (qualifier for odd numbers, then KO stages). A match is best of
 * X rounds, a round (exchange) is one joke of each player, the crowd throws 🔥/🍅 after every joke.
 */
class MutterBattle extends RoundGame<MutterTypes, MutterSettings> {
  starters: string[];
  bestOf: number;
  voice: boolean;
  /** pid → unused jokes */
  pool = new Map<string, Joke[]>();
  nextJoke = 1;
  /** joke id → its read-out (voice) */
  audio = new Map<number, Promise<Buffer | null>>();
  ready = new Map<number, Buffer | null>();
  /** five suggestions per player, renewed after each joke */
  shown = new Map<string, string[]>();
  topUp = false;
  endsAt = 0;
  /** the matches still to play in the current block, then `afterBlock` */
  queue: Match[] = [];
  afterBlock: () => void = () => {};
  live: Live | null = null;
  /** voter → reactions on the current turn */
  reacts = new Map<string, Reacts>();
  /** an AI judge rates the current turn */
  judge: Promise<number | null> | null = null;
  /** freestyle */
  session: TranscribeSession | null = null;
  fired: Fired[] = [];
  /** tournament: the bracket so far (stage → matches), placements of the knocked out */
  bracket: {
    kind: StageInfo['kind'];
    matches: { a: string | null; b: string | null; winner: string | null }[];
  }[] = [];
  /** pid → how far they came (higher = better): 0 qualifier, 1 first KO stage … */
  reached = new Map<string, number>();
  /** players still in the game (tournament: not knocked out) – only they write jokes */
  inGame = new Set<string>();
  champion: string | null = null;
  runnerUp: string | null = null;

  constructor(ctx: MutterBattle['ctx'], s: MutterSettings) {
    super(ctx, s);
    const sets = loadStarterSets(ctx.config.mutterDir).filter((x) => s.sets.includes(x.id));
    this.starters = [...new Set(sets.flatMap((x) => x.starters))];
    if (!this.starters.length) throw gameError('mutter.errors.noStarters');
    this.bestOf = Number(s.bestOf) || 3;
    this.voice = !!s.voice && ctx.canSpeak();
  }

  override start() {
    this.initScores();
    for (const pid of this.ctx.participants()) this.pool.set(pid, []);
    this.inGame = new Set(this.ctx.participants());
    this.phase = 'intro';
    const info = { mode: this.s.mode, bestOf: this.bestOf };
    this.ctx.host({
      screen: 'intro',
      key: 'intro',
      endsAt: Date.now() + INTRO_MS,
      players: this.ctx.participants().length,
      ...info,
    });
    this.ctx.allPlayers(() => ({ screen: 'intro', key: 'intro', ...info }));
    this.ctx.audience({ screen: 'wait', key: 'intro', mode: this.s.mode, next: null });
    this.after(INTRO_MS, () => this.write(false, () => this.plan()));
  }

  // ------------------------------------------------------------------ writing

  /** The writing phase (top-up: shorter, between stages). */
  write(topUp: boolean, then: () => void) {
    const secs = topUp ? this.s.topUpTime : this.s.writeTime;
    if (topUp && !secs) return then();
    this.phase = 'write';
    this.topUp = topUp;
    this.endsAt = Date.now() + secs * 1000;
    for (const pid of this.writers()) this.shown.set(pid, this.suggest());
    this.broadcastWrite();
    this.after(secs * 1000 + 300, () => {
      this.phase = 'between';
      then();
    });
  }

  /** Random sentence starters – others than `not` (the ones on screen) if there are enough. */
  suggest(not: string[] = []): string[] {
    const fresh = this.starters.filter((s) => !not.includes(s));
    return shuffle(fresh.length >= STARTERS_SHOWN ? fresh : this.starters).slice(0, STARTERS_SHOWN);
  }

  /** Jokes a player needs for one full battle (one per round). */
  target(): number {
    return this.bestOf + (this.s.mode === 'tournament' && this.s.escalate ? 4 : 0);
  }

  /** Who writes jokes now: everybody still in the game. */
  writers(): string[] {
    return this.ctx.participants().filter((p) => this.inGame.has(p));
  }

  broadcastWrite() {
    const key = `w${this.topUp ? `t${this.fired.length}` : ''}`;
    const writers = this.writers();
    const counts = Object.fromEntries(writers.map((p) => [p, this.pool.get(p)?.length || 0]));
    this.ctx.host({
      screen: 'write',
      key,
      mode: this.s.mode,
      topUp: this.topUp,
      endsAt: this.endsAt,
      players: writers,
      counts,
    });
    this.ctx.allPlayers((pid) =>
      // knocked out: no more battles, no more jokes to write
      !this.inGame.has(pid)
        ? { screen: 'wait', key, mode: this.s.mode, next: null, out: true }
        : {
            screen: 'write',
            key,
            mode: this.s.mode,
            topUp: this.topUp,
            endsAt: this.endsAt,
            jokes: this.pool.get(pid) || [],
            starters: this.shown.get(pid) || [],
            target: this.target(),
            max: MAX_JOKE,
          },
    );
    this.ctx.audience({ screen: 'wait', key, mode: this.s.mode, next: null });
  }

  addJoke(pid: string, raw: unknown) {
    const jokes = this.pool.get(pid);
    if (!jokes || !this.inGame.has(pid) || jokes.length >= MAX_JOKES) return;
    const text = playerText(raw, MAX_JOKE, this.ctx.sfw);
    if (!text) return;
    const joke = { id: this.nextJoke++, text };
    jokes.push(joke);
    this.ctx.stat(pid, 'jokes');
    // the read-out is made right away – it's ready long before the joke is fired
    if (this.voice) {
      const p = this.ctx.speak(text, { voice: READ_VOICE, instructions: READ_STYLE, kind: 'read' });
      this.audio.set(joke.id, p);
      p.then((b) => this.ready.set(joke.id, b));
    }
    this.shown.set(pid, this.suggest());
    this.ctx.hostEvent({ e: 'written', pid });
    this.broadcastWrite();
  }

  removeJoke(pid: string, id: unknown) {
    const jokes = this.pool.get(pid);
    const i = jokes?.findIndex((j) => j.id === Number(id)) ?? -1;
    if (!jokes || i < 0) return;
    jokes.splice(i, 1);
    this.broadcastWrite();
  }

  // ------------------------------------------------------------------ the plan

  /** After the first writing phase: the schedule of the mode. */
  plan() {
    const players = shuffle(this.ctx.participants());
    if (this.s.mode === 'quick' || players.length < 2)
      return this.roundRobin(players, 'quick', () => this.summary());
    const size = bracketSize(players.length);
    if (size === players.length) return this.knockout(players, 0);
    // a qualifier (like a Quick Battle) brings the field down to the bracket size
    this.roundRobin(players, 'qualifier', () => {
      const advance = this.standings()
        .slice(0, size)
        .map((r) => r.pid);
      for (const p of players) this.reached.set(p, 0);
      this.inGame = new Set(advance);
      this.showStandings('qualifier', true, () =>
        this.write(true, () => this.knockout(advance, 0)),
      );
    });
  }

  /** Every player against every other, matchday by matchday (standings + top-up in between). */
  roundRobin(players: string[], kind: 'quick' | 'qualifier', then: () => void) {
    const days = roundRobin(players);
    const total = days.reduce((n, d) => n + d.length, 0);
    let no = 0;
    const day = (d: number) => {
      if (d >= days.length)
        return kind === 'quick' ? this.showStandings('quick', true, then) : then();
      const matches = days[d].map(([a, b]) => ({
        a,
        b,
        stage: { kind, match: ++no, matches: total },
        bestOf: this.bestOf,
      }));
      this.play(matches, () => {
        if (d + 1 >= days.length) return day(d + 1);
        this.showStandings(kind, false, () => this.write(true, () => day(d + 1)));
      });
    };
    day(0);
  }

  /** A knockout stage of seeded players (stageIndex 0 = the first), then the next one. */
  knockout(seeded: string[], stageIndex: number) {
    const kinds = bracketStages(bracketSize(seeded.length) * 2 ** stageIndex);
    const kind = kinds[stageIndex];
    if (stageIndex === 0) {
      // the whole bracket from the start: later stages are filled as winners come in
      this.bracket = kinds.map((k, i) => ({
        kind: k,
        matches: Array.from({ length: seeded.length / 2 ** (i + 1) }, () => ({
          a: null,
          b: null,
          winner: null,
        })),
      }));
      seedPairs(seeded).forEach(([a, b], i) => Object.assign(this.bracket[0].matches[i], { a, b }));
    }
    const stage = this.bracket[stageIndex];
    const bestOf = stageBestOf(this.bestOf, stageIndex, this.s.escalate);
    const matches: Match[] = stage.matches.map((x, i) => ({
      a: x.a!,
      b: x.b!,
      stage: { kind, match: i + 1, matches: stage.matches.length },
      bestOf,
    }));
    for (const m of matches) for (const p of [m.a, m.b]) this.reached.set(p, stageIndex + 1);
    this.showBracket(() =>
      this.play(matches, () => {
        const winners = stage.matches.map((x) => x.winner!);
        if (kind === 'final') {
          this.champion = winners[0];
          this.runnerUp =
            stage.matches[0].a === winners[0] ? stage.matches[0].b : stage.matches[0].a;
          this.reached.set(this.champion, stageIndex + 2);
          return this.showBracket(() => this.summary());
        }
        this.inGame = new Set(winners);
        // winners pair up in bracket order
        const next = this.bracket[stageIndex + 1];
        next.matches.forEach((x, i) =>
          Object.assign(x, { a: winners[2 * i], b: winners[2 * i + 1] }),
        );
        this.write(true, () => this.knockout(seeded, stageIndex + 1));
      }),
    );
  }

  /** Plays the matches one after the other, then `then`. */
  play(matches: Match[], then: () => void) {
    this.queue = [...matches];
    this.afterBlock = then;
    this.nextMatch();
  }

  nextMatch(): void {
    const m = this.queue.shift();
    if (!m) return this.afterBlock();
    const fighter = (pid: string): Fighter => ({
      pid,
      rounds: 0,
      streak: 0,
      score: this.scores.get(pid) || 0,
      left: this.pool.get(pid)?.length || 0,
    });
    const opener = Math.random() < 0.5 ? m.a : m.b;
    this.live = {
      m,
      f: { [m.a]: fighter(m.a), [m.b]: fighter(m.b) },
      round: 1,
      suddenDeath: false,
      opener,
      first: null,
      net: { [m.a]: 0, [m.b]: 0 },
      turn: null,
      turnN: 0,
    };
    this.phase = 'matchup';
    this.endsAt = Date.now() + MATCHUP_MS;
    this.broadcastMatch();
    this.ctx.moderate({
      kind: 'matchup',
      what: 'Gleich beginnt ein „Deine Mutter“-Roast-Battle zwischen zwei Spielern. Heize kurz an – ohne selbst einen Witz über eine Mutter zu machen.',
      facts: { links: this.pname(m.a), rechts: this.pname(m.b), runde: this.stageName(m.stage) },
      weight: 0.5,
      stale: () => this.phase !== 'matchup',
    });
    this.after(MATCHUP_MS, () => this.startRound());
  }

  stageName(s: StageInfo): string {
    return {
      quick: 'Quick Battle',
      qualifier: 'Qualifikation',
      quarter: 'Viertelfinale',
      semi: 'Halbfinale',
      final: 'Finale',
    }[s.kind];
  }

  // ------------------------------------------------------------------ views

  matchView(): MatchView {
    const L = this.live!;
    const f = (pid: string) => ({
      ...L.f[pid],
      score: this.scores.get(pid) || 0,
      left: this.pool.get(pid)?.length || 0,
    });
    return {
      stage: L.m.stage,
      a: f(L.m.a),
      b: f(L.m.b),
      round: L.round,
      bestOf: L.m.bestOf,
      suddenDeath: L.suddenDeath,
      turn: L.turn,
    };
  }

  /** Non-fighters who may react on the current joke (online players outside the match). */
  voters(): string[] {
    const L = this.live;
    if (!L) return [];
    return this.ctx.onlineParticipants().filter((p) => p !== L.m.a && p !== L.m.b);
  }

  /** Too few voters and no AI judge: the target rates the joke. */
  targetVotes(): boolean {
    return this.voters().length < 2 && !this.ctx.canAsk();
  }

  broadcastMatch() {
    const L = this.live!;
    const view = this.matchView();
    const key = `m${L.m.stage.kind}${L.m.stage.match}`;
    const base = { key, mode: this.s.mode };
    this.ctx.host(
      this.phase === 'matchup'
        ? { screen: 'matchup', endsAt: this.endsAt, ...base, ...view }
        : { screen: 'battle', ...base, ...view },
    );
    const t = L.turn;
    const voteOpen = !!t && t.state === 'vote';
    const voter = {
      role: 'voter' as const,
      a: L.m.a,
      b: L.m.b,
      voteOpen,
      turnN: t?.n ?? 0,
      attacker: t?.pid ?? null,
      endsAt: t?.endsAt ?? 0,
    };
    const head = { screen: 'battle' as const, ...base, round: L.round, bestOf: L.m.bestOf };
    this.ctx.allPlayers((pid) => {
      if (pid !== L.m.a && pid !== L.m.b)
        return { ...head, ...voter, voteOpen: voteOpen && t!.pid !== pid };
      const mine = !!t && t.pid === pid;
      const jokes = this.pool.get(pid) || [];
      return {
        ...head,
        role: 'fighter' as const,
        opponent: pid === L.m.a ? L.m.b : L.m.a,
        myTurn: mine,
        state: t?.state ?? null,
        endsAt: t?.endsAt ?? 0,
        jokes,
        transcribe: this.ctx.canTranscribe(),
        forced: mine && !jokes.length,
        text: mine ? t!.text : null,
        canVote: voteOpen && !mine && this.targetVotes(),
        turnN: t?.n ?? 0,
      };
    });
    this.ctx.audience({ ...head, ...voter });
  }

  // ------------------------------------------------------------------ the battle

  startRound() {
    const L = this.live!;
    this.phase = 'battle';
    L.first = null;
    this.startTurn(L.opener);
  }

  startTurn(pid: string) {
    const L = this.live!;
    const target = pid === L.m.a ? L.m.b : L.m.a;
    const now = Date.now();
    L.turn = {
      n: ++L.turnN,
      pid,
      target,
      state: 'pick',
      endsAt: now + PICK_MS,
      text: null,
      freestyle: false,
      deliverAt: 0,
      readMs: 0,
      fire: 0,
      boo: 0,
      roast: null,
      judged: false,
    };
    this.reacts = new Map();
    this.judge = null;
    const jokes = this.pool.get(pid) || [];
    // gone: a prepared joke is fired for them, without one the turn is empty
    if (!this.ctx.isOnline(pid))
      return jokes.length
        ? this.fire(jokes[Math.floor(Math.random() * jokes.length)])
        : this.endFreestyle(null);
    if (!jokes.length) return this.countdown();
    this.broadcastMatch();
    // too slow: a random joke of theirs
    this.after(PICK_MS, () => {
      const left = this.pool.get(pid) || [];
      if (left.length) this.fire(left[Math.floor(Math.random() * left.length)]);
      else this.countdown();
    });
  }

  /** Forced to freestyle: three seconds to get ready. */
  countdown() {
    const t = this.live!.turn!;
    t.state = 'countdown';
    t.endsAt = Date.now() + COUNTDOWN_MS;
    this.broadcastMatch();
    this.after(COUNTDOWN_MS, () => this.freestyle());
  }

  onPlayer(pid: string, msg: MutterPlayerMsg) {
    if (!msg || typeof msg !== 'object') return;
    if (this.phase === 'write') {
      if (msg.a === 'write') return this.addJoke(pid, msg.text);
      if (msg.a === 'remove') return this.removeJoke(pid, msg.id);
      if (msg.a === 'shuffle' && this.inGame.has(pid)) {
        this.shown.set(pid, this.suggest(this.shown.get(pid)));
        return this.broadcastWrite();
      }
      return;
    }
    if (msg.a === 'react') return this.react(pid, msg.kind, false);
    const t = this.live?.turn;
    if (this.phase !== 'battle' || !t || t.pid !== pid) return;
    if (msg.a === 'pick' && t.state === 'pick') {
      const joke = this.pool.get(pid)?.find((j) => j.id === Number(msg.id));
      if (joke) this.fire(joke);
    } else if (msg.a === 'freestyle' && (t.state === 'pick' || t.state === 'countdown')) {
      this.freestyle();
    } else if (msg.a === 'mic' && t.state === 'freestyle') {
      if (typeof msg.pcm === 'string' && msg.pcm.length <= MAX_PCM_B64)
        this.session?.push(Buffer.from(msg.pcm, 'base64'));
    } else if (msg.a === 'stop' && t.state === 'freestyle') {
      this.stopFreestyle();
    }
  }

  onAudience(pid: string, msg: MutterPlayerMsg) {
    if (msg?.a === 'react') this.react(pid, msg.kind, true);
  }

  /** A prepared joke: the words pop in on the TV while the voice reads it. */
  fire(joke: Joke) {
    const L = this.live!;
    const t = L.turn!;
    const jokes = this.pool.get(t.pid) || [];
    jokes.splice(jokes.indexOf(joke), 1);
    const audio = this.voice ? (this.ready.get(joke.id) ?? null) : null;
    const now = Date.now();
    t.text = joke.text;
    t.state = 'deliver';
    t.deliverAt = now + 400;
    t.readMs = audio
      ? wavDurationMs(audio) || mp3DurationMs(audio) || readMsOf(joke.text)
      : readMsOf(joke.text);
    t.endsAt = t.deliverAt + t.readMs;
    this.startJudge();
    this.broadcastMatch();
    if (audio) this.ctx.hostEvent({ e: 'read', audio: audio.toString('base64'), n: t.n });
    this.after(t.endsAt - now + 300, () => this.vote());
  }

  /** Freestyle: the phone streams the mic, the transcript appears on the TV live. */
  freestyle() {
    const t = this.live!.turn!;
    t.state = 'freestyle';
    t.freestyle = true;
    t.text = null;
    t.endsAt = Date.now() + FREESTYLE_MS;
    const n = t.n;
    this.session = this.ctx.transcribe(
      {
        onText: (text) => {
          if (this.live?.turn?.n !== n || t.state !== 'freestyle') return;
          t.text = playerText(text, 240, this.ctx.sfw) || null;
          this.broadcastMatch();
        },
        onEnd: (text) => {
          if (this.live?.turn?.n === n && t.state === 'freestyle') this.endFreestyle(text);
        },
      },
      { language: 'de' },
    );
    this.broadcastMatch();
    this.after(FREESTYLE_MS, () => this.stopFreestyle());
  }

  stopFreestyle() {
    const t = this.live?.turn;
    if (!t || t.state !== 'freestyle') return;
    if (!this.session) return this.endFreestyle(null);
    const n = t.n;
    this.session.stop();
    // the transcription doesn't answer: go on with what is there
    this.after(FREESTYLE_FINISH_MS, () => {
      if (this.live?.turn?.n === n && t.state === 'freestyle') this.endFreestyle(t.text);
    });
  }

  endFreestyle(text: string | null) {
    const t = this.live!.turn!;
    this.session = null;
    t.freestyle = true;
    t.text = text ? playerText(text, 240, this.ctx.sfw) || null : null;
    this.startJudge();
    this.vote();
  }

  /** Too few voters: the AI judge rates the joke (from the delivery on, so it's ready in time). */
  startJudge() {
    const t = this.live!.turn!;
    if (this.voters().length >= 2 || !this.ctx.canAsk() || !t.text) return;
    const L = this.live!;
    const before = this.fired.filter((f) => f.n === t.n - 1 && f.pid === t.target)[0];
    this.judge = this.ctx
      .ask({
        system: JUDGE_SYSTEM,
        user: [
          `Witz von ${this.pname(t.pid)} gegen ${this.pname(t.target)}: „${t.text}“`,
          before?.text ? `Der Witz davor (vom Gegner): „${before.text}“` : '',
          `Runde ${L.round} von ${L.m.bestOf}.`,
        ]
          .filter(Boolean)
          .join('\n'),
        kind: 'judge',
      })
      .then(parseRating);
  }

  vote() {
    const t = this.live!.turn!;
    t.state = 'vote';
    t.endsAt = Date.now() + this.s.voteTime * 1000;
    this.broadcastMatch();
    this.after(this.s.voteTime * 1000 + 200, () => this.endVote());
  }

  react(pid: string, kind: unknown, audience: boolean) {
    const L = this.live;
    const t = L?.turn;
    if (this.phase !== 'battle' || !t || t.state !== 'vote' || (kind !== 'fire' && kind !== 'boo'))
      return;
    if (pid === t.pid) return;
    // fighters only rate each other when nobody else can
    if (!audience && (pid === L!.m.a || pid === L!.m.b) && !this.targetVotes()) return;
    const r = this.reacts.get(pid) || { fire: 0, boo: 0 };
    if (kind === 'fire' ? r.fire >= MAX_FIRE : r.boo >= MAX_BOO) return;
    if (kind === 'fire') r.fire++;
    else r.boo++;
    this.reacts.set(pid, r);
    if (kind === 'fire') t.fire++;
    else t.boo++;
    this.ctx.hostEvent({ e: 'react', kind, n: t.n });
    this.ctx.playerEvent(pid, { e: 'reacted', fire: r.fire, boo: r.boo, n: t.n });
  }

  async endVote() {
    const L = this.live!;
    const t = L.turn!;
    if (t.state !== 'vote') return;
    t.state = 'done';
    let voters = Math.max(1, this.reacts.size, this.voters().length);
    if (this.judge) {
      const n = t.n;
      const rating = await Promise.race([
        this.judge,
        new Promise<null>((r) => setTimeout(() => r(null), JUDGE_WAIT_MS)),
      ]);
      if (this.ctx.disposed || this.live?.turn?.n !== n) return;
      if (rating !== null) {
        const j = judgeVotes(rating);
        t.fire += j.fire;
        t.boo += j.boo;
        t.judged = true;
        voters = Math.max(1, this.reacts.size) + j.voters;
      }
    }
    const net = t.fire - t.boo;
    t.roast = roastLevel(t.fire, t.boo, voters);
    this.addScore(t.pid, net);
    L.net[t.pid] += net;
    if (t.fire) this.ctx.stat(t.pid, 'fire', t.fire);
    if (t.roast === 3) this.ctx.unlock(t.pid, 'mama_bombe');
    this.fired.push({
      n: t.n,
      pid: t.pid,
      target: t.target,
      text: t.text,
      freestyle: t.freestyle,
      net,
    });
    this.broadcastMatch();
    if (!L.first) {
      L.first = { pid: t.pid, net, freestyle: t.freestyle };
      this.after(ROAST_MS, () => this.startTurn(t.target));
    } else this.after(ROAST_MS, () => this.endRound({ pid: t.pid, net, freestyle: t.freestyle }));
  }

  /** Both have told their joke: the round goes to more net 🔥 (a tie counts for nobody). */
  endRound(second: { pid: string; net: number; freestyle: boolean }) {
    const L = this.live!;
    const first = L.first!;
    const winner = roundWinner(first, second);
    let hype = 0;
    let streak = 0;
    if (winner) {
      const loser = winner === L.m.a ? L.m.b : L.m.a;
      const w = L.f[winner];
      w.rounds++;
      w.streak++;
      L.f[loser].streak = 0;
      streak = w.streak;
      hype = hypeFor(w.streak);
      if (hype) this.addScore(winner, hype);
      if (w.streak >= 3) this.ctx.unlock(winner, 'hype');
      if ((winner === first.pid ? first : second).freestyle) this.ctx.unlock(winner, 'freestyler');
    } else {
      L.f[L.m.a].streak = 0;
      L.f[L.m.b].streak = 0;
    }
    this.ctx.hostEvent({ e: 'round', winner, hype, streak });
    L.turn = null;
    // the other one opens the next round
    L.opener = L.opener === L.m.a ? L.m.b : L.m.a;
    const a = L.f[L.m.a];
    const b = L.f[L.m.b];
    if (winner && (L.suddenDeath || L.f[winner].rounds >= roundsToWin(L.m.bestOf)))
      return this.after(ROUND_MS, () => this.endMatch(winner));
    if (!L.suddenDeath && L.round >= L.m.bestOf) {
      // all rounds played without a winner (ties): more rounds, then more 🔥 in the battle
      let mw = a.rounds === b.rounds ? null : a.rounds > b.rounds ? a.pid : b.pid;
      if (!mw && L.net[a.pid] !== L.net[b.pid]) mw = L.net[a.pid] > L.net[b.pid] ? a.pid : b.pid;
      if (mw) return this.after(ROUND_MS, () => this.endMatch(mw));
      // still a tie: sudden death – the next round someone wins decides
      L.suddenDeath = true;
    }
    L.round++;
    this.broadcastMatch();
    this.after(ROUND_MS, () => this.startRound());
  }

  endMatch(winner: string) {
    const L = this.live!;
    const loser = winner === L.m.a ? L.m.b : L.m.a;
    this.phase = 'matchResult';
    this.ctx.stat(winner, 'matchesWon');
    const slot = this.bracket
      .find((s) => s.kind === L.m.stage.kind)
      ?.matches.find((x) => (x.a === L.m.a && x.b === L.m.b) || (x.a === L.m.b && x.b === L.m.a));
    if (slot) slot.winner = winner;
    const view = this.matchView();
    this.ctx.host({
      screen: 'matchResult',
      key: `r${L.m.stage.kind}${L.m.stage.match}`,
      mode: this.s.mode,
      winner,
      loser,
      a: view.a,
      b: view.b,
      stage: L.m.stage,
    });
    this.waitViews();
    this.ctx.moderate({
      kind: 'match',
      what: `${this.pname(winner)} hat das Roast-Battle gegen ${this.pname(loser)} gewonnen. Kommentiere kurz.`,
      facts: {
        sieger: this.pname(winner),
        verlierer: this.pname(loser),
        runden: `${L.f[winner].rounds}:${L.f[loser].rounds}`,
      },
      weight: 0.7,
      stale: () => this.phase !== 'matchResult',
    });
    this.live = null;
    this.after(RESULT_MS, () => this.nextMatch());
  }

  /** Phones between the matches: who's up next. */
  waitViews() {
    const n = this.queue[0];
    const next = n ? { a: n.a, b: n.b } : null;
    this.ctx.allPlayers(() => ({
      screen: 'wait',
      key: `x${this.fired.length}`,
      mode: this.s.mode,
      next,
    }));
    this.ctx.audience({ screen: 'wait', key: `x${this.fired.length}`, mode: this.s.mode, next });
  }

  showStandings(title: 'quick' | 'qualifier', last: boolean, then: () => void) {
    this.phase = 'standings';
    const standings = this.standings();
    const key = `s${this.fired.length}${title}`;
    this.ctx.host({ screen: 'standings', key, mode: this.s.mode, standings, last, title });
    const by = new Map(standings.map((r) => [r.pid, r]));
    this.ctx.allPlayers((pid) => ({
      screen: 'standings',
      key,
      mode: this.s.mode,
      rank: by.get(pid)?.rank,
      score: by.get(pid)?.score,
      players: standings.length,
    }));
    this.ctx.audience({ screen: 'wait', key, mode: this.s.mode, next: null });
    this.after(STANDINGS_MS, then);
  }

  showBracket(then: () => void) {
    this.phase = 'bracket';
    const key = `b${this.fired.length}${this.champion ? 'x' : ''}`;
    this.ctx.host({ screen: 'bracket', key, mode: this.s.mode, stages: this.bracket });
    this.queue = [];
    this.waitViews();
    this.after(BRACKET_MS, then);
  }

  // ------------------------------------------------------------------ the end

  highlights(): { best: JokeHighlight | null; worst: JokeHighlight | null } {
    const real = this.fired.filter((f) => f.text || f.freestyle);
    if (!real.length) return { best: null, worst: null };
    const sorted = [...real].sort((x, y) => y.net - x.net);
    const strip = ({ n: _n, ...h }: Fired): JokeHighlight => h;
    return {
      best: strip(sorted[0]),
      worst: sorted.length > 1 ? strip(sorted[sorted.length - 1]) : null,
    };
  }

  summary() {
    this.phase = 'summary';
    const { best, worst } = this.highlights();
    this.ctx.host({ screen: 'summary', key: 'summary', mode: this.s.mode, best, worst });
    this.ctx.allPlayers(() => ({ screen: 'wait', key: 'summary', mode: this.s.mode, next: null }));
    this.ctx.audience({ screen: 'wait', key: 'summary', mode: this.s.mode, next: null });
    const said = (h: JokeHighlight | null) =>
      h
        ? {
            von: this.pname(h.pid),
            gegen: this.pname(h.target),
            witz: h.text ?? '(Freestyle, nicht mitgeschrieben)',
            punkte: h.net,
          }
        : undefined;
    this.ctx.moderate({
      kind: 'summary',
      what: 'Das Deine-Mutter-Battle ist vorbei. Fasse in zwei, drei Sätzen zusammen: den besten Witz des Abends (zitiere ihn kurz) und den schlechtesten (liebevoll gemein).',
      facts: { besterWitz: said(best), schlechtesterWitz: said(worst) },
      weight: 1,
    });
    this.after(SUMMARY_MS, () => this.finish());
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    const standings = this.standings();
    let ranking: { id: string; score: number; rank: number }[];
    if (this.s.mode === 'tournament' && this.champion) {
      // the further they came the better; the same stage: by score
      const sorted = [...standings].sort(
        (x, y) =>
          (this.reached.get(y.pid) ?? -1) - (this.reached.get(x.pid) ?? -1) ||
          (y.pid === this.runnerUp ? 1 : 0) - (x.pid === this.runnerUp ? 1 : 0) ||
          y.score - x.score,
      );
      ranking = sorted.map((r, i) => ({ id: r.pid, score: r.score, rank: i + 1 }));
      // knocked out in the same stage with the same score share a place
      for (let i = 1; i < ranking.length; i++) {
        const [p, c] = [sorted[i - 1], sorted[i]];
        if (i > 1 && this.reached.get(p.pid) === this.reached.get(c.pid) && p.score === c.score)
          ranking[i].rank = ranking[i - 1].rank;
      }
    } else ranking = standings.map((r) => ({ id: r.pid, score: r.score, rank: r.rank }));
    for (const r of ranking)
      if (r.rank === 1 && (this.champion || r.score > 0)) ctx.unlock(r.id, 'mutterficker');
    ctx.save();
    ctx.finish(ranking);
  }

  override onHost(msg: HostMsg<MutterTypes>) {
    if ((msg as { a?: unknown }).a !== 'next') return;
    // "Weiter" while somebody freestyles ends the freestyle, otherwise the pending step
    if (this.live?.turn?.state === 'freestyle') return this.stopFreestyle();
    this.skip();
  }

  onJoin() {
    // the jokes and the schedule are made – late joiners watch and react
    return false;
  }

  report() {
    return null;
  }
}

/** The lobby settings. */
export function mutterSchema(deps: Pick<Deps, 'moderator' | 'i18n' | 'config'>): SchemaField[] {
  const t = deps.i18n.t;
  const sets = loadStarterSets(deps.config.mutterDir);
  const opts = (vals: number[], k: string) =>
    vals.map((v) => ({ value: String(v), label: t(`mutter.settings.${k}N`, { n: v }) }));
  return [
    {
      key: 'mode',
      type: 'select',
      default: 'tournament',
      options: (['tournament', 'quick'] as const).map((v) => ({
        value: v,
        label: t(`mutter.mode.${v}`),
        desc: t(`mutter.mode.${v}Desc`),
      })),
    },
    { key: 'bestOf', type: 'select', default: '3', options: opts([3, 5, 7, 9], 'bestOf') },
    { key: 'escalate', type: 'bool', default: false },
    { key: 'writeTime', type: 'number', min: 60, max: 600, step: 30, default: 180, unit: 's' },
    { key: 'topUpTime', type: 'number', min: 0, max: 180, step: 15, default: 60, unit: 's' },
    { key: 'voteTime', type: 'number', min: 3, max: 5, step: 1, default: 4, unit: 's' },
    deps.moderator?.tts
      ? { key: 'voice', type: 'bool', default: true }
      : { key: 'voiceInfo', type: 'info', icon: '🔇', text: t('mutter.settings.noVoice') },
    ...(deps.moderator?.stt
      ? []
      : [
          {
            key: 'freestyleInfo',
            type: 'info' as const,
            icon: '🎤',
            text: t('mutter.settings.noTranscribe'),
          },
        ]),
    setsField(sets, { field: 'starters' }),
  ];
}

const mutter: GameDef<MutterSettings, MutterTypes> = {
  id: 'mutter',
  beta: true,
  // right after Pointen Duell
  order: 115,
  demo: {
    mode: 'tournament',
    bestOf: '3',
    escalate: false,
    writeTime: 60,
    topUpTime: 0,
    voteTime: 3,
  },
  moderator: {
    talk: 0.5,
    about:
      'Deine Mutter Battle: Roast-Battles eins gegen eins. Zwei Spieler feuern abwechselnd „Deine Mutter …“-Witze aufeinander ab (vorbereitet oder als Freestyle ins Handy gesprochen), das Publikum wirft Flammen und Tomaten. Die Witze gehen gegen niemanden im Raum – es ist ein Spiel.',
  },
  contentDirs: (config) => [BUILTIN_DIR, config.mutterDir],
  icon: '👵',
  minPlayers: 2,
  maxPlayers: 12,
  audience: true,
  pausable: true,
  achievements: [
    { id: 'mutterficker', icon: '👵', nsfw: true },
    { id: 'mama_bombe', icon: '💥' },
    { id: 'hype', icon: '🔥' },
    { id: 'freestyler', icon: '🎤' },
  ],
  stats: ['matchesWon', 'fire', 'jokes'],

  async settingsSchema(deps) {
    return mutterSchema(deps);
  },

  create(ctx, settings) {
    return new MutterBattle(ctx, settings);
  },
};
export default mutter;
