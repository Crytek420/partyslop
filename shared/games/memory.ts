/**
 * Pärchenjagd: classic pairs game on the TV. Free-for-all (one player after the other) or two
 * teams (everybody in the team at turn may flip any card – they have to agree out loud).
 */
import type { Team } from '../protocol.ts';

export interface MemorySettings {
  pairs: number;
  /** seconds to flip the next card before the turn passes on */
  turnTime: number;
}

export type MemoryMode = 'ffa' | 'teams';

export interface MemoryCard {
  /** emoji; null while the card lies face down */
  sym: string | null;
  /** down = face down, up = flipped this turn, gone = pair found */
  state: 'down' | 'up' | 'gone';
  /** who found the pair (gone cards) */
  by?: string;
}

export type TeamScore = Team & { score: number };

export interface PlayerScore {
  pid: string;
  /** pairs found */
  score: number;
}

interface Base {
  mode: MemoryMode;
  pairs: number;
  /** teams mode: the two teams with their pairs */
  teams: TeamScore[];
  /** pairs found per player (free-for-all: the scoreboard; teams: who found what) */
  players: PlayerScore[];
}

export interface MemoryBoard extends Base {
  screen: 'board';
  key: string;
  cards: MemoryCard[];
  /** free-for-all: the player at turn */
  turnPid: string | null;
  /** teams: the team at turn */
  turnTeam: number | null;
  /** turn passes on if nobody flips a card until then (0 = paused, e.g. while showing a miss) */
  endsAt: number;
  /** pairs found in a row in this turn */
  streak: number;
  /** game over (all pairs found) */
  done: boolean;
}

interface Intro extends Base {
  screen: 'intro';
  key: string;
  turnTime: number;
}

export type MemoryHostView = (Intro & { endsAt: number }) | MemoryBoard;

export type MemoryPlayerView =
  | (Intro & { myTeam: number | null })
  | (MemoryBoard & { myTurn: boolean; myTeam: number | null })
  | { screen: 'wait'; key: string };

export type MemoryTypes = {
  host: MemoryHostView;
  player: MemoryPlayerView;
  hostEvent:
    | { e: 'flip'; i: number }
    | { e: 'match'; by: string }
    | { e: 'miss' }
    | { e: 'timeout' }
    | { e: 'turn' }
    | { e: 'done' };
  playerEvent: { e: 'yourTurn' };
  playerMsg: { a: 'flip'; i: number };
};
