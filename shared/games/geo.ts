/** Kartenraten: drop a pin where a place (or a photo) is. */
import type { Standing } from './common.ts';

export type RegionId = 'world' | 'europe' | 'de';
export type GeoMode = 'name' | 'photo';

export interface GeoSettings {
  rounds: number;
  guessTime: number;
  mode: GeoMode;
  sets: string[];
}

/** The map image of a region. */
export interface MapInfo {
  region: RegionId;
  url: string;
  aspect: number;
  width: number;
  height: number;
}

/** Map position: 0..1 of width and height. */
export type XY = [number, number];

export interface GeoResult {
  pid: string;
  xy: XY;
  km: number;
  points: number;
}

interface GuessBase {
  key: string;
  round: number;
  rounds: number;
  map: MapInfo;
  /** null in photo mode (secret until the reveal) */
  name: string | null;
  photo: string | null;
  endsAt: number;
}

interface Intro {
  screen: 'intro';
  key: string;
  rounds: number;
  time: number;
  mode: GeoMode;
}

type Scores = { screen: 'scores'; key: string };

export type GeoHostView =
  | (Intro & { endsAt: number })
  | (GuessBase & { screen: 'guess'; done: string[]; players: string[] })
  | {
      screen: 'reveal';
      key: string;
      round: number;
      rounds: number;
      map: MapInfo;
      name: string;
      info: string;
      photo: string | null;
      target: XY;
      results: GeoResult[];
      missing: string[];
    }
  | (Scores & { standings: (Standing & { delta: number })[]; last: boolean });

export type GeoPlayerView =
  | Intro
  | { screen: 'wait'; key: string }
  | (GuessBase & { screen: 'guess'; pin: XY | null })
  | {
      screen: 'reveal';
      key: string;
      name: string;
      info: string;
      map: MapInfo;
      target: XY;
      mine: GeoResult | null;
    }
  | (Scores & Partial<Standing> & { delta?: number; players: number });

export type GeoTypes = {
  host: GeoHostView;
  player: GeoPlayerView;
  hostEvent: { e: 'done'; pid: string };
  playerMsg: { a: 'pin'; x: number; y: number };
};
