/** Karaoke: sing into the phone, the TV shows lyrics and notes; scored by pitch and/or the audience. */
import type { Standing } from './common.ts';

export type KaraokeMode = 'stage' | 'duet' | 'battle';
/** who judges: pitch detection, the audience (stars) or both (50/50) */
export type KaraokeJudge = 'both' | 'pitch' | 'audience';
export type KaraokeDifficulty = 'easy' | 'medium' | 'hard';

export interface KaraokeSettings {
  mode: KaraokeMode;
  judge: KaraokeJudge;
  difficulty: KaraokeDifficulty;
  /** a ~75 s excerpt (chorus) or the whole song */
  length: 'excerpt' | 'full';
  rounds: number;
  /** how much quieter the lead vocals get (0…100 %, TV only) */
  vocals: number;
  sets: string[];
}

/** n normal, g golden (double points), f freestyle (not scored), r rap (rhythm only), R golden rap */
export type NoteKind = 'n' | 'g' | 'f' | 'r' | 'R';

/** One syllable: start and length in ms of song time, pitch as MIDI note. */
export interface KNote {
  t: number;
  d: number;
  p: number;
  k: NoteKind;
  /** the syllable as written (leading space = new word, "~" = held from the syllable before) */
  s: string;
}

/** A lyrics line. */
export interface KLine {
  t: number;
  /** end in ms (last note's end) */
  e: number;
  n: KNote[];
}

/** What the screens need to play a song. */
export interface KSong {
  title: string;
  artist: string;
  /** audio file URL (host only) or null → the TV plays a chiptune version of the melody */
  audio: string | null;
  /** song ms where playback starts / ends */
  from: number;
  to: number;
}

export type LineRating = 'perfect' | 'great' | 'good' | 'meh';

export interface Singer {
  pid: string;
  /** part (0 or 1 in duets) */
  part: number;
  /** pressed "bereit" */
  ready: boolean;
  /** sings with microphone (pitch scoring) */
  mic: boolean;
}

export interface TurnResult {
  pid: string;
  part: number;
  /** pitch score 0…10 000 (null: no mic or not scored by pitch) */
  pitch: number | null;
  /** average stars 1…5 (null: not rated) */
  stars: number | null;
  /** points for this turn */
  points: number;
}

interface TurnInfo {
  key: string;
  turn: number;
  turns: number;
  /** round of the turn (duets: pairs change every round) */
  round: number;
  mode: KaraokeMode;
  judge: KaraokeJudge;
  song: KSong;
  singers: Singer[];
}

export interface KIntro {
  screen: 'intro';
  key: string;
  mode: KaraokeMode;
  judge: KaraokeJudge;
  endsAt: number;
}

export type KaraokeHostView =
  | KIntro
  | (TurnInfo & { screen: 'ready'; endsAt: number; sitOut: string | null })
  | (TurnInfo & {
      screen: 'sing';
      /** server time at which the audio is at `song.from` */
      startAt: number;
      /** notes per part (only the lines of this turn) */
      parts: KLine[][];
      /** vocal reduction 0…1 */
      vocals: number;
    })
  | (TurnInfo & { screen: 'rate'; endsAt: number; voted: number; voters: number })
  | (TurnInfo & { screen: 'result'; results: TurnResult[]; scores: Standing[]; last: boolean });

export type KaraokePlayerView =
  | KIntro
  | (TurnInfo & { screen: 'ready'; role: 'singer'; part: number; ready: boolean; usesMic: boolean })
  | (TurnInfo & { screen: 'ready'; role: 'wait'; sitOut: boolean })
  | (TurnInfo & {
      screen: 'sing';
      role: 'singer';
      part: number;
      startAt: number;
      lines: KLine[];
      mic: boolean;
      difficulty: KaraokeDifficulty;
    })
  | (TurnInfo & { screen: 'sing'; role: 'listen' })
  | (TurnInfo & {
      screen: 'rate';
      role: 'rater';
      endsAt: number;
      stars: number | null;
      weight: number;
    })
  | (TurnInfo & { screen: 'rate'; role: 'wait'; endsAt: number })
  | (TurnInfo & {
      screen: 'result';
      results: TurnResult[];
      scores: Standing[];
      last: boolean;
      mine: number | null;
    });

/** Pitch frames: flat pairs [song ms, MIDI × 10 (0 = silent)]. */
export type PitchFrames = number[];

export type KaraokeTypes = {
  host: KaraokeHostView;
  player: KaraokePlayerView;
  audience: KaraokePlayerView;
  hostEvent:
    | { e: 'pitch'; pid: string; f: PitchFrames }
    | { e: 'line'; pid: string; rating: LineRating; score: number }
    | { e: 'ready'; pid: string };
  playerEvent: { e: 'line'; rating: LineRating; score: number };
  playerMsg:
    | { a: 'ready'; mic: boolean }
    | { a: 'pitch'; f: PitchFrames }
    | { a: 'rate'; stars: number };
};
