/**
 * Wimmelbild: one person is wanted, hidden in a crowded pixel picture. Everybody searches on
 * their phone (zoom, pin, lock in); the faster, the more points – a wrong guess freezes the phone.
 */
import type { Standing } from './common.ts';
import type { Look } from '../wimmel/people.ts';
import type { Difficulty } from '../wimmel/scene.ts';
import type { MapId } from '../wimmel/maps.ts';

export type { Look, Difficulty, MapId };

export interface WimmelSettings {
  rounds: number;
  searchTime: number;
  difficulty: Difficulty;
  maps: MapId[];
  hints: boolean;
}

/** points for finding the wanted person right away … */
export const MAX_POINTS = 1000;
/** … and at the last second */
export const MIN_POINTS = 200;
/** for whoever finds them first */
export const FIRST_BONUS = 150;
/** wrong guesses per round; the last one ends your round */
export const MAX_MISSES = 3;
/** how long the phone freezes after the 1st and 2nd wrong guess */
export const FREEZE_MS = [3000, 6000] as const;
/** scene pixels a lock-in may be off the wanted person and still count (thumbs aren't pins) */
export const HIT_MARGIN = 4;

/** Points for finding the wanted person after `ms` of `totalMs`. */
export function findPoints(ms: number, totalMs: number): number {
  const t = Math.min(1, Math.max(0, ms / totalMs));
  return Math.round(MAX_POINTS - (MAX_POINTS - MIN_POINTS) * t);
}

/** A position in the picture: 0..1 of its width and height. */
export type XY = [number, number];
/** A box in the picture, as fractions like XY. */
export interface FBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The picture of the round. */
export interface SceneInfo {
  map: MapId;
  url: string;
  width: number;
  height: number;
}

/** The search gets easier: a circle (fractions; r of the width) the wanted person is in. */
export interface Hint {
  x: number;
  y: number;
  r: number;
}

export interface Found {
  pid: string;
  ms: number;
  points: number;
}

export interface WimmelResult {
  pid: string;
  /** null: not found */
  ms: number | null;
  points: number;
  misses: number;
  /** where they locked in (the last one is the hit, if they found it) */
  pins: XY[];
}

interface Round {
  key: string;
  round: number;
  rounds: number;
}
interface Intro {
  screen: 'intro';
  key: string;
  rounds: number;
  time: number;
  difficulty: Difficulty;
}
type Wanted = Round & { screen: 'wanted'; look: Look; map: MapId; endsAt: number };
type Scores = { screen: 'scores'; key: string };

export type WimmelHostView =
  | (Intro & { endsAt: number })
  | Wanted
  | (Round & {
      screen: 'search';
      scene: SceneInfo;
      look: Look;
      endsAt: number;
      hint: Hint | null;
      players: string[];
      found: Found[];
      misses: Record<string, number>;
      out: string[];
    })
  | (Round & {
      screen: 'reveal';
      scene: SceneInfo;
      look: Look;
      target: FBox;
      results: WimmelResult[];
    })
  | (Scores & { standings: (Standing & { delta: number })[]; last: boolean });

export type WimmelPlayerView =
  | Intro
  | { screen: 'wait'; key: string }
  | Wanted
  | (Round & {
      screen: 'search';
      scene: SceneInfo;
      look: Look;
      endsAt: number;
      hint: Hint | null;
      /** my wrong guesses */
      misses: XY[];
      /** server time until which my phone is frozen (0: not frozen) */
      frozenUntil: number;
      /** I found them: when, how many points, as the how-many-th */
      found: { ms: number; points: number; place: number; at: XY } | null;
      /** I'm out of guesses this round */
      out: boolean;
    })
  | (Round & {
      screen: 'reveal';
      scene: SceneInfo;
      look: Look;
      target: FBox;
      mine: WimmelResult | null;
    })
  | (Scores & Partial<Standing> & { delta?: number; players: number });

export type WimmelTypes = {
  host: WimmelHostView;
  player: WimmelPlayerView;
  hostEvent: { e: 'found'; pid: string } | { e: 'miss'; pid: string } | { e: 'hint' };
  playerMsg: { a: 'lock'; x: number; y: number };
};
