import path from 'node:path';
import { RoundGame } from '../base.ts';
import { slotCorrect } from '../songs/index.ts';
import { zeitBot } from './bot.ts';
import {
  builtinDir,
  contentKey,
  freshFirst,
  gameError,
  loadTextSets,
  parseLineFile,
  setsField,
  type LineFile,
} from '../../content.ts';
import type { Config } from '../../config.ts';
import type { GameDef } from '../../types.ts';
import type { ContentReport } from '../../report.ts';
import {
  BUY_COST,
  DECADE_COST,
  GUESS_TOLERANCE,
  MAX_TOKENS,
  START_TOKENS,
  decadeOf,
  type ZeitCard,
  type ZeitHostView,
  type ZeitPlayerView,
  type ZeitResult,
  type ZeitRevealCard,
  type ZeitSettings,
  type ZeitTypes,
} from '../../../shared/games/zeitstrahl.ts';

const BUILTIN_DIR = builtinDir('zeitstrahl');
/** Custom event lists: `<contentDir>/zeitstrahl` (like the other text content games). */
const customDir = (config: Config) => path.join(config.contentDir, 'zeitstrahl');

const INTRO_MS = 14_000;
const REVEAL_MS = 10_000;
export const MIN_YEAR = -3000;
export const MAX_YEAR = 2100;

/** An event of a list. */
export interface ZeitEvent {
  key: string;
  text: string;
  year: number;
  info: string;
}

export type ZeitFile = LineFile<ZeitEvent> & { events: ZeitEvent[] };

/** "1939", "-44", "44 v. Chr.", "44 BC" → year (negative = BC), else NaN. */
export function parseYear(s: string): number {
  const m = String(s ?? '')
    .trim()
    .replace(/[−–]/g, '-')
    .match(/^(-?\d{1,4})\s*(v\.?\s*chr\.?|bc|bce)?$/i);
  if (!m) return NaN;
  const y = Number(m[1]);
  return m[2] ? -Math.abs(y) : y;
}

/**
 * Event list format (UTF-8 text, *.txt):
 *
 *   @titel: Weltgeschichte
 *   @icon: 🌍
 *   Ereignis | Jahr | Info (optional)
 *   Beginn des Zweiten Weltkriegs | 1939 | Am 1. September überfällt Deutschland Polen.
 *   Ermordung Julius Caesars | 44 v. Chr.
 */
export function parseZeitFile(text: string, fallbackTitle = 'Ereignisse'): ZeitFile {
  const r = parseLineFile(text, fallbackTitle, (parts): ZeitEvent | string => {
    const [ev, y, info = ''] = parts;
    if (parts.length < 2) return 'Trennzeichen | fehlt';
    if (!ev) return 'Ereignis fehlt';
    const year = parseYear(y);
    if (!Number.isInteger(year) || year === 0 || year < MIN_YEAR || year > MAX_YEAR)
      return `Jahr "${y}" ist ungültig`;
    return { key: contentKey(ev.toLowerCase()), text: ev, year, info };
  });
  return { ...r, events: r.items };
}

export const loadZeitSets = (config: Pick<Config, 'contentDir'> | null) =>
  loadTextSets(BUILTIN_DIR, config ? customDir(config as Config) : null, parseZeitFile, {
    field: 'events',
    tag: 'zeitstrahl',
  });

type DeckEvent = ZeitEvent & { setTitle: string; setIcon: string; setCustom: boolean };

/** A player's state during the game. */
interface ZeitPlayer {
  timeline: ZeitCard[];
  tokens: number;
  /** correct placements in a row */
  streak: number;
  answer: { slot: number; at: number } | null;
  guess: number | null;
  decade: number | null;
  bought: boolean;
  result: ZeitResult | null;
}

const card = (e: ZeitCard): ZeitCard => ({ key: e.key, text: e.text, year: e.year });
const revealCard = (e: ZeitEvent): ZeitRevealCard => ({ ...card(e), info: e.info });

class Zeitstrahl extends RoundGame<ZeitTypes, ZeitSettings> {
  deck: DeckEvent[];
  round = 0;
  played: string[] = [];
  players = new Map<string, ZeitPlayer>();
  event!: DeckEvent;
  introEndsAt = 0;
  startedAt = 0;
  endsAt = 0;

  constructor(ctx: Zeitstrahl['ctx'], s: ZeitSettings) {
    super(ctx, s);
    const sets = loadZeitSets(ctx.config).filter((x) => s.sets.includes(x.id));
    const seen = new Set<string>();
    const pool: DeckEvent[] = [];
    for (const set of sets)
      for (const e of set.events) {
        if (seen.has(e.key)) continue;
        seen.add(e.key);
        pool.push({ ...e, setTitle: set.title, setIcon: set.icon, setCustom: set.custom });
      }
    if (pool.length < ctx.participants().length + 3)
      throw gameError('zeitstrahl.errors.notEnough', 'not enough events');
    // events this VIP has not seen yet first
    this.deck = freshFirst(pool, ctx.content());
  }

  /** Starting cards and round events come from the same deck: no event twice in a game. */
  draw(): DeckEvent | null {
    return this.deck.shift() || null;
  }

  addPlayer(pid: string) {
    const c = this.draw();
    if (c) this.played.push(c.key);
    this.players.set(pid, {
      timeline: c ? [card(c)] : [],
      tokens: START_TOKENS,
      streak: 0,
      answer: null,
      guess: null,
      decade: null,
      bought: false,
      result: null,
    });
  }

  override start() {
    for (const pid of this.ctx.participants()) this.addPlayer(pid);
    this.phase = 'intro';
    this.introEndsAt = Date.now() + INTRO_MS;
    this.pushViews();
    this.after(INTRO_MS, () => this.nextRound());
  }

  rounds(): number {
    return Math.min(this.s.rounds, this.round + this.deck.length);
  }

  winners(): string[] {
    return [...this.players]
      .filter(([, st]) => st.timeline.length >= this.s.target)
      .map(([pid]) => pid);
  }

  nextRound(): void {
    if (this.round >= this.s.rounds || this.winners().length || !this.deck.length)
      return this.finish();
    this.event = this.draw()!;
    this.round++;
    this.played.push(this.event.key);
    this.phase = 'place';
    this.startedAt = Date.now();
    this.endsAt = this.startedAt + this.s.answerTime * 1000;
    for (const st of this.players.values())
      Object.assign(st, { answer: null, guess: null, decade: null, bought: false, result: null });
    this.pushViews();
    this.after(this.s.answerTime * 1000 + 300, () => this.reveal());
  }

  checkAllDone() {
    const open = this.ctx
      .onlineParticipants()
      .filter((pid) => this.players.get(pid)?.answer == null);
    if (!open.length) this.after(1500, () => this.reveal());
  }

  onPlayer(pid: string, msg: ZeitTypes['playerMsg']) {
    const st = this.players.get(pid);
    if (!st || this.phase !== 'place' || !msg) return;
    const year = this.event.year;
    if (msg.a === 'place' && st.answer == null) {
      const slot = Math.floor(Number(msg.slot));
      if (!(slot >= 0 && slot <= st.timeline.length)) return;
      st.answer = { slot, at: Date.now() - this.startedAt };
    } else if (msg.a === 'guess' && st.guess == null && !st.bought) {
      const y = Math.round(Number(msg.year));
      if (!(y >= MIN_YEAR && y <= MAX_YEAR)) return;
      st.guess = y;
    } else if (msg.a === 'buy' && st.answer == null && st.tokens >= BUY_COST) {
      st.tokens -= BUY_COST;
      st.bought = true;
      const slot = st.timeline.findIndex((c) => c.year > year);
      st.answer = { slot: slot < 0 ? st.timeline.length : slot, at: Date.now() - this.startedAt };
      this.ctx.unlock(pid, 'buyer');
    } else if (
      msg.a === 'decade' &&
      st.decade == null &&
      st.answer == null &&
      st.tokens >= DECADE_COST
    ) {
      st.tokens -= DECADE_COST;
      st.decade = decadeOf(year);
    } else return;
    this.ctx.player(pid, this.playerView(pid));
    this.ctx.host(this.hostView());
    this.ctx.hostEvent({ e: msg.a, pid });
    this.checkAllDone();
  }

  reveal() {
    if (this.phase !== 'place') return;
    this.phase = 'reveal';
    const { ctx, event } = this;
    for (const [pid, st] of this.players) {
      const r: ZeitResult = { correct: false, bought: st.bought, token: false };
      if (st.answer) {
        const slot = st.answer.slot;
        r.slot = slot;
        r.correct = slotCorrect(st.timeline, slot, event.year);
        r.between = [st.timeline[slot - 1]?.year ?? null, st.timeline[slot]?.year ?? null];
        if (r.correct) {
          st.timeline.splice(slot, 0, card(event));
          if (!st.bought) {
            st.streak++;
            ctx.stat(pid, 'placed');
            if (st.streak === 5) ctx.unlock(pid, 'streak5');
            if (event.year < 1500) ctx.unlock(pid, 'ancient');
          }
        } else st.streak = 0;
      } else st.streak = 0;
      if (st.guess != null) {
        r.guess = st.guess;
        if (Math.abs(st.guess - event.year) <= GUESS_TOLERANCE) {
          ctx.stat(pid, 'guessed');
          if (st.guess === event.year) ctx.unlock(pid, 'exact');
          if (st.tokens < MAX_TOKENS) {
            st.tokens++;
            r.token = true;
          }
        }
      }
      st.result = r;
    }
    this.pushViews();
    this.after(REVEAL_MS + (this.winners().length ? 2000 : 0), () => this.nextRound());
    const round = this.round;
    ctx.moderate({
      kind: 'reveal',
      what: 'Das Ereignis wird aufgelöst. Greif das Highlight heraus – wer richtig einsortiert hat, wer weit daneben lag, oder ein kurzer Spruch zum Ereignis.',
      facts: {
        ereignis: event.text,
        jahr: event.year < 0 ? `${-event.year} v. Chr.` : event.year,
        info: event.info || undefined,
        tipps: [...this.players]
          .filter(([, st]) => st.result)
          .map(([pid, st]) => ({
            name: this.pname(pid),
            richtigEinsortiert: st.result!.correct,
            gekauft: st.result!.bought || undefined,
            jahrGeraten: st.result!.guess,
            karten: st.timeline.length,
          })),
      },
      weight: 0.8,
      stale: () => this.round !== round,
    });
  }

  finish() {
    const { ctx } = this;
    this.phase = 'done';
    const ranking = [...this.players].map(([pid, st]) => ({
      id: pid,
      score: st.timeline.length * 10 + st.tokens,
      label: ctx.t('zeitstrahl.cardsLabel', { n: st.timeline.length }),
    }));
    ranking.sort((a, b) => b.score - a.score);
    const best = ranking[0];
    if (best && ranking.filter((r) => r.score === best.score).length === 1) {
      if (ranking.length >= 3) ctx.unlock(best.id, 'chronicler');
      if (this.players.get(best.id)!.timeline.length >= this.s.target)
        ctx.unlock(best.id, 'historian');
    }
    ctx.content().markUsed(this.played);
    ctx.save();
    ctx.finish(ranking);
  }

  report() {
    const e = this.event;
    if (!e) return null;
    return {
      set: e.setTitle,
      custom: e.setCustom,
      lines: [
        ['Ereignis', e.text],
        ['Jahr', e.year],
        ['Info', e.info],
      ] as ContentReport['lines'],
    };
  }

  onJoin(pid: string) {
    this.addPlayer(pid);
    this.ctx.player(pid, this.playerView(pid));
    return true;
  }

  onLeave() {
    if (this.phase === 'place') this.checkAllDone();
  }

  // ------------------------------------------------------------------ views

  pushViews() {
    this.ctx.host(this.hostView());
    for (const pid of this.ctx.participants()) this.ctx.player(pid, this.playerView(pid));
  }

  hostView(): ZeitHostView {
    const base = { round: this.round, rounds: this.rounds(), target: this.s.target };
    if (this.phase === 'intro')
      return { ...base, screen: 'intro', key: 'intro', endsAt: this.introEndsAt };
    const players = [...this.players].map(([pid, st]) => ({
      pid,
      cards: st.timeline.length,
      tokens: st.tokens,
      answered: st.answer != null,
      guessed: st.guess != null,
      result: this.phase === 'reveal' ? st.result : null,
    }));
    const shared = {
      ...base,
      key: `${this.phase}${this.round}`,
      players,
      set: { title: this.event.setTitle, icon: this.event.setIcon },
    };
    if (this.phase === 'place')
      return { ...shared, screen: 'place', event: this.event.text, endsAt: this.endsAt };
    return {
      ...shared,
      screen: 'reveal',
      card: revealCard(this.event),
      winners: this.winners(),
    };
  }

  playerView(pid: string): ZeitPlayerView {
    const st = this.players.get(pid);
    if (!st) return { screen: 'wait', key: 'wait' };
    if (this.phase === 'intro')
      return {
        screen: 'intro',
        key: 'intro',
        target: this.s.target,
        timeline: st.timeline,
        tokens: st.tokens,
      };
    const base = {
      round: this.round,
      rounds: this.rounds(),
      target: this.s.target,
      tokens: st.tokens,
      timeline: st.timeline,
    };
    if (this.phase === 'place')
      return {
        ...base,
        screen: 'place',
        key: `p${this.round}`,
        event: this.event.text,
        endsAt: this.endsAt,
        placed: st.answer?.slot ?? null,
        guess: st.guess,
        bought: st.bought,
        decade: st.decade,
        costs: { buy: BUY_COST, decade: DECADE_COST },
      };
    return {
      ...base,
      screen: 'reveal',
      key: `r${this.round}`,
      card: revealCard(this.event),
      result: st.result,
    };
  }
}

const zeitstrahl: GameDef<ZeitSettings, ZeitTypes> = {
  id: 'zeitstrahl',
  order: 35,
  beta: true,
  demo: { rounds: 4, target: 4, answerTime: 12 },
  moderator: {
    talk: 0.6,
    about:
      'Zeitstrahl: Jede Runde erscheint ein historisches Ereignis, alle sortieren es in ihren eigenen Zeitstrahl ein. Richtig einsortiert = Karte behalten; wer zuerst genug Karten hat, gewinnt.',
  },
  contentDirs: (config) => [BUILTIN_DIR, customDir(config)],
  icon: '⏳',
  minPlayers: 1,
  maxPlayers: 16,
  achievements: [
    { id: 'exact', icon: '🎯' },
    { id: 'streak5', icon: '🔗' },
    { id: 'ancient', icon: '🏛️' },
    { id: 'buyer', icon: '🪙' },
    { id: 'historian', icon: '📜' },
    { id: 'chronicler', icon: '👑' },
  ],
  stats: ['placed', 'guessed'],
  bot: zeitBot,

  async settingsSchema({ config }) {
    return [
      { key: 'rounds', type: 'number', min: 3, max: 60, step: 1, default: 20 },
      { key: 'target', type: 'number', min: 3, max: 20, step: 1, default: 8 },
      { key: 'answerTime', type: 'number', min: 10, max: 90, step: 5, default: 30, unit: 's' },
      setsField(loadZeitSets(config), { field: 'events' }),
    ];
  },

  create(ctx, settings) {
    return new Zeitstrahl(ctx, settings);
  },
};
export default zeitstrahl;
