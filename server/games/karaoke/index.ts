import { locale } from '../../i18n.ts';
import { shuffle } from '../../util.ts';
import { RoundGame } from '../base.ts';
import { gameError, freshFirst, setOption } from '../../content.ts';
import { BUILTIN_DIR, loadSongSets, audioUrl, type KaraokeSong } from './library.ts';
import { linesBetween, pickWindow, splitForDuet } from './ultrastar.ts';
import { TOLERANCE, bestOffset, cleanFrames, duetRounds, rateLine, scoreTrack } from './scoring.ts';
import type { GameDef, HostMsg } from '../../types.ts';
import type { SchemaField } from '../../../shared/protocol.ts';
import type {
  KaraokeHostView,
  KaraokePlayerView,
  KaraokeSettings,
  KaraokeTypes,
  KLine,
  KSong,
  PitchFrames,
  Singer,
  TurnResult,
} from '../../../shared/games/karaoke.ts';

const INTRO_MS = 12_000;
/** time to get the microphone ready */
const READY_MS = 35_000;
const READY_AUDIENCE_MS = 10_000;
/** countdown before the music starts (the TV preloads the song during "ready") */
const START_DELAY_MS = 2_500;
/** music before the first line */
const LEAD_IN_MS = 3_000;
const TAIL_MS = 2_000;
const RATE_MS = 20_000;
const RESULT_MS = 9_000;
/** a line is judged this long after it ended (frames arrive late, latency) */
const LINE_GRACE_MS = 900;
const TICK_MS = 400;
/** duet: points for lines both partners sang well */
const HARMONY_POINTS = 1_000;

interface Turn {
  round: number;
  singers: { pid: string; part: number }[];
  sitOut: string | null;
}

interface SingerState extends Singer {
  frames: PitchFrames;
  offset: number;
  /** lines already judged (live feedback) */
  judged: number;
  score: number;
}

class Karaoke extends RoundGame<KaraokeTypes, KaraokeSettings> {
  pool: KaraokeSong[];
  deck: KaraokeSong[] = [];
  plan: Turn[] = [];
  turnNo = 0;
  turn: Turn | null = null;
  song: KaraokeSong | null = null;
  ksong: KSong | null = null;
  /** lines per part for this turn */
  parts: KLine[][] = [];
  singers = new Map<string, SingerState>();
  startAt = 0;
  readyEndsAt = 0;
  rateEndsAt = 0;
  votes = new Map<string, number>();
  results: TurnResult[] = [];
  played: string[] = [];
  stopTick: (() => void) | null = null;

  constructor(ctx: Karaoke['ctx'], s: KaraokeSettings) {
    super(ctx, s);
    if (s.mode === 'battle') this.s.judge = 'pitch';
    const sets = loadSongSets(ctx.config.karaokeDir).filter((x) => s.sets.includes(x.id));
    const seen = new Set<string>();
    this.pool = sets.flatMap((x) => x.songs).filter((x) => !seen.has(x.key) && seen.add(x.key));
    if (!this.pool.length) throw gameError('karaoke.errors.noSongs');
    if (s.mode === 'duet' && ctx.participants().length < 2) throw gameError('karaoke.errors.duet');
  }

  // ------------------------------------------------------------------- setup

  makePlan(): Turn[] {
    const pids = shuffle(this.ctx.participants());
    const plan: Turn[] = [];
    if (this.s.mode === 'duet') {
      duetRounds(pids, this.s.rounds).forEach((r, i) => {
        for (const [a, b] of r.pairs)
          plan.push({
            round: i + 1,
            singers: [
              { pid: a, part: 0 },
              { pid: b, part: 1 },
            ],
            sitOut: r.sitOut,
          });
      });
    } else if (this.s.mode === 'battle') {
      for (let r = 1; r <= this.s.rounds; r++)
        plan.push({
          round: r,
          singers: shuffle(pids).map((pid, i) => ({ pid, part: i % 2 })),
          sitOut: null,
        });
    } else {
      for (let r = 1; r <= this.s.rounds; r++)
        for (const pid of shuffle(pids))
          plan.push({ round: r, singers: [{ pid, part: 0 }], sitOut: null });
    }
    return plan;
  }

  drawSong(): KaraokeSong {
    if (!this.deck.length) {
      this.deck = freshFirst(this.pool, this.ctx.content());
    }
    // duets prefer real duet songs
    if (this.s.mode === 'duet') {
      const i = this.deck.findIndex((x) => x.parts.length > 1);
      if (i > 0 && Math.random() < 0.6) return this.deck.splice(i, 1)[0];
    }
    return this.deck.shift()!;
  }

  override start() {
    this.initScores();
    this.plan = this.makePlan();
    this.phase = 'intro';
    const view = {
      screen: 'intro' as const,
      key: 'intro',
      mode: this.s.mode,
      judge: this.s.judge,
      endsAt: Date.now() + INTRO_MS,
    };
    this.ctx.host(view);
    this.ctx.allPlayers(() => view);
    this.ctx.audience(view);
    this.after(INTRO_MS, () => this.nextTurn());
  }

  // ------------------------------------------------------------------- turns

  nextTurn(): void {
    this.stopTick?.();
    const turn = this.plan.shift();
    if (!turn) return this.finish();
    turn.singers = turn.singers.filter((x) => this.ctx.isOnline(x.pid));
    if (!turn.singers.length) return this.nextTurn();
    if (this.s.mode === 'duet' && turn.singers.length === 1) turn.singers[0].part = 0;
    this.turn = turn;
    this.turnNo++;
    const song = this.drawSong();
    this.song = song;
    this.played.push(song.key);
    const win = pickWindow(song, this.s.length);
    let parts = linesBetween(song.parts, win.from, win.to).filter((p) => p.length);
    const duet = turn.singers.some((x) => x.part === 1);
    if (duet && parts.length < 2) parts = splitForDuet(parts[0]);
    if (!duet) parts = parts.slice(0, this.s.mode === 'battle' ? 2 : 1);
    if (this.s.mode === 'battle' && parts.length < 2) for (const x of turn.singers) x.part = 0;
    this.parts = parts;
    const from = Math.max(song.start, win.from - LEAD_IN_MS);
    const to = Math.min(song.end ?? Infinity, win.to + TAIL_MS);
    this.ksong = { title: song.title, artist: song.artist, audio: audioUrl(song), from, to };
    this.singers = new Map(
      turn.singers.map((x) => [
        x.pid,
        { ...x, ready: false, mic: false, frames: [], offset: 0, judged: 0, score: 0 },
      ]),
    );
    this.votes.clear();
    this.results = [];
    this.phase = 'ready';
    const ms = this.s.judge === 'audience' ? READY_AUDIENCE_MS : READY_MS;
    this.readyEndsAt = Date.now() + ms;
    this.pushViews();
    this.after(ms, () => this.sing());
    const turnNo = this.turnNo;
    this.ctx.moderate({
      kind: 'turn',
      what: `Gleich wird gesungen: „${song.title}“ von ${song.artist}. Kündige kurz an, wer ans Mikro muss.`,
      facts: { saenger: turn.singers.map((x) => this.pname(x.pid)), modus: this.s.mode },
      weight: 0.5,
      stale: () => this.turnNo !== turnNo || this.phase !== 'ready',
    });
  }

  onReady(pid: string, mic: boolean) {
    const st = this.singers.get(pid);
    if (this.phase !== 'ready' || !st) return;
    st.ready = true;
    st.mic = !!mic && this.s.judge !== 'audience';
    this.ctx.hostEvent({ e: 'ready', pid });
    this.pushViews();
    if ([...this.singers.values()].every((x) => x.ready)) this.after(1_200, () => this.sing());
  }

  sing() {
    this.phase = 'sing';
    this.startAt = Date.now() + START_DELAY_MS;
    this.pushViews();
    const dur = this.ksong!.to - this.ksong!.from;
    this.tick();
    this.after(START_DELAY_MS + dur + 500, () => this.endSing());
  }

  /** song ms right now */
  songNow() {
    return this.ksong!.from + (Date.now() - this.startAt);
  }

  /** Live feedback: judges finished lines ("Perfekt!") and refines the latency estimate. */
  tick() {
    this.stopTick = this.ctx.timer(TICK_MS, () => {
      if (this.phase !== 'sing') return;
      this.judgeLines(this.songNow() - LINE_GRACE_MS);
      this.tick();
    });
  }

  /** Judges the lines that ended before `until` (song ms) – for every latency the singer may have. */
  judgeLines(until: number) {
    const tol = TOLERANCE[this.s.difficulty];
    for (const st of this.singers.values()) {
      if (!st.mic) continue;
      const lines = this.parts[st.part] || [];
      if (st.judged >= lines.length || lines[st.judged].e + st.offset > until) continue;
      // calibrate on what is surely complete, then judge with the singer's delay
      st.offset = bestOffset(lines, st.frames, tol, until - 600);
      const done = until - Math.max(0, st.offset);
      let n = st.judged;
      while (n < lines.length && lines[n].e <= done) n++;
      if (n === st.judged) continue;
      const sc = scoreTrack(lines, st.frames, tol, st.offset, done);
      for (let i = st.judged; i < n; i++) {
        const frac = sc.lines[i];
        if (frac == null) continue;
        const rating = rateLine(frac);
        this.ctx.hostEvent({ e: 'line', pid: st.pid, rating, score: sc.total });
        this.ctx.playerEvent(st.pid, { e: 'line', rating, score: sc.total });
        if (rating === 'perfect') this.ctx.stat(st.pid, 'perfectLines');
      }
      st.judged = n;
      st.score = sc.total;
    }
  }

  onPitch(pid: string, raw: unknown) {
    const st = this.singers.get(pid);
    if (this.phase !== 'sing' || !st?.mic) return;
    const last = st.frames.length ? st.frames[st.frames.length - 2] : -Infinity;
    const f = cleanFrames(raw, last, this.ksong!.to + 2_000);
    if (!f.length) return;
    // a whole song at 40 fps is ~10 000 pairs; more is junk
    if (st.frames.length > 60_000) return;
    st.frames.push(...f);
    this.ctx.hostEvent({ e: 'pitch', pid, f });
  }

  endSing() {
    this.stopTick?.();
    const tol = TOLERANCE[this.s.difficulty];
    for (const st of this.singers.values()) {
      if (!st.mic) continue;
      const lines = this.parts[st.part] || [];
      st.offset = bestOffset(lines, st.frames, tol);
      st.score = scoreTrack(lines, st.frames, tol, st.offset).total;
    }
    if (this.s.judge !== 'pitch' && this.raters().length) {
      this.phase = 'rate';
      this.rateEndsAt = Date.now() + RATE_MS;
      this.pushViews();
      this.after(RATE_MS, () => this.showResults());
    } else this.showResults();
  }

  /** Everybody who is not singing rates (players and audience); the duet jury chair counts double. */
  raters(): string[] {
    return [...this.ctx.participants(), ...this.ctx.audienceMembers()].filter(
      (pid) => !this.singers.has(pid) && this.ctx.isOnline(pid),
    );
  }

  onRate(pid: string, stars: unknown) {
    const n = Math.round(Number(stars));
    if (this.phase !== 'rate' || !(n >= 1 && n <= 5) || !this.raters().includes(pid)) return;
    this.votes.set(pid, n);
    this.pushViews();
    if (this.raters().every((r) => this.votes.has(r))) this.after(1_500, () => this.showResults());
  }

  /** average stars (jury chair counts double), null without votes */
  stars(): number | null {
    let sum = 0;
    let w = 0;
    for (const [pid, n] of this.votes) {
      const k = pid === this.turn?.sitOut ? 2 : 1;
      sum += n * k;
      w += k;
    }
    return w ? Math.round((sum / w) * 10) / 10 : null;
  }

  /** duet: share of the lines sung together where both did well → up to 1 000 points */
  harmony(): number {
    const [a, b] = [...this.singers.values()];
    if (!a?.mic || !b?.mic || a.part === b.part) return 0;
    const tol = TOLERANCE[this.s.difficulty];
    const la = scoreTrack(this.parts[a.part], a.frames, tol, a.offset).lines;
    const lb = scoreTrack(this.parts[b.part], b.frames, tol, b.offset).lines;
    // lines both sing at the same time
    let both = 0;
    let good = 0;
    this.parts[a.part].forEach((l, i) => {
      const j = this.parts[b.part].findIndex((x) => Math.abs(x.t - l.t) < 50);
      if (j < 0) return;
      both++;
      if ((la[i] ?? 0) >= 0.6 && (lb[j] ?? 0) >= 0.6) good++;
    });
    // alternating lines: harmony = both sang their own lines well
    if (!both) return Math.round((HARMONY_POINTS * Math.min(a.score, b.score)) / 10_000);
    return Math.round((HARMONY_POINTS * good) / both);
  }

  showResults() {
    this.phase = 'result';
    const stars = this.s.judge === 'pitch' ? null : this.stars();
    const pts = (pitch: number | null) => {
      const parts: number[] = [];
      if (pitch != null) parts.push(pitch);
      if (stars != null) parts.push(Math.round((stars / 5) * 10_000));
      return parts.length ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length) : 0;
    };
    const singers = [...this.singers.values()];
    if (this.s.mode === 'duet' && singers.length === 2) {
      const scored = singers.filter((x) => x.mic);
      const pitch =
        scored.length && this.s.judge !== 'audience'
          ? Math.min(
              10_000,
              Math.round(scored.reduce((a, x) => a + x.score, 0) / 2) + this.harmony(),
            )
          : null;
      const points = pts(pitch);
      this.results = singers.map((x) => ({
        pid: x.pid,
        part: x.part,
        pitch: x.mic ? x.score : null,
        stars,
        points,
      }));
      if (this.harmony() >= HARMONY_POINTS * 0.8)
        for (const x of singers) this.ctx.unlock(x.pid, 'harmony');
    } else {
      this.results = singers.map((x) => {
        const pitch = x.mic && this.s.judge !== 'audience' ? x.score : null;
        return { pid: x.pid, part: x.part, pitch, stars, points: pts(pitch) };
      });
    }
    for (const r of this.results) {
      this.addScore(r.pid, r.points);
      this.ctx.stat(r.pid, 'sung');
      if ((r.pitch ?? 0) >= 9_000) this.ctx.unlock(r.pid, 'superstar');
    }
    if (this.votes.size >= 2 && [...this.votes.values()].every((n) => n === 5))
      for (const r of this.results) this.ctx.unlock(r.pid, 'ovation');
    this.pushViews();
    this.after(RESULT_MS, () => this.nextTurn());
    const turnNo = this.turnNo;
    this.ctx.moderate({
      kind: 'result',
      what: 'Die Wertung des Auftritts steht. Kommentiere kurz, wie gut (oder schief) gesungen wurde.',
      facts: {
        song: this.ksong ? `${this.ksong.artist} – ${this.ksong.title}` : undefined,
        saenger: this.results.map((r) => ({
          name: this.pname(r.pid),
          treffsicherheitProzent: r.pitch == null ? undefined : Math.round(r.pitch / 100),
          sterne: r.stars ?? undefined,
          punkte: r.points,
        })),
      },
      weight: 0.9,
      stale: () => this.turnNo !== turnNo || this.phase !== 'result',
    });
  }

  finish() {
    this.phase = 'done';
    this.stopTick?.();
    this.ctx.content().markUsed(this.played);
    this.ctx.save();
    this.ctx.finish(
      this.standings().map((r) => ({
        id: r.pid,
        score: r.score,
        label: r.score.toLocaleString(locale()),
      })),
    );
  }

  // ------------------------------------------------------------------- views

  info() {
    const t = this.turn!;
    return {
      key: `t${this.turnNo}-${this.phase}`,
      turn: this.turnNo,
      turns: this.turnNo + this.plan.length,
      mode: this.s.mode,
      judge: this.s.judge,
      song: this.ksong!,
      singers: [...this.singers.values()].map(({ pid, part, ready, mic }) => ({
        pid,
        part,
        ready,
        mic,
      })),
      round: t.round,
    };
  }

  hostView(): KaraokeHostView {
    const info = this.info();
    switch (this.phase) {
      case 'ready':
        return { ...info, screen: 'ready', endsAt: this.readyEndsAt, sitOut: this.turn!.sitOut };
      case 'sing':
        return {
          ...info,
          screen: 'sing',
          startAt: this.startAt,
          parts: this.parts,
          vocals: this.s.vocals / 100,
        };
      case 'rate':
        return {
          ...info,
          screen: 'rate',
          endsAt: this.rateEndsAt,
          voted: this.votes.size,
          voters: this.raters().length,
        };
      default:
        return {
          ...info,
          screen: 'result',
          results: this.results,
          scores: this.standings(),
          last: !this.plan.length,
        };
    }
  }

  playerView(pid: string): KaraokePlayerView {
    const info = this.info();
    const st = this.singers.get(pid);
    switch (this.phase) {
      case 'ready':
        return st
          ? {
              ...info,
              screen: 'ready',
              role: 'singer',
              part: st.part,
              ready: st.ready,
              usesMic: this.s.judge !== 'audience',
            }
          : { ...info, screen: 'ready', role: 'wait', sitOut: pid === this.turn!.sitOut };
      case 'sing':
        return st
          ? {
              ...info,
              screen: 'sing',
              role: 'singer',
              part: st.part,
              startAt: this.startAt,
              lines: this.parts[st.part] || [],
              mic: st.mic,
              difficulty: this.s.difficulty,
            }
          : { ...info, screen: 'sing', role: 'listen' };
      case 'rate':
        return st || !this.raters().includes(pid)
          ? { ...info, screen: 'rate', role: 'wait', endsAt: this.rateEndsAt }
          : {
              ...info,
              screen: 'rate',
              role: 'rater',
              endsAt: this.rateEndsAt,
              stars: this.votes.get(pid) ?? null,
              weight: pid === this.turn!.sitOut ? 2 : 1,
            };
      default: {
        const mine = this.results.find((r) => r.pid === pid);
        return {
          ...info,
          screen: 'result',
          results: this.results,
          scores: this.standings(),
          last: !this.plan.length,
          mine: mine ? mine.points : null,
        };
      }
    }
  }

  pushViews() {
    this.ctx.host(this.hostView());
    this.ctx.allPlayers((pid) => this.playerView(pid));
    // audience phones share one view: rate with their own (unknown) vote
    const any =
      this.phase === 'rate'
        ? {
            ...this.info(),
            screen: 'rate' as const,
            role: 'rater' as const,
            endsAt: this.rateEndsAt,
            stars: null,
            weight: 1,
          }
        : this.playerView('');
    this.ctx.audience(any);
  }

  // ---------------------------------------------------------------- plumbing

  onPlayer(pid: string, msg: KaraokeTypes['playerMsg']) {
    if (msg.a === 'ready') return this.onReady(pid, msg.mic);
    if (msg.a === 'pitch') return this.onPitch(pid, msg.f);
    if (msg.a === 'rate') return this.onRate(pid, msg.stars);
    return undefined;
  }

  onAudience(pid: string, msg: KaraokeTypes['playerMsg']) {
    if (msg.a === 'rate') this.onRate(pid, msg.stars);
  }

  override onHost(msg: HostMsg<KaraokeTypes>) {
    if (msg.a !== 'next') return;
    // "Weiter" while singing ends the song
    if (this.phase === 'sing') return this.endSing();
    if (this.phase === 'rate') return this.showResults();
    this.skip();
  }

  onJoin(pid: string) {
    if (!this.scores.has(pid)) this.scores.set(pid, 0);
    if (this.turn) this.ctx.player(pid, this.playerView(pid));
    return true;
  }

  onLeave(pid: string) {
    if (this.phase === 'ready' && this.singers.has(pid)) {
      this.singers.delete(pid);
      if (!this.singers.size) return this.nextTurn();
      this.pushViews();
    }
    if (this.phase === 'rate' && this.raters().every((r) => this.votes.has(r)))
      this.after(1_000, () => this.showResults());
  }

  report() {
    const s = this.song;
    if (!s) return null;
    return {
      set: 'Karaoke',
      custom: s.custom,
      lines: [
        ['Song', `${s.artist} – ${s.title}`],
        ['Datei', s.file.split('/').slice(-2).join('/')],
      ] as [string, string][],
    };
  }

  override dispose() {
    super.dispose();
    this.stopTick?.();
  }
}

const karaoke: GameDef<KaraokeSettings, KaraokeTypes> = {
  id: 'karaoke',
  order: 120,
  demo: {
    mode: 'battle',
    judge: 'pitch',
    difficulty: 'medium',
    length: 'excerpt',
    rounds: 1,
    vocals: 80,
  },
  moderator: {
    talk: 0.3,
    about: 'Karaoke: Spieler singen ins Handy-Mikrofon, die Treffsicherheit wird bewertet.',
  },
  contentDirs: (config) => [BUILTIN_DIR, config.karaokeDir],
  /** BETA: only in :beta images (or with BETA_GAMES=1), marked with a badge */
  beta: true,
  icon: '🎤',
  // the song plays on the TV in sync with the phones: no pause
  pausable: false,
  minPlayers: 2,
  maxPlayers: 12,
  audience: true,
  achievements: [
    { id: 'superstar', icon: '🌟' },
    { id: 'ovation', icon: '👏' },
    { id: 'harmony', icon: '💞' },
  ],
  stats: ['sung', 'perfectLines'],

  settingsSchema({ config, i18n }) {
    const t = i18n.t;
    const sets = loadSongSets(config.karaokeDir);
    const secure = config.httpsPort > 0 || config.publicUrl.startsWith('https://');
    const fields: SchemaField[] = [
      {
        key: 'mode',
        type: 'select',
        default: 'stage',
        options: [
          {
            value: 'stage',
            label: t('karaoke.modes.stage'),
            icon: '🎤',
            desc: t('karaoke.modes.stageDesc'),
          },
          {
            value: 'duet',
            label: t('karaoke.modes.duet'),
            icon: '🎶',
            desc: t('karaoke.modes.duetDesc'),
          },
          {
            value: 'battle',
            label: t('karaoke.modes.battle'),
            icon: '⚔️',
            desc: t('karaoke.modes.battleDesc'),
          },
        ],
      },
      {
        key: 'judge',
        type: 'select',
        default: 'both',
        options: [
          { value: 'both', label: t('karaoke.judge.both'), icon: '⚖️' },
          { value: 'pitch', label: t('karaoke.judge.pitch'), icon: '🎯' },
          { value: 'audience', label: t('karaoke.judge.audience'), icon: '⭐' },
        ],
      },
      {
        key: 'difficulty',
        type: 'select',
        default: 'medium',
        options: [
          { value: 'easy', label: t('karaoke.difficulty.easy') },
          { value: 'medium', label: t('karaoke.difficulty.medium') },
          { value: 'hard', label: t('karaoke.difficulty.hard') },
        ],
      },
      {
        key: 'length',
        type: 'select',
        default: 'excerpt',
        options: [
          { value: 'excerpt', label: t('karaoke.length.excerpt') },
          { value: 'full', label: t('karaoke.length.full') },
        ],
      },
      { key: 'rounds', type: 'number', min: 1, max: 5, step: 1, default: 1 },
      { key: 'vocals', type: 'number', min: 0, max: 100, step: 10, default: 80, unit: '%' },
    ];
    if (!secure)
      fields.push({ key: 'mic', type: 'info', icon: '⚠️', text: t('karaoke.noHttps'), warn: true });
    fields.push({
      key: 'sets',
      type: 'multi',
      options: sets.map((s) => setOption(s, s.songs.length)),
      default: sets.map((s) => s.id),
    });
    return fields;
  },

  create(ctx, settings) {
    return new Karaoke(ctx, settings);
  },
};
export default karaoke;
