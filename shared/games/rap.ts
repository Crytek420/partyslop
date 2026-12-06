/**
 * Reimschlacht: rap battles. Everybody gives their opponent words to rhyme on, writes the
 * punchlines of their own verse, the TV performs the battle over a beat, everybody else votes.
 */
import type { Standing } from './common.ts';

/** Tempo of the beat: one line of a verse = one bar (without a voice). */
export const BPM = 90;
export const BAR_MS = (4 * 60_000) / BPM;

export interface RapSettings {
  rounds: number;
  wordTime: number;
  writeTime: number;
  voteTime: number;
  /** the TV raps the verses (OpenAI voice, only when the server has a key) */
  voice: boolean;
  sets: string[];
}

export interface RapPoints {
  vote: number;
  win: number;
  /** all votes of a battle (at least two) */
  sweep: number;
  /** per punchline that rhymes */
  rhyme: number;
}

/** One couplet: the setup line (with the opponent's word in it) and the rapper's punchline. */
export interface Bar {
  /** setup line before / after the word ("Mein Flow ist hart wie ein " + word + "!") */
  pre: string;
  word: string;
  post: string;
  /** who gave the word (null: nobody did, a stand-in was used) */
  wordBy: string | null;
  /** null: nothing written (the rapper stutters) */
  punch: string | null;
  rhymes: boolean;
}

export interface Verse {
  pid: string;
  bars: Bar[];
}

interface Base {
  key: string;
  round: number;
  rounds: number;
}

interface Intro {
  screen: 'intro';
  key: string;
  rounds: number;
  points: RapPoints;
  voice: boolean;
}

/** Timing of the verse on stage (server time): verse i starts at verses[i].at, a line every lineMs. */
export interface VerseTiming {
  at: number;
  lineMs: number;
  lines: number;
}

export interface BattleView extends Base {
  screen: 'battle';
  battle: number;
  battles: number;
  topic: string;
  rappers: string[];
  verses: Verse[];
  timing: VerseTiming[];
  /** -1 = the intro of the battle, else the verse on stage */
  active: number;
  /** 🔥 / 🍅 per rapper */
  fire: number[];
  boo: number[];
}

export interface VoteOption {
  id: number;
  pid: string;
  bars: Bar[];
  censored: boolean;
}

export interface VoteView extends Base {
  screen: 'vote';
  battle: number;
  battles: number;
  topic: string;
  endsAt: number;
  options: VoteOption[];
}

export interface ResultView extends Base {
  screen: 'result';
  battle: number;
  battles: number;
  topic: string;
  options: (VoteOption & { voters: string[]; audience: number; points: number; rhymes: number; fire: number; boo: number })[];
  winner: string | null;
  sweep: string | null;
  forfeit: boolean;
}

interface Waiting extends Base {
  endsAt: number;
  players: string[];
  done: string[];
}

export type RapHostView =
  | (Intro & { endsAt: number })
  | (Waiting & { screen: 'words' })
  | (Waiting & { screen: 'write' })
  | (Base & { screen: 'prep' })
  | BattleView
  | (VoteView & { voters: string[]; done: string[]; audience: number })
  | ResultView
  | { screen: 'scores'; key: string; standings: Standing[]; last: boolean };

/** A word to give: the question, examples and the line it will end up in. */
export interface WordTask {
  i: number;
  question: string;
  examples: string[];
  pre: string;
  post: string;
  /** the rapper who has to rhyme on it */
  target: string;
}

/** A punchline to write under a setup line. */
export interface BarTask {
  i: number;
  pre: string;
  word: string;
  post: string;
  wordBy: string | null;
}

/** The phone during a battle. */
export interface PhoneBattle extends Base {
  screen: 'battle';
  topic: string;
  rappers: string[];
  /** the rapper on stage (null: intro) */
  active: string | null;
  canReact: boolean;
}

type PhoneVote = VoteView & { mine: number; canVote: boolean; vote: number | null };

export type RapPlayerView =
  | Intro
  | (Base & { screen: 'words'; endsAt: number; topic: string; opponent: string; current: WordTask | null; count: number; answered: number; max: number })
  | (Base & { screen: 'write'; endsAt: number; topic: string; current: BarTask | null; count: number; answered: number; max: number })
  | (Base & { screen: 'prep' })
  | PhoneBattle
  | PhoneVote
  | (ResultView & { mine: number | null })
  | { screen: 'scores'; key: string; pid?: string; score?: number; rank?: number; players: number };

export type RapAudienceView = Intro | { screen: 'wait'; key: string } | PhoneBattle | PhoneVote | ResultView;

export type RapTypes = {
  host: RapHostView;
  player: RapPlayerView;
  audience: RapAudienceView;
  hostEvent:
    | { e: 'done' | 'vote'; pid: string }
    | { e: 'react'; kind: 'fire' | 'boo'; to: number }
    /** a verse starts: the rapped voice as base64 MP3 (null: no voice) */
    | { e: 'verse'; i: number; audio: string | null };
  playerEvent: { e: 'voted'; id: number };
  playerMsg:
    | { a: 'word'; i: number; text: string }
    | { a: 'bar'; i: number; text: string }
    | { a: 'vote'; id: number }
    | { a: 'react'; kind: 'fire' | 'boo' };
  hostMsg: { a: 'censor'; id: number };
};
