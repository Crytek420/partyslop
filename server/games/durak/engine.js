import { rankOf, suitOf, sortHand, takeFromHand, CheatLog } from '../../cards.js';

export const HAND_SIZE = 6;

/** Whether card d beats card a (higher of the same suit, or a trump on a non-trump). */
export function beats(a, d, trump) {
  if (suitOf(d) === suitOf(a)) return rankOf(d) > rankOf(a);
  return suitOf(d) === trump;
}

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
 * With `cheating` on, illegal moves are allowed but recorded; other players can call
 * "Schummel!" until the bout ends. A caught cheat is undone and the cheater draws a penalty
 * card; a false accusation costs the accuser a penalty card.
 *
 * Methods return { ok: true, ev: [...] } or { ok: false, error }.
 */
export class DurakEngine {
  constructor(seats, { deck, cheating = false }) {
    this.seats = [...seats];
    this.cheating = cheating;
    this.deck = [...deck];
    this.trumpCard = this.deck[this.deck.length - 1];
    this.trump = suitOf(this.trumpCard);
    this.hands = new Map(this.seats.map((p) => [p, []]));
    this.discard = [];
    this.table = []; // [{ a, by, d, aCheat, dCheat }]
    this.passed = new Set();
    this.taking = false;
    this.out = []; // groups of pids in the order they went out
    this.cheats = new CheatLog();
    this.over = false;
    this.durak = null;
    this.bout = 0;
    for (let i = 0; i < HAND_SIZE; i++) for (const p of this.seats) if (this.deck.length) this.hands.get(p).push(this.deck.shift());
    // the lowest trump starts
    let first = this.seats[0];
    let low = 99;
    for (const p of this.seats) {
      for (const c of this.hands.get(p)) if (suitOf(c) === this.trump && rankOf(c) < low) { low = rankOf(c); first = p; }
    }
    this.startBout(first);
  }

  // ------------------------------------------------------------------ helpers

  hand(p) {
    return this.hands.get(p) || [];
  }

  isOut(p) {
    return this.out.some((g) => g.includes(p));
  }

  active() {
    return this.seats.filter((p) => !this.isOut(p));
  }

  nextActive(p) {
    const i = this.seats.indexOf(p);
    for (let k = 1; k <= this.seats.length; k++) {
      const q = this.seats[(i + k) % this.seats.length];
      if (!this.isOut(q)) return q;
    }
    return p;
  }

  /** Players who may throw in now: everybody except the defender who still has cards. */
  attackers() {
    return this.active().filter((p) => p !== this.defender && this.hand(p).length > 0);
  }

  ranksOnTable() {
    const r = new Set();
    for (const t of this.table) {
      r.add(rankOf(t.a));
      if (t.d) r.add(rankOf(t.d));
    }
    return r;
  }

  open() {
    return this.table.filter((t) => !t.d);
  }

  /** Room for another attack card. */
  roomForAttack() {
    if (this.table.length >= this.limit) return false;
    if (this.taking) return true;
    return this.open().length < this.hand(this.defender).length;
  }

  startBout(attacker) {
    this.bout++;
    this.attacker = attacker;
    this.defender = this.nextActive(attacker);
    this.table = [];
    this.passed = new Set();
    this.taking = false;
    this.limit = Math.min(HAND_SIZE, this.hand(this.defender).length);
    this.cheats.close();
  }

  /** Cards of p that can legally be played right now (for the phone UI). */
  legalCards(p) {
    if (this.over) return [];
    const h = this.hand(p);
    if (p === this.defender) {
      if (this.taking) return [];
      return h.filter((c) => this.open().some((t) => beats(t.a, c, this.trump)));
    }
    if (!this.attackers().includes(p) || !this.roomForAttack()) return [];
    if (!this.table.length) return p === this.attacker ? h : [];
    const ranks = this.ranksOnTable();
    return h.filter((c) => ranks.has(rankOf(c)));
  }

  // ------------------------------------------------------------------ moves

  /** Attacker leads (first cards of a bout) or anybody throws in. cards: [card, …] */
  attack(p, cards) {
    if (this.over) return fail('over');
    if (!Array.isArray(cards) || !cards.length) return fail('no_cards');
    if (p === this.defender || this.isOut(p)) return fail('not_attacker');
    if (!this.table.length && p !== this.attacker) return fail('not_your_turn');
    if (new Set(cards).size !== cards.length || !cards.every((c) => this.hand(p).includes(c))) return fail('not_in_hand');
    const room = this.limit - this.table.length;
    const coverRoom = this.taking ? Infinity : this.hand(this.defender).length - this.open().length;
    if (cards.length > Math.min(room, coverRoom)) return fail('table_full');
    const ranks = this.ranksOnTable();
    const ev = [];
    let legal;
    if (!this.table.length) legal = cards.every((c) => rankOf(c) === rankOf(cards[0]));
    else legal = cards.every((c) => ranks.has(rankOf(c)));
    if (!legal && !this.cheating) return fail('illegal');
    takeFromHand(this.hand(p), cards);
    for (const c of cards) {
      const t = { a: c, by: p, d: null };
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
  defend(p, i, card) {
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

  take(p) {
    if (this.over) return fail('over');
    if (p !== this.defender || this.taking) return fail('not_defender');
    if (!this.table.length) return fail('nothing_to_take');
    this.taking = true;
    this.passed = new Set();
    return ok([{ e: 'take', pid: p }]);
  }

  /** Attacker has nothing (more) to add ("Fertig"). */
  pass(p) {
    if (this.over) return fail('over');
    if (!this.attackers().includes(p)) return fail('not_attacker');
    if (!this.table.length) return fail('must_lead');
    this.passed.add(p);
    return ok([{ e: 'pass', pid: p }]);
  }

  /** The bout can be closed: nothing open (or the defender takes) and all attackers are done. */
  boutDone() {
    if (!this.table.length) return false;
    if (!this.taking && this.open().length) return false;
    const att = this.attackers();
    return att.every((p) => this.passed.has(p)) || !this.roomForAttack() || !att.length;
  }

  /** "Schummel!" – accuser calls out the newest open cheat of somebody else. */
  accuse(accuser) {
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
  penalty(p) {
    const c = this.deck.length ? this.deck.shift() : this.discard.pop();
    if (c) this.hand(p).push(c);
    return c ? 1 : 0;
  }

  /** Closes the bout (call when boutDone() or when time ran out). */
  endBout() {
    if (this.over) return fail('over');
    const ev = [];
    const cards = this.table.flatMap((t) => (t.d ? [t.a, t.d] : [t.a]));
    let next;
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
    if (away.length) ev.push({ e: 'got_away', cheats: away.map((c) => ({ pid: c.pid, info: c.info })) });
    this.table = [];
    // refill: attacker first, the others clockwise, the defender last
    const order = [this.attacker];
    for (let q = this.nextActive(this.attacker); q !== this.attacker; q = this.nextActive(q)) if (q !== this.defender) order.push(q);
    order.push(this.defender);
    for (const p of order) {
      const h = this.hand(p);
      while (h.length < HAND_SIZE && this.deck.length) h.push(this.deck.shift());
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
  ranking() {
    const out = [];
    let rank = 1;
    for (const g of this.out) {
      for (const pid of g) out.push({ pid, rank });
      rank += g.length;
    }
    if (this.durak) out.push({ pid: this.durak, rank });
    return out;
  }

  sorted(p) {
    return sortHand(this.hand(p), this.trump);
  }
}

const ok = (ev = []) => ({ ok: true, ev });
const fail = (error) => ({ ok: false, error });
