/**
 * No-limit hold'em betting engine without cards: hands are numeric guesses, the closest guess
 * wins at showdown. Pure logic, no I/O – driven by server/games/poker/index.ts.
 *
 * Streets: 0 = after the question, 1 = after hint 1, 2 = after hint 2, then showdown.
 */
import type { BetOptions, Pot, PotResult } from '../../../shared/games/poker.ts';

export interface Seat {
  pid: string;
  chips: number;
  /** bet in the current street */
  bet: number;
  /** total put into the pot this hand */
  total: number;
  folded: boolean;
  allIn: boolean;
  /** eliminated */
  out: boolean;
  /** the hand in which the player was eliminated */
  outHand: number | null;
  inHand: boolean;
  acted: boolean;
  guess: number | null;
  startChips: number;
  handStartChips?: number;
}

export type ActResult =
  | { ok: false; error: string; result?: undefined }
  | { ok: true; result: 'next' | 'street' | 'win'; error?: undefined };

export class PokerTable {
  seats: Seat[];
  sb: number;
  bb: number;
  dealer = -1;
  handNo = 0;
  street = 0;
  highest = 0;
  minRaise: number;
  toAct = -1;
  sbIdx = -1;
  bbIdx = -1;

  constructor(
    pids: string[],
    {
      startChips,
      smallBlind,
      bigBlind,
    }: { startChips: number; smallBlind: number; bigBlind: number },
  ) {
    this.seats = pids.map((pid) => ({
      pid,
      chips: startChips,
      bet: 0, // bet in the current street
      total: 0, // total put into the pot this hand
      folded: false,
      allIn: false,
      out: false, // eliminated
      outHand: null,
      inHand: false,
      acted: false,
      guess: null,
      startChips,
    }));
    this.sb = smallBlind;
    this.bb = bigBlind;
    this.minRaise = bigBlind;
  }

  seat(pid: string): Seat | null {
    return this.seats.find((s) => s.pid === pid) || null;
  }

  alive(): Seat[] {
    return this.seats.filter((s) => !s.out);
  }

  /** Players still contesting the pot. */
  contenders(): Seat[] {
    return this.seats.filter((s) => s.inHand && !s.folded);
  }

  /** Players that can still act (not folded, not all-in). */
  active(): Seat[] {
    return this.seats.filter((s) => s.inHand && !s.folded && !s.allIn);
  }

  pot(): number {
    return this.seats.reduce((a, s) => a + s.total, 0);
  }

  totalChips(): number {
    return this.seats.reduce((a, s) => a + s.chips + s.total, 0);
  }

  next(i: number, pred: (s: Seat) => boolean): number {
    const n = this.seats.length;
    for (let k = 1; k <= n; k++) {
      const j = (((i + k) % n) + n) % n;
      if (pred(this.seats[j])) return j;
    }
    return -1;
  }

  pay(s: Seat, amount: number): number {
    const a = Math.max(0, Math.min(amount, s.chips));
    s.chips -= a;
    s.bet += a;
    s.total += a;
    if (s.chips === 0) s.allIn = true;
    return a;
  }

  setBlinds(sb: number, bb: number) {
    this.sb = sb;
    this.bb = bb;
  }

  /** Starts a new hand: moves the button, posts blinds. Returns false if fewer than 2 players are left. */
  startHand(): boolean {
    const alive = this.alive();
    if (alive.length < 2) return false;
    this.handNo++;
    for (const s of this.seats) {
      Object.assign(s, {
        bet: 0,
        total: 0,
        folded: false,
        allIn: false,
        acted: false,
        guess: null,
        inHand: !s.out,
      });
      s.handStartChips = s.chips;
    }
    this.dealer = this.next(this.dealer, (s) => s.inHand);
    if (alive.length === 2) {
      // heads-up: the dealer posts the small blind
      this.sbIdx = this.dealer;
      this.bbIdx = this.next(this.dealer, (s) => s.inHand);
    } else {
      this.sbIdx = this.next(this.dealer, (s) => s.inHand);
      this.bbIdx = this.next(this.sbIdx, (s) => s.inHand);
    }
    this.pay(this.seats[this.sbIdx], this.sb);
    this.pay(this.seats[this.bbIdx], this.bb);
    this.street = 0;
    this.highest = Math.max(...this.seats.map((s) => s.bet));
    this.minRaise = this.bb;
    this.toAct = -1;
    return true;
  }

  /** Folds everybody who did not submit a guess (unless nobody guessed – then everyone plays on and splits). */
  foldMissingGuesses() {
    const inHand = this.seats.filter((s) => s.inHand && !s.folded);
    if (!inHand.some((s) => s.guess != null)) return;
    for (const s of inHand) if (s.guess == null) s.folded = true;
  }

  /** Begins betting for a street. Returns true when the street needs no action at all. */
  beginStreet(street: number): boolean {
    this.street = street;
    if (street > 0) {
      for (const s of this.seats) {
        s.bet = 0;
        s.acted = false;
      }
      this.highest = 0;
      this.minRaise = this.bb;
    }
    // preflop: first player after the big blind; later streets: first after the dealer
    const from = street === 0 ? this.bbIdx : this.dealer;
    this.toAct = this.next(from, (s) => s.inHand && !s.folded && !s.allIn);
    if (this.bettingDone()) {
      this.toAct = -1;
      return true;
    }
    return false;
  }

  bettingDone(): boolean {
    if (this.contenders().length <= 1) return true;
    const act = this.active();
    if (act.length === 0) return true;
    if (act.length === 1 && act[0].bet >= this.highest) return true;
    return act.every((s) => s.acted && s.bet === this.highest);
  }

  /** Options for the player to act. */
  options(pid: string): BetOptions | null {
    const i = this.toAct;
    if (i < 0 || this.seats[i].pid !== pid) return null;
    const s = this.seats[i];
    const toCall = Math.min(this.highest - s.bet, s.chips);
    const maxTarget = s.bet + s.chips;
    const minTarget = Math.min(this.highest + this.minRaise, maxTarget);
    return {
      toCall,
      canCheck: this.highest === s.bet,
      // raising only makes sense if somebody else can still respond
      canRaise: maxTarget > this.highest && this.active().some((o) => o !== s),
      minTarget,
      maxTarget,
      highest: this.highest,
      bet: s.bet,
      chips: s.chips,
    };
  }

  /**
   * Applies an action. Returns { ok, error?, result } with result:
   *  'next'  – next player has to act (this.toAct)
   *  'street' – betting round finished
   *  'win'   – everybody else folded
   */
  act(pid: string, action: string, amount?: unknown): ActResult {
    const i = this.toAct;
    if (i < 0) return { ok: false, error: 'not_betting' };
    const s = this.seats[i];
    if (s.pid !== pid) return { ok: false, error: 'not_your_turn' };
    const toCall = this.highest - s.bet;
    let target: number | null = null;
    switch (action) {
      case 'fold':
        s.folded = true;
        break;
      case 'check':
        if (toCall > 0) return { ok: false, error: 'cannot_check' };
        break;
      case 'call':
        if (toCall <= 0) break; // treated as check
        this.pay(s, toCall);
        break;
      case 'allin':
        target = s.bet + s.chips;
        break;
      case 'raise': {
        const want = Math.floor(Number(amount));
        if (!Number.isFinite(want)) return { ok: false, error: 'bad_amount' };
        if (want >= s.bet + s.chips) target = s.bet + s.chips;
        else if (want < this.highest + this.minRaise)
          return { ok: false, error: 'raise_too_small' };
        else target = want;
        break;
      }
      default:
        return { ok: false, error: 'bad_action' };
    }
    if (target !== null) {
      if (target <= this.highest) {
        // an all-in that doesn't even reach the current bet is just a (partial) call
        this.pay(s, target - s.bet);
      } else {
        const raiseBy = target - this.highest;
        this.pay(s, target - s.bet);
        if (raiseBy >= this.minRaise) this.minRaise = raiseBy;
        this.highest = target;
        // everyone else has to respond to the raise
        for (const o of this.seats)
          if (o !== s && o.inHand && !o.folded && !o.allIn) o.acted = false;
      }
    }
    s.acted = true;
    if (this.contenders().length <= 1) {
      this.toAct = -1;
      return { ok: true, result: 'win' };
    }
    if (this.bettingDone()) {
      this.toAct = -1;
      return { ok: true, result: 'street' };
    }
    this.toAct = this.next(
      i,
      (o) => o.inHand && !o.folded && !o.allIn && (!o.acted || o.bet < this.highest),
    );
    return { ok: true, result: 'next' };
  }

  /** Splits the pot into main & side pots. */
  pots(): Pot[] {
    const contrib = this.seats.filter((s) => s.total > 0);
    const levels = [...new Set(contrib.map((s) => s.total))].sort((a, b) => a - b);
    const pots: Pot[] = [];
    let prev = 0;
    for (const level of levels) {
      const amount = contrib.reduce(
        (a, s) => a + Math.min(s.total, level) - Math.min(s.total, prev),
        0,
      );
      const eligible = this.seats
        .filter((s) => s.inHand && !s.folded && s.total >= level)
        .map((s) => s.pid);
      if (amount > 0) {
        if (eligible.length === 0 && pots.length) pots[pots.length - 1].amount += amount;
        else if (eligible.length) {
          const last = pots[pots.length - 1];
          if (last && last.eligible.join() === eligible.join()) last.amount += amount;
          else pots.push({ amount, eligible });
        } else {
          // only folded players contributed this much: give it to the best remaining contenders
          pots.push({ amount, eligible: this.contenders().map((x) => x.pid) });
        }
      }
      prev = level;
    }
    return pots;
  }

  /**
   * Distributes the pot. With `answer` = showdown (closest guess wins each pot), without it the
   * last remaining player takes everything. Returns [{ amount, eligible, winners }].
   */
  settle(answer: number | null = null): PotResult[] {
    const order: string[] = [];
    // odd chips go to the first winner left of the dealer
    for (let k = 1; k <= this.seats.length; k++)
      order.push(this.seats[(this.dealer + k) % this.seats.length].pid);
    const results: PotResult[] = [];
    if (answer === null) {
      const winner = this.contenders()[0];
      const amount = this.pot();
      winner.chips += amount;
      results.push({ amount, eligible: [winner.pid], winners: [winner.pid] });
    } else {
      for (const pot of this.pots()) {
        const elig = pot.eligible.map((pid) => this.seat(pid)!);
        const withGuess = elig.filter((s) => s.guess != null);
        let winners: Seat[];
        if (withGuess.length) {
          const best = Math.min(...withGuess.map((s) => Math.abs(s.guess! - answer)));
          winners = withGuess.filter((s) => Math.abs(s.guess! - answer) === best);
        } else winners = elig;
        winners.sort((a, b) => order.indexOf(a.pid) - order.indexOf(b.pid));
        const share = Math.floor(pot.amount / winners.length);
        let rest = pot.amount - share * winners.length;
        for (const w of winners) {
          w.chips += share + (rest > 0 ? 1 : 0);
          rest--;
        }
        results.push({ ...pot, winners: winners.map((w) => w.pid) });
      }
    }
    for (const s of this.seats) {
      s.total = 0;
      s.bet = 0;
    }
    return results;
  }

  /** Marks busted players as out. Returns the newly eliminated seats. */
  eliminate(): Seat[] {
    const busted: Seat[] = [];
    for (const s of this.seats) {
      if (!s.out && s.inHand && s.chips === 0) {
        s.out = true;
        s.outHand = this.handNo;
        busted.push(s);
      }
    }
    return busted;
  }
}
