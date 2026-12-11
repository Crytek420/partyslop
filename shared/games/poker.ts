/** Quiz Poker: no-limit hold'em where the "hand" is a guess. */

export type PokerAction = 'fold' | 'check' | 'call' | 'raise' | 'allin';

export interface PokerSettings {
  startChips: number;
  bigBlind: number;
  /** blinds rise every n hands (0 = never) */
  blindEvery: number;
  maxHands: number;
  guessTime: number;
  actionTime: number;
  sets: string[];
}

/** What the player to act may do. */
export interface BetOptions {
  toCall: number;
  canCheck: boolean;
  canRaise: boolean;
  minTarget: number;
  maxTarget: number;
  highest: number;
  bet: number;
  chips: number;
}

export interface Pot {
  amount: number;
  eligible: string[];
}

export interface PotResult extends Pot {
  winners: string[];
}

export interface HandResult {
  showdown: boolean;
  pots: PotResult[];
  /** pid → chips won */
  won: Record<string, number>;
}

export interface SeatView {
  pid: string;
  chips: number;
  bet: number;
  total: number;
  folded: boolean;
  allIn: boolean;
  out: boolean;
  inHand: boolean;
  guessed: boolean;
  /** only at the showdown */
  guess: number | null;
  dealer: boolean;
  sb: boolean;
  bb: boolean;
  turn: boolean;
}

export type PokerPhase =
  | 'init'
  | 'intro'
  | 'guess'
  | 'bet'
  | 'runout'
  | 'reveal'
  | 'showdown'
  | 'win'
  | 'done';

/** The last action at the table. */
export interface ActionLog {
  pid: string;
  action: PokerAction;
  amount: number;
  /** timed out */
  auto: boolean;
}

export type PokerHostView =
  | { screen: 'intro'; key: string; endsAt: number; s: PokerSettings; players: number }
  | {
      screen: 'table';
      key: string;
      hand: number;
      maxHands: number;
      sb: number;
      bb: number;
      nextBlindsIn: number | null;
      phase: PokerPhase;
      question: {
        text: string;
        unit: string;
        year?: boolean;
        set: { title: string; icon: string };
      };
      hints: string[];
      answer: number | null;
      info: string | null;
      seats: SeatView[];
      pot: number;
      guessEndsAt: number | null;
      turn: { pid: string; endsAt: number } | null;
      log: ActionLog | null;
      result: HandResult | null;
    };

/** What every in-hand phone view shows. */
export interface PokerHandInfo {
  hand: number;
  chips: number;
  bet: number;
  pot: number;
  question: string;
  unit: string;
  /** the answer is a year: format without thousands separator */
  year?: boolean;
  hints: string[];
  guess: number | null;
  folded: boolean;
  allIn: boolean;
}

export type PokerPlayerView =
  | { screen: 'intro'; key: string; startChips: number }
  | { screen: 'watch'; key: string }
  | { screen: 'out'; key: string; outHand: number | null }
  | { screen: 'wait'; key: string }
  | (PokerHandInfo & { screen: 'guess'; key: string; endsAt: number })
  | (PokerHandInfo & {
      screen: 'result';
      key: string;
      answer: number;
      won: number;
      showdown: boolean;
    })
  | (PokerHandInfo & {
      screen: 'bet';
      key: string;
      myTurn: boolean;
      turnPid: string | null;
      endsAt: number | null;
      options: BetOptions | null;
      bb: number;
      error: string | null;
      /** changes with every action (the phone rebuilds its buttons) */
      seq: string;
    });

export type PokerHostEvent =
  | { e: 'blinds'; bb: number }
  | { e: 'action'; pid: string; action: PokerAction; amount: number }
  | { e: 'hint'; n: number }
  | { e: 'busted'; pid: string }
  | { e: 'guessed'; pid: string };

export type PokerMsg =
  | { a: 'guess'; value: number }
  | { a: 'act'; action: PokerAction; amount?: number };

export type PokerTypes = {
  host: PokerHostView;
  player: PokerPlayerView;
  hostEvent: PokerHostEvent;
  playerMsg: PokerMsg;
};
