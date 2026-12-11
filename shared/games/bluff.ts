/** Lügenbaron: invent a believable lie, then find the truth among all answers. */
import type { Standing } from './common.ts';

export interface BluffSettings {
  rounds: number;
  writeTime: number;
  voteTime: number;
  doubleLast: boolean;
  sets: string[];
}

export interface BluffPoints {
  truth: number;
  fooled: number;
}

/** Shared by the write and vote screens. */
interface BluffRound {
  round: number;
  rounds: number;
  q: string;
  /** points multiplier (double last round) */
  mult: number;
  endsAt: number;
}

/** An answer as the reveal shows it. */
export interface RevealedOption {
  id: number;
  text: string;
  truth: boolean;
  authors: string[];
  voters: string[];
  audience: number;
  points: number;
}

export type BluffHostView =
  | { screen: 'intro'; key: string; endsAt: number; rounds: number; points: BluffPoints }
  | (BluffRound & { screen: 'write'; key: string; players: string[]; done: string[] })
  | (BluffRound & {
      screen: 'vote';
      key: string;
      players: string[];
      options: { id: number; text: string; censored: boolean }[];
      done: string[];
      audience: number;
    })
  | {
      screen: 'reveal';
      key: string;
      round: number;
      rounds: number;
      q: string;
      info: string;
      truth: string;
      reveal: RevealedOption[];
      deltas: Record<string, number>;
      startedAt: number;
    }
  | { screen: 'scores'; key: string; standings: (Standing & { delta: number })[]; last: boolean };

export type BluffPlayerView =
  | { screen: 'intro'; key: string; rounds: number; points: BluffPoints }
  | { screen: 'wait'; key: string }
  | (BluffRound & { screen: 'write'; key: string; lie: string | null; max: number })
  | (BluffRound & {
      screen: 'vote';
      key: string;
      options: { id: number; text: string; mine: boolean }[];
      vote: number | null;
    })
  | {
      screen: 'reveal';
      key: string;
      truth: string;
      info: string;
      points: number;
      foundTruth: boolean;
      fooled: string[];
      votedFor: { text: string; authors: string[] } | null;
    }
  | {
      screen: 'scores';
      key: string;
      pid?: string;
      score?: number;
      rank?: number;
      delta?: number;
      players: number;
    };

export type BluffAudienceView =
  | { screen: 'intro'; key: string; rounds: number; points: BluffPoints }
  | (BluffRound & { screen: 'write'; key: string })
  | (BluffRound & {
      screen: 'vote';
      key: string;
      options: { id: number; text: string }[];
      vote: number | null;
    })
  | { screen: 'reveal'; key: string; truth: string; info: string }
  | { screen: 'wait'; key: string };

export type BluffTypes = {
  host: BluffHostView;
  player: BluffPlayerView;
  audience: BluffAudienceView;
  hostEvent: { e: 'done'; pid: string };
  playerEvent: { e: 'truth' } | { e: 'voted'; id: number };
  playerMsg: { a: 'lie'; text: string } | { a: 'vote'; id: number };
  hostMsg: { a: 'censor'; id: number };
};
