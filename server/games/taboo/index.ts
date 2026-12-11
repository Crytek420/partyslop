import { RoundGame, rankScores } from '../base.ts';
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
import type { RankingInput, Team } from '../../../shared/protocol.ts';
import type {
  CardResult,
  TabooCard,
  TabooHostView,
  TabooPlayerView,
  TabooResult,
  TabooSettings,
  TabooSummary,
  TabooTurn,
  TabooTypes,
  TeamScore,
} from '../../../shared/games/taboo.ts';

const BUILTIN_DIR = builtinDir('wortverbot');
const INTRO_MS = 14_000;
const READY_MS = 12_000;
const SUMMARY_MS = 8_000;
const BUZZ_COOLDOWN_MS = 1_500;

/** Card file: Begriff | verbotenes Wort, verbotenes Wort, … */
export function parseTabooFile(
  text: string,
  fallbackTitle = 'Karten',
): LineFile<TabooCard> & { cards: TabooCard[] } {
  const r = parseLineFile(text, fallbackTitle, (parts): TabooCard | string | null => {
    const [term, banned = ''] = parts;
    const words = banned
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!term) return null;
    if (words.length < 3) return 'mindestens 3 verbotene Wörter nötig';
    return { term, banned: words.slice(0, 6), key: contentKey(term.toLowerCase()) };
  });
  return { ...r, cards: r.items };
}

export const loadTabooSets = (customDir: string | null) =>
  loadTextSets(BUILTIN_DIR, customDir, parseTabooFile, { field: 'cards', tag: 'wortverbot' });

/**
 * "Wortverbot": team game. The explainer sees a term and the words they must not say and
 * explains it out loud; their team shouts guesses. The other teams see the same card and
 * hit the buzzer when a forbidden word is said. +1 per guessed term, −1 per buzz.
 */
class Taboo extends RoundGame<TabooTypes, TabooSettings> {
  deck: Picked<TabooCard>[];
  /** keys of the cards drawn */
  used: string[] = [];
  turnNo = 0;
  totalTurns = 0;
  teamScore = new Map<number, number>();
  /** team id → index of the next explainer */
  nextExplainer = new Map<number, number>();
  buzzes = new Map<string, number>();
  byKey = new Map<string, Picked<TabooCard>>();
  teams: Team[];
  team!: Team;
  explainer = '';
  results: CardResult[] = [];
  card: Picked<TabooCard> | null = null;
  endsAt = 0;
  lastBuzz = 0;

  constructor(ctx: Taboo['ctx'], s: TabooSettings) {
    super(ctx, s);
    const sets = loadTabooSets(ctx.config.tabooDir).filter((x) => s.sets.includes(x.id));
    this.deck = pickFresh<TabooCard>(sets, 400, ctx.content(), { field: 'cards' });
    if (this.deck.length < 5) throw gameError('taboo.errors.noCards');
    this.teams = ctx.teams();
    if (this.teams.length < 2) throw gameError('taboo.errors.teams');
  }

  override start() {
    for (const tm of this.teams) this.teamScore.set(tm.id, 0);
    this.initScores();
    this.totalTurns = this.teams.length * this.s.rounds;
    this.phase = 'intro';
    const info = {
      rounds: this.s.rounds,
      turnTime: this.s.turnTime,
      skipPenalty: this.s.skipPenalty,
      teams: this.teamInfo(),
    };
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt: Date.now() + INTRO_MS, ...info });
    this.ctx.allPlayers((pid) => ({
      screen: 'intro',
      key: 'intro',
      ...info,
      myTeam: this.ctx.teamOf(pid),
    }));
    this.after(INTRO_MS, () => this.nextTurn());
  }

  teamInfo(): TeamScore[] {
    return this.ctx
      .teams()
      .map((tm) => ({
        id: tm.id,
        name: tm.name,
        color: tm.color,
        members: tm.members,
        score: this.teamScore.get(tm.id) || 0,
      }));
  }

  // ------------------------------------------------------------------ turns

  nextTurn(): void {
    if (this.turnNo >= this.totalTurns) return this.finish();
    this.teams = this.ctx.teams();
    const team = this.teams[this.turnNo % this.teams.length];
    this.turnNo++;
    const online = team.members.filter((p) => this.ctx.isOnline(p));
    if (!online.length) return this.nextTurn();
    const idx = (this.nextExplainer.get(team.id) || 0) % online.length;
    this.nextExplainer.set(team.id, idx + 1);
    this.team = team;
    this.explainer = online[idx];
    this.results = [];
    this.card = null;
    this.phase = 'ready';
    this.endsAt = Date.now() + READY_MS;
    this.broadcast();
    this.after(READY_MS, () => this.go());
    // only before the turn: while explaining, a talking TV would be in the way
    const turn = this.turnNo;
    this.ctx.moderate({
      kind: 'turn',
      what: `${this.pname(this.explainer)} erklärt jetzt für Team ${team.name}. Ganz kurz anfeuern oder sticheln.`,
      facts: { team: team.name, erklaerer: this.pname(this.explainer), stand: this.teamInfo() },
      weight: 0.4,
      stale: () => this.turnNo !== turn || this.phase !== 'ready',
    });
  }

  go() {
    if (this.phase !== 'ready') return;
    this.phase = 'play';
    this.endsAt = Date.now() + this.s.turnTime * 1000;
    this.lastBuzz = 0;
    this.drawCard();
    this.ctx.hostEvent({ e: 'go' });
    this.broadcast();
    this.after(this.s.turnTime * 1000, () => this.endTurn());
  }

  drawCard() {
    if (!this.deck.length) {
      // all cards used: shuffle the used ones back in
      const cards = this.used.map((k) => this.byKey.get(k)).filter((c) => c !== undefined);
      this.deck = pickFresh<TabooCard>([{ title: '', icon: '', cards }], 400, [], {
        field: 'cards',
      });
    }
    this.card = this.deck.shift()!;
    this.byKey.set(this.card.key, this.card);
    this.used.push(this.card.key);
  }

  /** ok | skip | buzz */
  resolve(res: TabooResult, by: string | null = null) {
    if (this.phase !== 'play' || !this.card) return;
    const delta =
      res === 'ok' ? 1 : res === 'buzz' || (res === 'skip' && this.s.skipPenalty) ? -1 : 0;
    this.teamScore.set(this.team.id, (this.teamScore.get(this.team.id) || 0) + delta);
    this.results.push({ term: this.card.term, res, by });
    this.ctx.hostEvent({ e: res, by });
    if (res === 'ok') this.ctx.stat(this.explainer, 'explained');
    this.drawCard();
    this.broadcast();
  }

  base(): TabooTurn {
    return {
      key: `t${this.turnNo}`,
      phase: this.phase,
      turn: this.turnNo,
      turns: this.totalTurns,
      team: this.team.id,
      explainer: this.explainer,
      endsAt: this.endsAt,
      teams: this.teamInfo(),
      count: this.results.filter((r) => r.res === 'ok').length,
    };
  }

  hostView(): TabooHostView {
    // the TV only shows terms that are done – everybody can see it
    return { screen: 'turn', ...this.base(), results: this.results.slice(-6) };
  }

  playerView(pid: string): TabooPlayerView {
    const b = { screen: 'turn' as const, ...this.base(), myTeam: this.ctx.teamOf(pid) };
    const role =
      pid === this.explainer
        ? 'explainer'
        : this.ctx.teamOf(pid) === this.team.id
          ? 'guesser'
          : 'watcher';
    const card = this.phase === 'play' && role !== 'guesser' ? this.card : null;
    return {
      ...b,
      role,
      card: card ? { term: card.term, banned: card.banned, key: card.key } : null,
      results: role === 'guesser' ? [] : this.results.slice(-3),
    };
  }

  broadcast() {
    this.ctx.host(this.hostView());
    this.ctx.allPlayers((pid) => this.playerView(pid));
  }

  onPlayer(pid: string, msg: TabooTypes['playerMsg']) {
    if (pid === this.explainer) {
      if (msg.a === 'go') return this.go();
      if (msg.a === 'ok' || msg.a === 'skip')
        return msg.key === this.card?.key ? this.resolve(msg.a) : undefined;
    }
    if (
      msg.a === 'buzz' &&
      this.phase === 'play' &&
      this.ctx.teamOf(pid) !== this.team.id &&
      msg.key === this.card?.key
    ) {
      // several watchers buzz at once → one penalty
      if (Date.now() - this.lastBuzz < BUZZ_COOLDOWN_MS) return undefined;
      this.lastBuzz = Date.now();
      const n = (this.buzzes.get(pid) || 0) + 1;
      this.buzzes.set(pid, n);
      this.ctx.stat(pid, 'buzzed');
      if (n === 3) this.ctx.unlock(pid, 'referee');
      return this.resolve('buzz', pid);
    }
    return undefined;
  }

  endTurn() {
    if (this.phase !== 'play') return;
    const { ctx } = this;
    this.phase = 'summary';
    const ok = this.results.filter((r) => r.res === 'ok').length;
    if (ok >= 5) ctx.unlock(this.explainer, 'talker');
    if (ok >= 4 && this.results.every((r) => r.res === 'ok')) ctx.unlock(this.explainer, 'clean');
    // the card that was on the table when the time ran out is shown too
    const view: TabooSummary = {
      screen: 'summary',
      key: `s${this.turnNo}`,
      team: this.team.id,
      explainer: this.explainer,
      results: this.results,
      open: this.card?.term || null,
      teams: this.teamInfo(),
      last: this.turnNo >= this.totalTurns,
    };
    ctx.host(view);
    ctx.allPlayers(() => view);
    ctx.hostEvent({ e: 'end' });
    this.after(SUMMARY_MS, () => this.nextTurn());
    const turn = this.turnNo;
    const terms = (r: TabooResult) => this.results.filter((x) => x.res === r).map((x) => x.term);
    ctx.moderate({
      kind: 'summary',
      what: `Die Runde von ${this.pname(this.explainer)} (Team ${this.team.name}) ist vorbei. Kommentiere das Highlight kurz.`,
      facts: {
        erraten: terms('ok'),
        verbotenesWortGesagt: terms('buzz'),
        uebersprungen: terms('skip'),
        stand: this.teamInfo(),
      },
      weight: 0.85,
      stale: () => this.turnNo !== turn || this.phase !== 'summary',
    });
  }

  finish() {
    this.phase = 'done';
    const { ctx } = this;
    const teams = this.teamInfo();
    const ranked = rankScores(teams.map((tm) => ({ pid: tm.id, score: tm.score })));
    const best = ranked.filter((r) => r.rank === 1);
    if (best.length === 1)
      for (const pid of teams.find((tm) => tm.id === best[0].pid)!.members)
        ctx.unlock(pid, 'team_win');
    ctx.content().markUsed(this.used);
    ctx.save();
    // every player gets the score of their team
    const ranking: RankingInput[] = [];
    for (const tm of teams)
      for (const pid of tm.members)
        ranking.push({ id: pid, score: tm.score, label: `${tm.name}: ${tm.score}` });
    ctx.finish(ranking, { teams: teams.map((tm) => ({ id: tm.id, score: tm.score })) });
  }

  override onHost(msg: HostMsg<TabooTypes>) {
    if (msg.a !== 'next') return;
    if (this.phase === 'ready') this.go();
    else if (this.phase === 'play') this.endTurn();
    else this.skip();
  }

  report() {
    const c = this.card;
    if (!c) return null;
    return {
      set: c.setTitle,
      custom: c.setCustom,
      lines: [
        ['Begriff', c.term],
        ['Verboten', c.banned.join(', ')],
      ] as ContentReport['lines'],
    };
  }

  onJoin(pid: string) {
    if (!this.scores.has(pid)) this.scores.set(pid, 0);
    if (this.phase === 'ready' || this.phase === 'play') this.ctx.player(pid, this.playerView(pid));
    else this.ctx.player(pid, { screen: 'wait', key: `w${this.turnNo}` });
    return true;
  }

  onLeave(pid: string) {
    if (pid === this.explainer && this.phase === 'play') this.endTurn();
  }
}

const taboo: GameDef<TabooSettings, TabooTypes> = {
  id: 'taboo',
  order: 80,
  demo: { rounds: 1, turnTime: 30, skipPenalty: false },
  moderator: {
    talk: 0.4,
    about:
      'Wortverbot: Ein Spieler erklärt Begriffe, ohne die verbotenen Wörter zu sagen; sein Team rät.',
  },
  contentDirs: (config) => [BUILTIN_DIR, config.tabooDir],
  icon: '🤐',
  minPlayers: 4,
  maxPlayers: 24,
  teams: { min: 2, max: 4, minPerTeam: 2 },
  achievements: [
    { id: 'talker', icon: '🗣️' },
    { id: 'clean', icon: '🧼' },
    { id: 'referee', icon: '🚨' },
    { id: 'team_win', icon: '🏆' },
  ],
  stats: ['explained', 'buzzed'],

  async settingsSchema({ config }) {
    const sets = loadTabooSets(config.tabooDir);
    return [
      { key: 'rounds', type: 'number', min: 1, max: 6, step: 1, default: 2 },
      { key: 'turnTime', type: 'number', min: 30, max: 120, step: 10, default: 60, unit: 's' },
      { key: 'skipPenalty', type: 'bool', default: false },
      setsField(sets, { field: 'cards' }),
    ];
  },

  create(ctx, settings) {
    return new Taboo(ctx, settings);
  },
};
export default taboo;
