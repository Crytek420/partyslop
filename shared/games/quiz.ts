/**
 * Schätzomat (quiz) – also used by Preisfieber (price), which runs on the same engine.
 * Every view has a `key` that changes when the screen should be rebuilt.
 */
import type { Standing } from './common.ts';

export interface QuizPoints {
  closest: number;
  second: number;
  exactBonus: number;
}

/** A scored guess as the TV shows it. */
export interface QuizGuess {
  pid: string;
  value: number;
  diff: number;
  points: number;
  /** 1 = closest; null = over the price (Preisfieber) */
  place: number | null;
  exact: boolean;
  over: boolean;
}

export type QuizHostView =
  | {
      screen: 'intro';
      key: string;
      ns: string;
      icon: string;
      rounds: number;
      answerTime: number;
      endsAt: number;
      points: QuizPoints;
    }
  | {
      screen: 'question';
      key: string;
      round: number;
      rounds: number;
      text: string;
      unit: string;
      /** the answer is a year: format without thousands separator */
      year?: boolean;
      set: { title: string; icon: string };
      startedAt: number;
      endsAt: number;
      answered: string[];
      waiting: string[];
    }
  | {
      screen: 'reveal';
      key: string;
      round: number;
      rounds: number;
      text: string;
      unit: string;
      year?: boolean;
      info: string;
      correct: number;
      guesses: QuizGuess[];
      missing: string[];
    }
  | {
      screen: 'scores';
      key: string;
      round: number;
      rounds: number;
      standings: (Standing & { delta: number })[];
      last: boolean;
    };

export type QuizPlayerView =
  | { screen: 'intro'; key: string; ns: string; icon: string; rounds: number; points: QuizPoints }
  | {
      screen: 'question';
      key: string;
      round: number;
      rounds: number;
      text: string;
      unit: string;
      year?: boolean;
      endsAt: number;
      submitted: boolean;
      value: number | null;
    }
  | { screen: 'wait'; key: string }
  | {
      screen: 'reveal';
      key: string;
      correct: number;
      unit: string;
      year?: boolean;
      mine: Omit<QuizGuess, 'pid'> | null;
      total: number;
    }
  | {
      screen: 'scores';
      key: string;
      rank: number | null;
      score: number;
      delta: number;
      players: number;
      last: boolean;
    };

export type QuizTypes = {
  host: QuizHostView;
  player: QuizPlayerView;
  hostEvent: { e: 'answered'; pid: string };
  playerMsg: { a: 'answer'; value: number };
};
