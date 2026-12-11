/** Zeitstrahl: sort historical events into your own timeline (Song Quiz's timeline mode, with history). */

export interface ZeitSettings {
  rounds: number;
  /** cards needed to win */
  target: number;
  answerTime: number;
  sets: string[];
}

/** An event card. `year` < 0 is BC. */
export interface ZeitCard {
  key: string;
  text: string;
  year: number;
}

/** The revealed card: plus the fun fact. */
export interface ZeitRevealCard extends ZeitCard {
  info: string;
}

/** A player's result of one round. */
export interface ZeitResult {
  correct: boolean;
  bought: boolean;
  /** where the card was placed and the years around it */
  slot?: number;
  between?: [number | null, number | null];
  /** the optional exact-year guess */
  guess?: number;
  /** got a coin for the year guess */
  token: boolean;
}

export interface ZeitPlayerInfo {
  pid: string;
  cards: number;
  tokens: number;
  answered: boolean;
  guessed: boolean;
  result: ZeitResult | null;
}

interface ZeitBase {
  round: number;
  rounds: number;
  target: number;
}

export interface ZeitSet {
  title: string;
  icon: string;
}

export type ZeitHostView =
  | (ZeitBase & { screen: 'intro'; key: string; endsAt: number })
  | (ZeitBase & {
      screen: 'place';
      key: string;
      players: ZeitPlayerInfo[];
      set: ZeitSet;
      event: string;
      endsAt: number;
    })
  | (ZeitBase & {
      screen: 'reveal';
      key: string;
      players: ZeitPlayerInfo[];
      set: ZeitSet;
      card: ZeitRevealCard;
      winners: string[];
    });

interface ZeitPlayerBase extends ZeitBase {
  tokens: number;
  timeline: ZeitCard[];
}

export type ZeitPlayerView =
  | { screen: 'wait'; key: string }
  | { screen: 'intro'; key: string; target: number; timeline: ZeitCard[]; tokens: number }
  | (ZeitPlayerBase & {
      screen: 'place';
      key: string;
      event: string;
      endsAt: number;
      placed: number | null;
      guess: number | null;
      bought: boolean;
      decade: number | null;
      costs: { buy: number; decade: number };
    })
  | (ZeitPlayerBase & {
      screen: 'reveal';
      key: string;
      card: ZeitRevealCard;
      result: ZeitResult | null;
    });

export type ZeitMsg =
  | { a: 'place'; slot: number }
  | { a: 'guess'; year: number }
  | { a: 'buy' }
  | { a: 'decade' };

export type ZeitTypes = {
  host: ZeitHostView;
  player: ZeitPlayerView;
  hostEvent: { e: ZeitMsg['a']; pid: string };
  playerMsg: ZeitMsg;
};

/** Coins: start, max, prices. */
export const START_TOKENS = 2;
export const MAX_TOKENS = 5;
export const BUY_COST = 3;
export const DECADE_COST = 1;
/** A year guess this close (±) earns a coin. */
export const GUESS_TOLERANCE = 2;

/** The first year of the decade of `year` (−44 → −50, 1989 → 1980). */
export const decadeOf = (year: number) => Math.floor(year / 10) * 10;
