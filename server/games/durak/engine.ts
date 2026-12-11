import { rankOf, suitOf, sortHand, takeFromHand, CheatLog } from '../../cards.ts';
import { beats, type Card, type CheatInfo, type DurakEvent } from '../../../shared/games/durak.ts';

/** A pair on the table (with the cheat log ids of illegal cards). */
interface Pair {
  a: Card;
  by: string;
  d: Card | null;
  /** who laid the defense card */
  dBy?: string;
  aCheat?: number;
  dCheat?: number;
}

/** The result of a move: the events, or why it isn't allowed. */
export type MoveResult =
  | { ok: true; ev: DurakEvent[]; error?: undefined }
  | { ok: false; error: string; ev?: undefined };

export const HAND_SIZE = 6;

export { beats };

/**
 * Rules of "Dummkopf" (Durak, throw-in variant) – pure state, no timers, no I/O.
 *
 * Seats play clockwise. The attacker leads one card (or several of the same rank); all other
 * players may then throw in cards whose rank is already on the table. The defender beats every
 * attack card or takes everything. A bout ends when everything is beaten (or the defender took)
 * and all attackers passed. Then hands are refilled to six (attacker first, defender last).
 * Whoever has no cards left once the deck is empty is out; the last one holding cards is the
 * Dummkopf.
 *
 * With `schieben` on, a defender who hasn't beaten anything yet may push the attack on: they lay
 * a card of the same rank as all attack cards, become the attacker, and the next player has to
 * defend all of them (only if that player holds enough cards). Pushing can't be faked.
 *
 * With `cheating` on, illegal moves are allowed but recorded; other players can call
 * "Schummel!" until the bout ends. A caught cheat is undone and the cheater draws a penalty
 * card; a false accusation costs the accuser a penalty card.
 *
 * Methods return { ok: true, ev: [...] } or { ok: false, error }.
 */
export class DurakEngine {
  seats: string[];
  cheating: boolean;
  schieben: boolean;
  deck: Card[];
  trumpCard: Card;
  trump: string;
  hands: Map<string, Card[]>;
  discard: Card[] = [];
  table: Pair[] = [];
  /** attackers who are done for this bout */
  passed = new Set<string>();
  taking = false;
  /** groups of pids in the order they went out */
  out: string[][] = [];
  cheats = new CheatLog<CheatInfo>();
  over = false;
  durak: string | null = null;
  bout = 0;
  attacker = '';
  defender = '';
  /** max attack cards in this bout */
  limit = 0;

  constructor(
    seats: string[],
    {
      deck,
      cheating = false,
      schieben = false,
    }: { deck: Card[]; cheating?: boolean; schieben?: boolean },
  ) {
    this.seats = [...seats];
    this.cheating = cheating;
    this.schieben = schieben;
    this.deck = [...deck];
    this.trumpCard = this.deck[this.deck.length - 1];
    this.trump = suitOf(this.trumpCard);
    this.hands = new Map(this.seats.map((p) => [p, [] as Card[]]));
    for (let i = 0; i < HAND_SIZE; i++)
      for (const p of this.seats) if (this.deck.length) this.hand(p).push(this.deck.shift()!);
    // the lowest trump starts
    let first = this.seats[0];
    let low = 99;
    for (const p of this.seats) {
      for (const c of this.hand(p))
        if (suitOf(c) === this.trump && rankOf(c) < low) {
          low = rankOf(c);
          first = p;
        }
    }
    this.startBout(first);
  }

  // ------------------------------------------------------------------ helpers

  hand(p: string): Card[] {
    return this.hands.get(p) || [];
  }

  isOut(p: string): boolean {
    return this.out.some((g) => g.includes(p));
  }

  active(): string[] {
    return this.seats.filter((p) => !this.isOut(p));
  }

  nextActive(p: string): string {
    const i = this.seats.indexOf(p);
    for (let k = 1; k <= this.seats.length; k++) {
      const q = this.seats[(i + k) % this.seats.length];
      if (!this.isOut(q)) return q;
    }
    return p;
  }

  /** Players who may throw in now: everybody except the defender who still has cards. */
  attackers(): string[] {
    return this.active().filter((p) => p !== this.defender && this.hand(p).length > 0);
  }

  ranksOnTable(): Set<number> {
    const r = new Set<number>();
    for (const t of this.table) {
      r.add(rankOf(t.a));
      if (t.d) r.add(rankOf(t.d));
    }
    return r;
  }

  open(): Pair[] {
    return this.table.filter((t) => !t.d);
  }

  /** Room for another attack card. */
  roomForAttack(): boolean {
    if (this.table.length >= this.limit) return false;
    if (this.taking) return true;
    return this.open().length < this.hand(this.defender).length;
  }

  startBout(attacker: string) {
    this.bout++;
    this.attacker = attacker;
    this.defender = this.nextActive(attacker);
    this.table = [];
    this.passed = new Set();
    this.taking = false;
    this.limit = Math.min(HAND_SIZE, this.hand(this.defender).length);
    this.cheats.close();
  }

  /**
   * Cards the defender can push the attack on with ("Schieben"): only while nothing is beaten,
   * all attack cards share one rank, and the next player can hold all cards on the table.
   */
  transferCards(p: string): Card[] {
    if (!this.schieben || this.over || p !== this.defender || this.taking || !this.table.length)
      return [];
    if (this.table.some((t) => t.d)) return [];
    const rank = rankOf(this.table[0].a);
    if (this.table.some((t) => rankOf(t.a) !== rank)) return [];
    const next = this.nextActive(p);
    const n = this.table.length + 1;
    if (n > HAND_SIZE || this.hand(next).length < n) return [];
    return this.hand(p).filter((c) => rankOf(c) === rank);
  }

  /** Cards of p that can legally be played right now (for the phone UI). */
  legalCards(p: string): Card[] {
    if (this.over) return [];
    const h = this.hand(p);
    if (p === this.defender) {
      if (this.taking) return [];
      const push = new Set(this.transferCards(p));
      return h.filter((c) => push.has(c) || this.open().some((t) => beats(t.a, c, this.trump)));
    }
    if (!this.attackers().includes(p) || !this.roomForAttack()) return [];
    if (!this.table.length) return p === this.attacker ? h : [];
    const ranks = this.ranksOnTable();
    return h.filter((c) => ranks.has(rankOf(c)));
  }

  // ------------------------------------------------------------------ moves

  /** Attacker leads (first cards of a bout) or anybody throws in. cards: [card, …] */
  attack(p: string, cards: Card[]): MoveResult {
    if (this.over) return fail('over');
    if (!Array.isArray(cards) || !cards.length) return fail('no_cards');
    if (p === this.defender || this.isOut(p)) return fail('not_attacker');
    if (!this.table.length && p !== this.attacker) return fail('not_your_turn');
    if (new Set(cards).size !== cards.length || !cards.every((c) => this.hand(p).includes(c)))
      return fail('not_in_hand');
    const room = this.limit - this.table.length;
    const coverRoom = this.taking ? Infinity : this.hand(this.defender).length - this.open().length;
    if (cards.length > Math.min(room, coverRoom)) return fail('table_full');
    const ranks = this.ranksOnTable();
    const ev: DurakEvent[] = [];
    let legal: boolean;
    if (!this.table.length) legal = cards.every((c) => rankOf(c) === rankOf(cards[0]));
    else legal = cards.every((c) => ranks.has(rankOf(c)));
    if (!legal && !this.cheating) return fail('illegal');
    takeFromHand(this.hand(p), cards);
    for (const c of cards) {
      const t: Pair = { a: c, by: p, d: null };
      this.table.push(t);
      if (!legal) {
        const entry = this.cheats.record({
          pid: p,
          legal: false,
          info: { kind: 'attack', card: c },
          undo: () => {
            // the card goes back, together with a defense card that may lie on it
            const i = this.table.indexOf(t);
            if (i >= 0) this.table.splice(i, 1);
            this.hand(p).push(c);
            if (t.d) {
              this.hand(t.dBy || this.defender).push(t.d);
              t.d = null;
            }
          },
        });
        t.aCheat = entry.id;
      }
    }
    this.passed = new Set();
    ev.push({ e: 'attack', pid: p, cards });
    return ok(ev);
  }

  /** Defender beats the attack card at table index `i` with `card`. */
  defend(p: string, i: number, card: Card): MoveResult {
    if (this.over) return fail('over');
    if (p !== this.defender) return fail('not_defender');
    if (this.taking) return fail('taking');
    const t = this.table[i];
    if (!t || t.d) return fail('no_target');
    if (!this.hand(p).includes(card)) return fail('not_in_hand');
    const legal = beats(t.a, card, this.trump);
    if (!legal && !this.cheating) return fail('illegal');
    takeFromHand(this.hand(p), [card]);
    t.d = card;
    t.dBy = p;
    if (!legal) {
      const entry = this.cheats.record({
        pid: p,
        legal: false,
        info: { kind: 'defend', card, on: t.a },
        undo: () => {
          if (t.d === card) {
            t.d = null;
            this.hand(p).push(card);
          }
        },
      });
      t.dCheat = entry.id;
    }
    this.passed = new Set();
    return ok([{ e: 'defend', pid: p, card, on: t.a }]);
  }

  /** "Schieben": the defender lays `card` (same rank) and the next player has to defend everything. */
  transfer(p: string, card: Card): MoveResult {
    if (this.over) return fail('over');
    if (!this.schieben) return fail('no_schieben');
    if (p !== this.defender) return fail('not_defender');
    if (this.taking) return fail('taking');
    if (!this.hand(p).includes(card)) return fail('not_in_hand');
    if (!this.transferCards(p).includes(card)) return fail('cant_transfer');
    takeFromHand(this.hand(p), [card]);
    this.table.push({ a: card, by: p, d: null });
    this.attacker = p;
    this.defender = this.nextActive(p);
    this.limit = Math.min(HAND_SIZE, this.hand(this.defender).length);
    this.passed = new Set();
    return ok([{ e: 'transfer', pid: p, card, to: this.defender }]);
  }

  take(p: string): MoveResult {
    if (this.over) return fail('over');
    if (p !== this.defender || this.taking) return fail('not_defender');
    if (!this.table.length) return fail('nothing_to_take');
    this.taking = true;
    this.passed = new Set();
    return ok([{ e: 'take', pid: p }]);
  }

  /** Attacker has nothing (more) to add ("Fertig"). */
  pass(p: string): MoveResult {
    if (this.over) return fail('over');
    if (!this.attackers().includes(p)) return fail('not_attacker');
    if (!this.table.length) return fail('must_lead');
    this.passed.add(p);
    return ok([{ e: 'pass', pid: p }]);
  }

  /** The bout can be closed: nothing open (or the defender takes) and all attackers are done. */
  boutDone(): boolean {
    if (!this.table.length) return false;
    if (!this.taking && this.open().length) return false;
    const att = this.attackers();
    return att.every((p) => this.passed.has(p)) || !this.roomForAttack() || !att.length;
  }

  /** "Schummel!" – accuser calls out the newest open cheat of somebody else. */
  accuse(accuser: string): MoveResult {
    if (!this.cheating || this.over) return fail('no_cheating');
    if (this.isOut(accuser)) return fail('out');
    const { caught } = this.cheats.accuse(accuser);
    if (caught) {
      const pen = this.penalty(caught.pid);
      this.passed = new Set();
      return ok([{ e: 'caught', pid: caught.pid, by: accuser, info: caught.info, penalty: pen }]);
    }
    const pen = this.penalty(accuser);
    return ok([{ e: 'false_alarm', pid: accuser, penalty: pen }]);
  }

  /** Penalty card: from the deck, or from the discard pile when the deck is empty. */
  penalty(p: string): number {
    const c = this.deck.length ? this.deck.shift() : this.discard.pop();
    if (c) this.hand(p).push(c);
    return c ? 1 : 0;
  }

  /** Closes the bout (call when boutDone() or when time ran out). */
  endBout(): MoveResult {
    if (this.over) return fail('over');
    const ev: DurakEvent[] = [];
    const cards = this.table.flatMap((t) => (t.d ? [t.a, t.d] : [t.a]));
    let next: string;
    if (this.taking || this.open().length) {
      this.hand(this.defender).push(...cards);
      ev.push({ e: 'took', pid: this.defender, n: cards.length });
      next = this.nextActive(this.defender);
    } else {
      this.discard.push(...cards);
      ev.push({ e: 'beaten', pid: this.defender, n: cards.length });
      next = this.defender;
    }
    const away = this.cheats.close();
    if (away.length)
      ev.push({ e: 'got_away', cheats: away.map((c) => ({ pid: c.pid, info: c.info })) });
    this.table = [];
    // refill: attacker first, the others clockwise, the defender last
    const order = [this.attacker];
    for (let q = this.nextActive(this.attacker); q !== this.attacker; q = this.nextActive(q))
      if (q !== this.defender) order.push(q);
    order.push(this.defender);
    for (const p of order) {
      const h = this.hand(p);
      while (h.length < HAND_SIZE && this.deck.length) h.push(this.deck.shift()!);
    }
    // who is out?
    if (!this.deck.length) {
      const gone = this.active().filter((p) => this.hand(p).length === 0);
      if (gone.length) {
        this.out.push(gone);
        ev.push({ e: 'out', pids: gone });
      }
    }
    const left = this.active();
    if (left.length <= 1) {
      this.over = true;
      this.durak = left[0] || null;
      ev.push({ e: 'over', durak: this.durak });
      return ok(ev);
    }
    if (this.isOut(next)) next = this.nextActive(next);
    this.startBout(next);
    ev.push({ e: 'bout', attacker: this.attacker, defender: this.defender });
    return ok(ev);
  }

  /** Final ranking: [{ pid, rank }] – first out = 1, the Dummkopf last. */
  ranking(): { pid: string; rank: number }[] {
    const out: { pid: string; rank: number }[] = [];
    let rank = 1;
    for (const g of this.out) {
      for (const pid of g) out.push({ pid, rank });
      rank += g.length;
    }
    if (this.durak) out.push({ pid: this.durak, rank });
    return out;
  }

  sorted(p: string): Card[] {
    return sortHand(this.hand(p), this.trump);
  }
}

const ok = (ev: DurakEvent[] = []): MoveResult => ({ ok: true, ev });
const fail = (error: string): MoveResult => ({ ok: false, error });
