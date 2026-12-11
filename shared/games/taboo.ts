/** Wortverbot: explain a term without the forbidden words; the other teams buzz. */
import type { Team } from '../protocol.ts';

export interface TabooSettings {
  rounds: number;
  turnTime: number;
  /** skipping a card costs a point */
  skipPenalty: boolean;
  sets: string[];
}

export interface TabooCard {
  term: string;
  banned: string[];
  key: string;
}

export type TabooResult = 'ok' | 'skip' | 'buzz';

export interface CardResult {
  term: string;
  res: TabooResult;
  /** who buzzed */
  by: string | null;
}

export type TeamScore = Team & { score: number };

export interface TabooTurn {
  key: string;
  phase: string;
  turn: number;
  turns: number;
  /** team id */
  team: number;
  explainer: string;
  endsAt: number;
  teams: TeamScore[];
  /** terms guessed in this turn */
  count: number;
}

export interface TabooSummary {
  screen: 'summary';
  key: string;
  team: number;
  explainer: string;
  results: CardResult[];
  /** the card that was on the table when the time ran out */
  open: string | null;
  teams: TeamScore[];
  last: boolean;
}

interface Intro {
  screen: 'intro';
  key: string;
  rounds: number;
  turnTime: number;
  skipPenalty: boolean;
  teams: TeamScore[];
}

export type TabooHostView =
  | (Intro & { endsAt: number })
  | (TabooTurn & { screen: 'turn'; results: CardResult[] })
  | TabooSummary;

export type TabooRole = 'explainer' | 'guesser' | 'watcher';

export type TabooPlayerView =
  | (Intro & { myTeam: number | null })
  | { screen: 'wait'; key: string }
  | (TabooTurn & {
      screen: 'turn';
      myTeam: number | null;
      role: TabooRole;
      card: TabooCard | null;
      results: CardResult[];
    })
  | TabooSummary;

export type TabooTypes = {
  host: TabooHostView;
  player: TabooPlayerView;
  hostEvent: { e: 'go' } | { e: 'end' } | { e: TabooResult; by: string | null };
  playerMsg: { a: 'go' } | { a: 'ok' | 'skip' | 'buzz'; key: string };
};
