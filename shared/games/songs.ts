/** Song Quiz: place songs in your timeline (or guess the year), name title and artist. */

export type SongMode = 'timeline' | 'year';

export interface SongSettings {
  mode: SongMode;
  rounds: number;
  /** timeline mode: cards needed to win */
  target: number;
  clipTime: number;
  startAt: 'auto' | 'start' | 'random';
  sets: string[];
}

/** A song card in a timeline. */
export interface SongCard {
  key: string;
  artist: string;
  title: string;
  year: number;
}

export interface Named {
  title: boolean;
  artist: boolean;
  typedTitle: string;
  typedArtist: string;
}

/** A player's result of one round. */
export interface SongResult {
  correct: boolean;
  points: number;
  /** got a token for naming the song */
  token: boolean;
  named: Named | null;
  bought: boolean;
  /** timeline: where the card was placed and the years around it */
  slot?: number;
  between?: [number | null, number | null];
  /** year mode */
  guess?: number;
  diff?: number;
}

/** Where the TV plays the song from. */
export type SongSource =
  | { type: 'file'; url: string; duration: number | null }
  | { type: 'youtube'; videoId: string; duration: number | null };

export interface SongPlayerInfo {
  pid: string;
  cards: number;
  timeline: number[];
  tokens: number;
  points: number;
  answered: boolean;
  named: boolean;
  result: SongResult | null;
}

interface SongBase {
  mode: SongMode;
  round: number;
  rounds: number;
  target: number;
}

export type SongHostView =
  | (SongBase & { screen: 'intro'; key: string; endsAt: number })
  | (SongBase & {
      screen: 'listen';
      key: string;
      players: SongPlayerInfo[];
      list: { title: string; icon: string };
      source: SongSource | null;
      startAt: number | null;
      clip: number;
      endsAt: number;
    })
  | (SongBase & {
      screen: 'reveal';
      key: string;
      players: SongPlayerInfo[];
      list: { title: string; icon: string };
      song: SongCard;
      winners: string[];
    });

interface SongPlayerBase extends SongBase {
  tokens: number;
  timeline: SongCard[];
  points: number;
}

/** While the song plays: place it (timeline) or guess the year. */
interface SongAnswer extends SongPlayerBase {
  key: string;
  endsAt: number;
  placed: number | null;
  guess: number | null;
  bought: boolean;
  decade: number | null;
  named: boolean;
  costs: { buy: number; decade: number };
}

export type SongPlayerView =
  | { screen: 'wait'; key: string }
  | {
      screen: 'intro';
      key: string;
      mode: SongMode;
      target: number;
      timeline: SongCard[];
      tokens: number;
    }
  | (SongAnswer & { screen: 'place' })
  | (SongAnswer & { screen: 'year' })
  | (SongPlayerBase & { screen: 'reveal'; key: string; song: SongCard; result: SongResult | null });

export type SongMsg =
  | { a: 'place'; slot: number }
  | { a: 'year'; value: number }
  | { a: 'name'; title: string; artist: string }
  | { a: 'buy' }
  | { a: 'decade' };

export type SongTypes = {
  host: SongHostView;
  player: SongPlayerView;
  hostEvent: { e: SongMsg['a']; pid: string };
  playerMsg: SongMsg;
};
