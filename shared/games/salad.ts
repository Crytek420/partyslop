/**
 * Wortsalat: everybody answers icebreakers, the sentences are cut into word tiles and dealt to the
 * other players, who answer real questions with them. Two answers face off, everybody else votes;
 * an answer made of words from three different players earns the MIX bonus.
 */
import type { Standing } from './common.ts';

export interface SaladSettings {
  rounds: number;
  writeTime: number;
  buildTime: number;
  voteTime: number;
  /** a last round where everybody answers the same question */
  finalRound: boolean;
  sets: string[];
}

export interface SaladPoints {
  vote: number;
  win: number;
  sweep: number;
  /** answer uses words of ≥ mixAuthors different players */
  mix: number;
  /** every author whose words are in a winning answer */
  supplier: number;
  finalVote: number;
}

/** A word or punctuation tile on a phone. `by` = author (null = from the question or the reserve). */
export interface Tile {
  id: string;
  text: string;
  by: string | null;
}

/** A word of a finished answer, with its author (shown in the result). */
export interface Word {
  text: string;
  by: string | null;
}

export interface VoteOption {
  id: number;
  /** null = censored or no answer */
  text: string | null;
  censored: boolean;
}

interface Base {
  key: string;
  round: number;
  rounds: number;
  final: boolean;
}

export interface SaladVote extends Base {
  screen: 'vote';
  duel: number;
  duels: number;
  question: string;
  endsAt: number;
}

export interface SaladResult extends Base {
  screen: 'result';
  question: string;
  options: {
    pid: string;
    text: string | null;
    words: Word[];
    censored: boolean;
    voters: string[];
    audience: number;
    points: number;
    /** got the MIX bonus */
    mix: boolean;
  }[];
  /** authors of the words in the winning answer and what they earned for it */
  suppliers: { pid: string; points: number }[];
  sweep: string | null;
  forfeit: boolean;
}

interface Intro {
  screen: 'intro';
  key: string;
  rounds: number;
  finalRound: boolean;
  points: SaladPoints;
  minWords: number;
  mixAuthors: number;
}

interface Write extends Base {
  screen: 'write';
  endsAt: number;
}

interface Build extends Base {
  screen: 'build';
  endsAt: number;
}

/** A phone's vote screen (the audience gets the same with mine = -1). */
type PlayerVote = SaladVote & {
  options: VoteOption[];
  mine: number;
  canVote: boolean;
  vote: number | null;
};

export type SaladHostView =
  | (Intro & { endsAt: number })
  | (Write & { players: string[]; done: string[] })
  | (Build & { players: string[]; done: string[]; words: number })
  | (SaladVote & { options: VoteOption[]; voters: string[]; done: string[]; audience: number })
  | SaladResult
  | { screen: 'scores'; key: string; standings: Standing[]; last: boolean };

export type SaladPlayerView =
  | Intro
  | (Write & {
      max: number;
      minWords: number;
      current: { i: number; prompt: string } | null;
      count: number;
      answered: number;
    })
  | (Build & {
      maxTiles: number;
      mixAuthors: number;
      /** the tiles dealt to this player (words of the others' icebreakers) */
      hand: Tile[];
      current: {
        i: number;
        question: string;
        /** the words of the question, usable as tiles */ qTiles: Tile[];
      } | null;
      count: number;
      answered: number;
    })
  | PlayerVote
  | (SaladResult & { mine: number | null })
  | { screen: 'scores'; key: string; pid?: string; score?: number; rank?: number; players: number };

export type SaladAudienceView = Intro | { screen: 'wait'; key: string } | PlayerVote | SaladResult;

export type SaladTypes = {
  host: SaladHostView;
  player: SaladPlayerView;
  audience: SaladAudienceView;
  hostEvent: { e: 'done' | 'vote'; pid: string };
  playerEvent: { e: 'voted'; id: number } | { e: 'short'; minWords: number };
  playerMsg:
    | { a: 'write'; i: number; text: string }
    | { a: 'answer'; i: number; tiles: string[] }
    | { a: 'vote'; id: number };
  hostMsg: { a: 'censor'; id: number };
};

/** Punctuation that sticks to the word before it / after it. */
const NO_SPACE_BEFORE = /^[.,!?:;)\]…“"'»%]$/;
const NO_SPACE_AFTER = /^[(\[„»]$/;

/** Joins tiles into a sentence: no space before punctuation, first letter upper case. */
export function joinWords(words: string[]): string {
  let out = '';
  let prev = '';
  for (const w of words) {
    if (out && !NO_SPACE_BEFORE.test(w) && !NO_SPACE_AFTER.test(prev)) out += ' ';
    out += w;
    prev = w;
  }
  return out.charAt(0).toLocaleUpperCase('de') + out.slice(1);
}
