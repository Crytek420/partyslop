import { RoundGame } from '../base.ts';
import { shuffledDeck, suitOf } from '../../cards.ts';
import { shuffle } from '../../util.ts';
import { DurakEngine, type MoveResult } from './engine.ts';
import type { GameDef } from '../../types.ts';
import type {
  DurakEvent,
  DurakSeat,
  DurakSettings,
  DurakTable,
  DurakTypes,
} from '../../../shared/games/durak.ts';

const INTRO_MS = 14_000;
const CLOSE_MS = 1_400;
const END_MS = 5_000;

/**
 * "Dummkopf" (Durak): get rid of your cards – the last one holding cards is the Dummkopf.
 * The rules live in engine.ts; this module adds timers, views and achievements.
 */
class Durak extends RoundGame<DurakTypes, DurakSettings> {
  seats: string[];
  g: DurakEngine;
  log: DurakEvent[] = [];
  stats: Map<string, { away: number; caught: number; beatenInBout: number }>;
  endsAt = 0;

  constructor(ctx: Durak['ctx'], s: DurakSettings) {
    super(ctx, s);
    this.seats = shuffle(ctx.participants());
    this.g = new DurakEngine(this.seats, {
      deck: shuffledDeck({ minRank: 6 }),
      cheating: s.cheating,
      schieben: !!s.schieben,
    });
    this.stats = new Map(this.seats.map((p) => [p, { away: 0, caught: 0, beatenInBout: 0 }]));
  }

  override start() {
    this.phase = 'intro';
    const info = {
      cheating: this.s.cheating,
      schieben: !!this.s.schieben,
      trumpCard: this.g.trumpCard,
      players: this.seats.length,
    };
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt: Date.now() + INTRO_MS, ...info });
    this.ctx.allPlayers((pid) => ({
      screen: 'intro',
      key: 'intro',
      ...info,
      hand: this.g.sorted(pid),
    }));
    this.after(INTRO_MS, () => {
      this.phase = 'play';
      this.ctx.hostEvent({ e: 'bout', attacker: this.g.attacker, defender: this.g.defender });
      this.step();
    });
  }

  // ------------------------------------------------------------------ flow

  /** After every change: close the bout when it is done, otherwise wait for the next move. */
  step(): void {
    if (this.g.over) return;
    if (this.g.boutDone()) this.after(CLOSE_MS, () => this.closeBout());
    else {
      this.endsAt = Date.now() + this.s.actionTime * 1000;
      this.after(this.s.actionTime * 1000, () => this.timeout());
    }
    this.broadcast();
  }

  /** Nobody moved in time: lead the lowest card, take, or close the bout. */
  timeout(): void {
    const g = this.g;
    if (!g.table.length) {
      const h = g.sorted(g.attacker);
      const card = h.find((c) => suitOf(c) !== g.trump) || h[0];
      this.apply(g.attacker, g.attack(g.attacker, [card]));
    } else if (!g.taking && g.open().length) this.apply(g.defender, g.take(g.defender));
    else return this.closeBout();
    return this.step();
  }

  closeBout(): void {
    const r = this.g.endBout();
    this.apply(null, r);
    if (this.g.over) return this.finish();
    this.step();
  }

  /** Records the events of an engine result (log for the TV, achievements). */
  apply(pid: string | null, r: MoveResult): boolean {
    if (!r.ok) {
      if (pid) this.ctx.playerEvent(pid, { e: 'error', error: r.error });
      return false;
    }
    for (const ev of r.ev) {
      this.log.push(ev);
      this.ctx.hostEvent(ev);
      this.ctx.broadcastEvent(ev);
      this.track(ev);
    }
    if (this.log.length > 30) this.log = this.log.slice(-30);
    return true;
  }

  track(ev: DurakEvent) {
    const { ctx } = this;
    this.modEvent(ev);
    if (ev.e === 'defend') {
      const st = this.stats.get(ev.pid)!;
      st.beatenInBout++;
      if (st.beatenInBout === 6) ctx.unlock(ev.pid, 'wall');
    } else if (ev.e === 'bout' || ev.e === 'took' || ev.e === 'beaten') {
      for (const st of this.stats.values()) st.beatenInBout = 0;
    } else if (ev.e === 'caught') {
      ctx.stat(ev.by, 'caught');
      ctx.unlock(ev.by, 'eagle');
    } else if (ev.e === 'got_away') {
      for (const c of ev.cheats) {
        const st = this.stats.get(c.pid)!;
        st.away++;
        ctx.stat(c.pid, 'cheats');
        if (st.away === 3) ctx.unlock(c.pid, 'card_shark');
      }
    } else if (
      ev.e === 'out' &&
      this.g.out.length === 1 &&
      this.seats.length >= 3 &&
      ev.pids.length === 1
    ) {
      ctx.unlock(ev.pids[0], 'first_out');
    }
  }

  /** The AI moderator: cheats, big pickups, players who are out. */
  modEvent(ev: DurakEvent) {
    const stale = () => this.phase !== 'play';
    const say = (kind: string, what: string, weight: number) =>
      this.ctx.moderate({ kind, what, weight, stale });
    if (ev.e === 'caught')
      say(
        'caught',
        `${this.pname(ev.by)} hat ${this.pname(ev.pid)} beim Schummeln erwischt – Strafkarten!`,
        0.8,
      );
    else if (ev.e === 'got_away')
      say(
        'cheat',
        `${ev.cheats.map((c) => this.pname(c.pid)).join(' und ')} hat geschummelt und ist damit durchgekommen.`,
        0.5,
      );
    else if (ev.e === 'transfer' && this.g.table.length >= 3)
      say(
        'transfer',
        `${this.pname(ev.pid)} schiebt ${this.g.table.length} Karten weiter an ${this.pname(ev.to)}.`,
        0.4,
      );
    else if (ev.e === 'took' && ev.n >= 4)
      say(
        'took',
        `${this.pname(ev.pid)} konnte nicht abwehren und muss ${ev.n} Karten aufnehmen.`,
        0.45,
      );
    else if (ev.e === 'out')
      say(
        'out',
        `${ev.pids.map((p) => this.pname(p)).join(' und ')} ${ev.pids.length > 1 ? 'haben' : 'hat'} keine Karten mehr und ${ev.pids.length > 1 ? 'sind' : 'ist'} raus – in Sicherheit.`,
        0.5,
      );
  }

  // ------------------------------------------------------------------ views

  seatInfo(): DurakSeat[] {
    const g = this.g;
    const rank = new Map(g.ranking().map((r) => [r.pid, r.rank]));
    return this.seats.map((pid) => ({
      pid,
      n: g.hand(pid).length,
      role: pid === g.attacker ? 'attacker' : pid === g.defender ? 'defender' : null,
      passed: g.passed.has(pid),
      out: g.isOut(pid) ? (rank.get(pid) ?? null) : null,
      online: this.ctx.isOnline(pid),
    }));
  }

  base(): DurakTable {
    const g = this.g;
    return {
      key: 'table',
      seats: this.seatInfo(),
      table: g.table.map((t) => ({ a: t.a, d: t.d, by: t.by })),
      trumpCard: g.trumpCard,
      trump: g.trump,
      deck: g.deck.length,
      discard: g.discard.length,
      attacker: g.attacker,
      defender: g.defender,
      taking: g.taking,
      limit: g.limit,
      bout: g.bout,
      cheating: this.s.cheating,
      schieben: !!this.s.schieben,
      endsAt: this.endsAt,
      closing: g.boutDone(),
    };
  }

  broadcast() {
    const b = this.base();
    this.ctx.host({ screen: 'table', ...b, log: this.log.slice(-6) });
    this.ctx.allPlayers((pid) => {
      const g = this.g;
      const isAtt = g.attackers().includes(pid);
      return {
        screen: 'table',
        ...b,
        hand: g.sorted(pid),
        legal: g.legalCards(pid),
        canTake: pid === g.defender && !g.taking && g.table.length > 0 && !g.over,
        transfer: g.transferCards(pid),
        canPass: isAtt && g.table.length > 0 && !g.passed.has(pid),
        canAttack: isAtt && g.roomForAttack() && (g.table.length > 0 || pid === g.attacker),
        canAccuse: this.s.cheating && g.table.length > 0 && !g.isOut(pid),
      };
    });
  }

  // --------------------------------------------------------------- messages

  onPlayer(pid: string, msg: DurakTypes['playerMsg']) {
    if (this.phase !== 'play' || this.g.over) return;
    const g = this.g;
    let r: MoveResult;
    switch (msg.a) {
      case 'attack':
        r = g.attack(pid, Array.isArray(msg.cards) ? msg.cards.map(String).slice(0, 6) : []);
        break;
      case 'defend':
        r = g.defend(pid, Number(msg.i), String(msg.card));
        break;
      case 'transfer':
        r = g.transfer(pid, String(msg.card));
        break;
      case 'take':
        r = g.take(pid);
        break;
      case 'pass':
        r = g.pass(pid);
        break;
      case 'accuse':
        r = g.accuse(pid);
        break;
      default:
        return;
    }
    if (this.apply(pid, r)) this.step();
  }

  onJoin() {
    // no new players in a running card game – they watch
    return false;
  }

  onLeave() {
    // the action timer keeps the game going (moves are made automatically)
  }

  // ------------------------------------------------------------------ end

  finish() {
    this.phase = 'done';
    const { ctx, g } = this;
    if (g.durak) {
      ctx.unlock(g.durak, 'dummkopf');
      ctx.stat(g.durak, 'durak');
    }
    const ranking = g.ranking();
    const n = this.seats.length;
    const view: DurakTypes['host'] & { screen: 'end' } = {
      screen: 'end',
      key: 'end',
      durak: g.durak,
      ranking,
      hand: g.durak ? g.sorted(g.durak) : [],
    };
    if (g.durak) {
      ctx.moderate({
        kind: 'durak',
        what: `${this.pname(g.durak)} hat als Letzte(r) noch Karten auf der Hand und ist der Dummkopf!`,
        facts: { karten: g.sorted(g.durak).length },
        weight: 0.9,
      });
    }
    ctx.host(view);
    ctx.allPlayers(() => view);
    this.after(END_MS, () =>
      ctx.finish(
        ranking.map((r) => ({
          id: r.pid,
          rank: r.rank,
          score: n - r.rank,
          label:
            r.pid === g.durak
              ? ctx.t('durak.label.durak')
              : ctx.t('durak.label.out', { n: r.rank }),
          ...(r.pid === g.durak ? { hat: 'clown' as const } : {}),
        })),
      ),
    );
  }
}

const durak: GameDef<DurakSettings, DurakTypes> = {
  id: 'durak',
  order: 100,
  demo: { cheating: true, schieben: true, actionTime: 10 },
  moderator: {
    talk: 0.25,
    about:
      'Dummkopf (Durak): Russisches Kartenspiel – wer zum Schluss noch Karten auf der Hand hat, ist der Dummkopf.',
  },
  icon: '🤡',
  minPlayers: 2,
  maxPlayers: 6,
  achievements: [
    { id: 'dummkopf', icon: '🤡' },
    { id: 'first_out', icon: '🏃' },
    { id: 'wall', icon: '🛡️' },
    { id: 'eagle', icon: '👀' },
    { id: 'card_shark', icon: '🦈' },
  ],
  stats: ['durak', 'cheats', 'caught'],

  async settingsSchema() {
    return [
      { key: 'schieben', type: 'bool', default: false },
      { key: 'cheating', type: 'bool', default: false },
      { key: 'actionTime', type: 'number', min: 10, max: 90, step: 5, default: 30, unit: 's' },
    ];
  },

  create(ctx, settings) {
    return new Durak(ctx, settings);
  },
};
export default durak;
