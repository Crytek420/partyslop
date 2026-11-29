/** "Wer bin ich?": a mystery figure is described hint by hint, then its name appears letter by letter. */
import type { Standing } from './common.ts';

export interface WhoAmISettings {
  figures: number;
  hintTime: number;
  letterTime: number;
  sets: string[];
}

export type WhoAmIPhase = 'init' | 'intro' | 'hint' | 'letters' | 'reveal' | 'done';

/** A guess in the feed (correct ones are shown without text on the TV). */
export interface Guess {
  pid: string;
  text: string | null;
  ok: boolean;
  step: number;
}

export interface Solved {
  step: number;
  points: number;
  /** 0 = quickest */
  order: number;
}

export type WhoAmIHostView =
  | { screen: 'intro'; key: string; endsAt: number; figures: number; hintTime: number }
  | {
      screen: 'play';
      key: string;
      figure: number;
      figures: number;
      set: { title: string; icon: string };
      phase: WhoAmIPhase;
      step: number;
      hintCount: number;
      hints: string[];
      /** letters round: null = still hidden */
      mask: (string | null)[] | null;
      lettersLeft: number;
      points: number;
      stepAt: number;
      endsAt: number | null;
      feed: Guess[];
      tried: string[];
      solved: (Solved & { pid: string })[];
      players: string[];
    }
  | {
      screen: 'reveal';
      key: string;
      figure: number;
      figures: number;
      name: string;
      face: string | null;
      color: string;
      hints: string[];
      hintCount: number;
      solvers: (Solved & { pid: string })[];
      winner: string | null;
      standings: Standing[] | null;
      last: boolean;
    };

export type WhoAmIPlayerView =
  | { screen: 'intro'; key: string; figures: number; hintTime: number }
  | { screen: 'wait'; key: string }
  | {
      screen: 'play';
      key: string;
      figure: number;
      figures: number;
      phase: WhoAmIPhase;
      step: number;
      hintCount: number;
      hints: string[];
      mask: (string | null)[] | null;
      points: number;
      endsAt: number | null;
      tried: boolean;
      solved: Solved | null;
      solvedCount: number;
      mine: Omit<Guess, 'pid'>[];
    }
  | {
      screen: 'reveal';
      key: string;
      name: string;
      face: string | null;
      color: string;
      winner: string | null;
      won: boolean;
      first: boolean;
      points: number;
      solvers: number;
      score: number;
      figures: number;
    };

export type WhoAmIHostEvent =
  | { e: 'hint'; step: number }
  | { e: 'letters' }
  | { e: 'letter'; i: number | undefined }
  | { e: 'wrong'; pid: string; text: string }
  | { e: 'solved'; pid: string; order: number };

export type WhoAmITypes = {
  host: WhoAmIHostView;
  player: WhoAmIPlayerView;
  hostEvent: WhoAmIHostEvent;
  playerMsg: { a: 'guess'; text: string };
};
