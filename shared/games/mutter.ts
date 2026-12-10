/**
 * Deine Mutter Battle: live 1v1 roast battles with "Deine Mutter …" jokes. Everybody writes a pool
 * of jokes at the start (sentence starters as help), then two players battle: they take turns
 * firing a joke (or freestyling into the phone mic), the crowd throws 🔥 (up to 3) and 🍅 (1).
 */
import type { Standing } from './common.ts';

export type MutterMode = 'quick' | 'tournament';

export interface MutterSettings {
  mode: MutterMode;
  /**
   * a battle is best of 3/5/7/9 rounds; a round (= exchange) is one joke of each player
   * (select values are strings)
   */
  bestOf: string;
  /** tournament: every later stage is best of 2 more (3 → 5 → 7) */
  escalate: boolean;
  /** writing the joke pool at the start (s) */
  writeTime: number;
  /** top-up writing between tournament stages / quick battle matchdays (s, 0 = none) */
  topUpTime: number;
  /** voting after each joke (s) */
  voteTime: number;
  /** the TV reads the jokes out (AI voice; only when the server has one) */
  voice?: boolean;
  /** sentence starter sets */
  sets: string[];
}

/** A prepared joke on the author's phone. */
export interface Joke {
  id: number;
  text: string;
}

/** One side of a match. */
export interface Fighter {
  pid: string;
  /** rounds won in this battle */
  rounds: number;
  /** rounds won in a row (hype from 2 on) */
  streak: number;
  /** game score: 🔥 − 🍅 + hype */
  score: number;
  /** prepared jokes left */
  left: number;
}

/**
 * How hard a joke landed (after the vote): -1 flopped (more 🍅 than 🔥), 0 meh, 1 light roast,
 * 2 medium, 3 burnt to a crisp.
 */
export type Roast = -1 | 0 | 1 | 2 | 3;

export type TurnState = 'pick' | 'countdown' | 'freestyle' | 'deliver' | 'vote' | 'done';

/** The joke on stage. */
export interface Turn {
  /** counts up per joke in the match (animations restart on a new n) */
  n: number;
  /** attacker → target */
  pid: string;
  target: string;
  state: TurnState;
  /** end of the current state */
  endsAt: number;
  /** null while picking; freestyle: the live transcript (or null without transcription) */
  text: string | null;
  freestyle: boolean;
  /** deliver: words pop in from deliverAt over readMs (synced to the voice if there is one) */
  deliverAt: number;
  readMs: number;
  fire: number;
  boo: number;
  /** after the vote */
  roast: Roast | null;
  /** an AI judge scored this joke (too few voters) */
  judged: boolean;
}

export interface StageInfo {
  /** quick: the matchday; tournament: qualifier / quarter / semi / final */
  kind: 'quick' | 'qualifier' | 'quarter' | 'semi' | 'final';
  /** match number in the stage and how many there are */
  match: number;
  matches: number;
}

interface Base {
  key: string;
  mode: MutterMode;
}

export interface MatchView {
  stage: StageInfo;
  a: Fighter;
  b: Fighter;
  round: number;
  /** best of X rounds (this battle) */
  bestOf: number;
  /** sudden death: all rounds played and still a tie */
  suddenDeath: boolean;
  turn: Turn | null;
}

export interface BracketMatch {
  a: string | null;
  b: string | null;
  winner: string | null;
}

/** Best and worst joke of the game (end screen + the AI's summary). */
export interface JokeHighlight {
  pid: string;
  target: string;
  text: string | null;
  freestyle: boolean;
  net: number;
}

export type MutterHostView =
  | (Base & { screen: 'intro'; endsAt: number; bestOf: number; players: number })
  | (Base & {
      screen: 'write';
      topUp: boolean;
      endsAt: number;
      players: string[];
      /** jokes per player so far */
      counts: Record<string, number>;
    })
  | (Base & { screen: 'matchup'; endsAt: number } & MatchView)
  | (Base & { screen: 'battle' } & MatchView)
  | (Base & {
      screen: 'matchResult';
      winner: string;
      loser: string;
      a: Fighter;
      b: Fighter;
      stage: StageInfo;
    })
  | (Base & {
      screen: 'standings';
      standings: Standing[];
      last: boolean;
      title: 'quick' | 'qualifier';
    })
  | (Base & { screen: 'bracket'; stages: { kind: StageInfo['kind']; matches: BracketMatch[] }[] })
  | (Base & { screen: 'summary'; best: JokeHighlight | null; worst: JokeHighlight | null });

/** What a battler's phone shows during a match. */
export interface FighterPhone {
  role: 'fighter';
  opponent: string;
  myTurn: boolean;
  state: TurnState | null;
  endsAt: number;
  jokes: Joke[];
  /** freestyle with live transcription is possible (server has OpenAI) */
  transcribe: boolean;
  /** no jokes left: freestyle is the only way */
  forced: boolean;
  /** live transcript while freestyling */
  text: string | null;
  /** the opponent's joke is being voted and nobody else can vote: rate it */
  canVote: boolean;
  turnN: number;
}

/** A voter's phone (players not in the match, the audience). */
export interface VoterPhone {
  role: 'voter';
  a: string;
  b: string;
  /** voting on turn n is open */
  voteOpen: boolean;
  turnN: number;
  attacker: string | null;
  endsAt: number;
}

export type MutterPlayerView =
  | (Base & { screen: 'intro'; bestOf: number })
  | (Base & {
      screen: 'write';
      topUp: boolean;
      endsAt: number;
      jokes: Joke[];
      starters: string[];
      /** jokes needed for one full match */
      target: number;
      max: number;
    })
  | (Base & { screen: 'battle'; round: number; bestOf: number } & (FighterPhone | VoterPhone))
  | (Base & {
      screen: 'wait';
      next: { a: string; b: string } | null;
      /** knocked out of the tournament: watches and votes, writes no more jokes */
      out?: boolean;
    })
  | (Base & { screen: 'standings'; rank?: number; score?: number; players: number });

export type MutterAudienceView =
  | (Base & { screen: 'wait'; next: { a: string; b: string } | null })
  | (Base & { screen: 'battle'; round: number; bestOf: number } & VoterPhone);

export type MutterHostEvent =
  | { e: 'react'; kind: 'fire' | 'boo'; n: number }
  | { e: 'read'; audio: string; n: number }
  /** a round is over: who won it (null: a tie), the hype it brought */
  | { e: 'round'; winner: string | null; hype: number; streak: number }
  | { e: 'written'; pid: string };

export type MutterPlayerMsg =
  | { a: 'write'; text: string }
  | { a: 'remove'; id: number }
  /** new sentence starters for ideas */
  | { a: 'shuffle' }
  | { a: 'pick'; id: number }
  | { a: 'freestyle' }
  | { a: 'mic'; pcm: string }
  | { a: 'stop' }
  | { a: 'react'; kind: 'fire' | 'boo' };

export type MutterTypes = {
  host: MutterHostView;
  player: MutterPlayerView;
  audience: MutterAudienceView;
  hostEvent: MutterHostEvent;
  playerEvent: { e: 'reacted'; fire: number; boo: number; n: number };
  playerMsg: MutterPlayerMsg;
};

/** Reactions per voter and joke. */
export const MAX_FIRE = 3;
export const MAX_BOO = 1;
/** PCM sent by the phone while freestyling */
export const MIC_RATE = 24_000;
