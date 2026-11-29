/** Types several games share in their views. */

/** A player's place in the standings (see RoundGame.standings). */
export interface Standing {
  pid: string;
  score: number;
  rank: number;
}

/** Intro screen of most games (`hostIntro` / `playerIntro` on the client). */
export interface IntroView {
  screen: 'intro';
  key: string;
  endsAt?: number;
}
