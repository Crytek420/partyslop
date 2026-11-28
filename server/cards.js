import { shuffle } from './util.js';

/**
 * Generic card game helpers. A card is a string "<rank><suit>": rank 2–14 (11 Bube, 12 Dame,
 * 13 König, 14 Ass), suit S ♠ / H ♥ / D ♦ / C ♣. Jokers are "0J".
 */
export const SUITS = ['S', 'H', 'D', 'C'];

export const rankOf = (c) => parseInt(c, 10);
export const suitOf = (c) => c.slice(-1);
export const isCard = (c) => typeof c === 'string' && /^(?:[2-9]|1[0-4])[SHDC]$|^0J$/.test(c);

/** A full deck. Durak: { minRank: 6 } (36 cards), Skat: { minRank: 7 } (32 cards). */
export function createDeck({ minRank = 2, maxRank = 14, suits = SUITS, copies = 1, jokers = 0 } = {}) {
  const deck = [];
  for (let k = 0; k < copies; k++) {
    for (const s of suits) for (let r = minRank; r <= maxRank; r++) deck.push(`${r}${s}`);
  }
  for (let j = 0; j < jokers; j++) deck.push('0J');
  return deck;
}

export const shuffledDeck = (opts) => shuffle(createDeck(opts));

/** Sorts a hand by suit (trump last) and rank. */
export function sortHand(hand, trump = null) {
  const order = (c) => (suitOf(c) === trump ? 10 : SUITS.indexOf(suitOf(c))) * 100 + rankOf(c);
  return [...hand].sort((a, b) => order(a) - order(b));
}

/** Removes the cards from the hand (in place). Returns false (and changes nothing) if one is missing. */
export function takeFromHand(hand, cards) {
  const idx = [];
  for (const c of cards) {
    const i = hand.findIndex((x, j) => x === c && !idx.includes(j));
    if (i < 0) return false;
    idx.push(i);
  }
  for (const i of idx.sort((a, b) => b - a)) hand.splice(i, 1);
  return true;
}

/**
 * Cheat tracking for games with a "Schummeln" mode: illegal moves are allowed but recorded.
 * Other players may call "Schummel!" while the move is still open (e.g. until the table is
 * cleared). A correct accusation undoes the move and punishes the cheater; a wrong one
 * punishes the accuser – the game decides how (via the callbacks of each entry).
 */
export class CheatLog {
  constructor() {
    this.entries = [];
    this.seq = 0;
  }

  /** Records a move. `undo` is called when the cheat is caught. Returns the entry. */
  record({ pid, legal, info = null, undo = null }) {
    const e = { id: ++this.seq, pid, legal, info, undo, caught: false, at: Date.now() };
    this.entries.push(e);
    return e;
  }

  /** Open (not yet caught) cheats, newest first. */
  openCheats() {
    return this.entries.filter((e) => !e.legal && !e.caught).reverse();
  }

  /**
   * Someone calls "Schummel!". Catches the newest open cheat of somebody else (optionally of
   * `target`). Returns { caught: entry } or { caught: null } for a false accusation.
   */
  accuse(accuser, target = null) {
    const e = this.openCheats().find((x) => x.pid !== accuser && (target === null || x.pid === target));
    if (!e) return { caught: null };
    e.caught = true;
    e.undo?.();
    return { caught: e };
  }

  /** Ends the scope (e.g. table cleared): returns the cheats that got away and forgets everything. */
  close() {
    const away = this.entries.filter((e) => !e.legal && !e.caught);
    this.entries = [];
    return away;
  }
}
