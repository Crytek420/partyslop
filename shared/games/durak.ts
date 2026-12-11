/** Dummkopf (Durak, throw-in variant) – optionally with pushing on ("Schieben") and cheating ("Schummeln"). */

/** A card: "<rank><suit>", e.g. "10H", "14S" (Ass). */
export type Card = string;

/** Whether card d beats card a (higher of the same suit, or a trump on a non-trump). Used by server and phone. */
export function beats(a: Card, d: Card, trump: string): boolean {
  if (d.slice(-1) === a.slice(-1)) return parseInt(d, 10) > parseInt(a, 10);
  return d.slice(-1) === trump;
}

export interface DurakSettings {
  cheating: boolean;
  /** "Schieben": the defender may pass the attack on with a card of the same rank */
  schieben: boolean;
  actionTime: number;
}

/** What a cheat was (shown when it is caught or got away). */
export type CheatInfo = { kind: 'attack'; card: Card } | { kind: 'defend'; card: Card; on: Card };

/** Events of the rules engine (TV log, sounds, phone toasts). */
export type DurakEvent =
  | { e: 'attack'; pid: string; cards: Card[] }
  | { e: 'defend'; pid: string; card: Card; on: Card }
  | { e: 'take'; pid: string }
  /** pid pushed the attack on to `to` with `card` ("Schieben") */
  | { e: 'transfer'; pid: string; card: Card; to: string }
  | { e: 'pass'; pid: string }
  | { e: 'caught'; pid: string; by: string; info: CheatInfo | null; penalty: number }
  | { e: 'false_alarm'; pid: string; penalty: number }
  | { e: 'took'; pid: string; n: number }
  | { e: 'beaten'; pid: string; n: number }
  | { e: 'got_away'; cheats: { pid: string; info: CheatInfo | null }[] }
  | { e: 'out'; pids: string[] }
  | { e: 'over'; durak: string | null }
  | { e: 'bout'; attacker: string; defender: string };

export interface DurakSeat {
  pid: string;
  /** cards in hand */
  n: number;
  role: 'attacker' | 'defender' | null;
  passed: boolean;
  /** final place when out */
  out: number | null;
  online: boolean;
}

/** A pair on the table: attack card and (maybe) the card that beats it. */
export interface TablePair {
  a: Card;
  d: Card | null;
  by: string;
}

export interface DurakTable {
  key: string;
  seats: DurakSeat[];
  table: TablePair[];
  trumpCard: Card;
  trump: string;
  deck: number;
  discard: number;
  attacker: string;
  defender: string;
  taking: boolean;
  limit: number;
  bout: number;
  cheating: boolean;
  schieben: boolean;
  endsAt: number;
  closing: boolean;
}

export interface DurakEnd {
  screen: 'end';
  key: string;
  durak: string | null;
  ranking: { pid: string; rank: number }[];
  hand: Card[];
}

interface Intro {
  screen: 'intro';
  key: string;
  cheating: boolean;
  schieben: boolean;
  trumpCard: Card;
  players: number;
}

export type DurakHostView =
  | (Intro & { endsAt: number })
  | (DurakTable & { screen: 'table'; log: DurakEvent[] })
  | DurakEnd;

export type DurakPlayerView =
  | (Intro & { hand: Card[] })
  | (DurakTable & {
      screen: 'table';
      hand: Card[];
      /** cards that may be played now */
      legal: Card[];
      canTake: boolean;
      /** cards the defender can push the attack on with ("Schieben") */
      transfer: Card[];
      canPass: boolean;
      canAttack: boolean;
      canAccuse: boolean;
    })
  | DurakEnd;

export type DurakMsg =
  | { a: 'attack'; cards: Card[] }
  | { a: 'defend'; i: number; card: Card }
  | { a: 'transfer'; card: Card }
  | { a: 'take' }
  | { a: 'pass' }
  | { a: 'accuse' };

export type DurakTypes = {
  host: DurakHostView;
  player: DurakPlayerView;
  hostEvent: DurakEvent;
  playerEvent: DurakEvent | { e: 'error'; error: string };
  playerMsg: DurakMsg;
};
