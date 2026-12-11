/** Pointen Duell: complete funny sentences, two answers face off, everybody else votes. */
import type { Standing } from './common.ts';

export interface QuipSettings {
  rounds: number;
  writeTime: number;
  voteTime: number;
  /** a last round where everybody answers the same prompt */
  finalRound: boolean;
  sets: string[];
}

export interface QuipPoints {
  vote: number;
  win: number;
  sweep: number;
  finalVote: number;
}

export interface VoteOption {
  id: number;
  /** null = censored or no answer */
  text: string | null;
  censored: boolean;
}

export interface QuipVote {
  screen: 'vote';
  key: string;
  round: number;
  rounds: number;
  final: boolean;
  duel: number;
  duels: number;
  prompt: string;
  endsAt: number;
}

export interface QuipResult {
  screen: 'result';
  key: string;
  round: number;
  rounds: number;
  final: boolean;
  prompt: string;
  options: {
    pid: string;
    text: string | null;
    censored: boolean;
    voters: string[];
    audience: number;
    points: number;
  }[];
  sweep: string | null;
  jinx: boolean;
  forfeit: boolean;
}

interface Intro {
  screen: 'intro';
  key: string;
  rounds: number;
  finalRound: boolean;
  points: QuipPoints;
}

interface Write {
  screen: 'write';
  key: string;
  round: number;
  rounds: number;
  final: boolean;
  endsAt: number;
}

/** A phone's vote screen (the audience gets the same with mine = -1). */
type PlayerVote = QuipVote & {
  options: VoteOption[];
  mine: number;
  canVote: boolean;
  vote: number | null;
};

export type QuipHostView =
  | (Intro & { endsAt: number })
  | (Write & { players: string[]; done: string[] })
  | (QuipVote & { options: VoteOption[]; voters: string[]; done: string[]; audience: number })
  | QuipResult
  | { screen: 'scores'; key: string; standings: Standing[]; last: boolean };

export type QuipPlayerView =
  | Intro
  | (Write & {
      max: number;
      current: { i: number; prompt: string } | null;
      count: number;
      answered: number;
    })
  | PlayerVote
  | (QuipResult & { mine: number | null })
  | { screen: 'scores'; key: string; pid?: string; score?: number; rank?: number; players: number };

export type QuipAudienceView = Intro | { screen: 'wait'; key: string } | PlayerVote | QuipResult;

export type QuipTypes = {
  host: QuipHostView;
  player: QuipPlayerView;
  audience: QuipAudienceView;
  hostEvent: { e: 'done' | 'vote'; pid: string };
  playerEvent: { e: 'voted'; id: number };
  playerMsg: { a: 'answer'; i: number; text: string } | { a: 'vote'; id: number };
  hostMsg: { a: 'censor'; id: number };
};
