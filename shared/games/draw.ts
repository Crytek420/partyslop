/** Kritzeln: one player draws a word, everybody else guesses (live on TV and phones). */
import type { DrawOp, PaintOp } from '../draw-core.ts';
import type { Standing } from './common.ts';

export interface DrawSettings {
  rounds: number;
  drawTime: number;
  /** words to choose from */
  choices: number;
  /** letters revealed during a turn */
  hints: number;
  sets: string[];
}

/** A line in the guess feed. */
export interface FeedEntry {
  pid: string;
  text?: string;
  ok?: boolean;
  points?: number;
  audience?: boolean;
}

/** What every turn view shows. */
export interface TurnBase {
  key: string;
  phase: string;
  round: number;
  rounds: number;
  drawer: string;
  endsAt: number;
  /** the word with hidden letters as null (while drawing) */
  mask: (string | null)[] | null;
  feed: FeedEntry[];
}

export interface TurnEnd {
  screen: 'end';
  key: string;
  word: string | null;
  drawer: string;
  drawerPoints: number;
  deltas: Record<string, number>;
  scores: Standing[];
  round: number;
  rounds: number;
  last: boolean;
}

interface Intro {
  screen: 'intro';
  key: string;
  rounds: number;
  drawTime: number;
}

export type DrawHostView =
  | (Intro & { endsAt: number })
  | (TurnBase & { screen: 'turn'; scores: Standing[]; guessed: string[]; players: string[] })
  | TurnEnd;

export type DrawPlayerView =
  | Intro
  | { screen: 'wait'; key: string }
  | (TurnBase & {
      screen: 'turn';
      role: 'drawer';
      choices: { key: string; word: string }[] | null;
      word: string | null;
      guessedCount: number;
    })
  | (TurnBase & {
      screen: 'turn';
      role: 'guesser';
      solved: { points: number } | null;
      word: string | null;
      score: number;
    })
  | (TurnEnd & { mine: number });

export type DrawAudienceView = Intro | (TurnBase & { screen: 'turn'; role: 'audience' }) | TurnEnd;

/** Live drawing: new ops, or the whole drawing (sync). */
export type DrawStream = { e: 'ops'; ops: DrawOp[] } | { e: 'sync'; ops: PaintOp[] };

export type DrawTypes = {
  host: DrawHostView;
  player: DrawPlayerView;
  audience: DrawAudienceView;
  hostEvent: DrawStream | { e: 'hint' } | { e: 'solved'; pid: string; audience: boolean };
  playerEvent:
    | DrawStream
    | { e: 'close'; text: string }
    | { e: 'saved'; file: string }
    | { e: 'saveFailed' };
  /** save: VIPs keep the picture of a finished turn (PNG in DRAWINGS_DIR) */
  playerMsg:
    | { a: 'sync' }
    | { a: 'choose'; key: string }
    | { a: 'draw'; ops: unknown[] }
    | { a: 'guess'; text: string }
    | { a: 'save' };
  hostMsg: { a: 'sync' };
};
