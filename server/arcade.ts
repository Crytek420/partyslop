/**
 * Arcade: single-player minigames on the phone (🕹️ in the header) for waiting times – outside of
 * a game or while the others take their time. They run entirely in the browser; the server only
 * keeps each profile's best score (`profile.arcade`) and grants the hidden achievements.
 * Achievements live in the namespace "arcade" (texts: i18n arcade.ach.<id>).
 */
import type { GameAchievement, Profile } from './types.ts';
import type { ArcadeGameId } from '../shared/protocol.ts';

export interface ArcadeGame {
  id: ArcadeGameId;
  icon: string;
  /** scores above this are not believed (sanity limit for client-reported scores) */
  max: number;
  /** the hidden achievement for reaching `score` in one run */
  ach: GameAchievement & { score: number };
}

export const ARCADE_GAMES: ArcadeGame[] = [
  {
    id: 'hoops',
    icon: '🏀',
    max: 10_000,
    ach: { id: 'hoops_20', icon: '🏀', secret: true, score: 20 },
  },
  {
    id: 'jump',
    icon: '🐸',
    max: 1_000_000,
    ach: { id: 'jump_1000', icon: '🐸', secret: true, score: 1000 },
  },
  {
    id: 'chickens',
    icon: '🐔',
    max: 20_000,
    ach: { id: 'chickens_750', icon: '🐔', secret: true, score: 750 },
  },
];

export const ARCADE_ACHIEVEMENTS: GameAchievement[] = ARCADE_GAMES.map((g) => g.ach);

export const arcadeGame = (id: unknown) => ARCADE_GAMES.find((g) => g.id === id) || null;

/** Best scores of a profile (0 for games never played). */
export const arcadeBest = (p: Profile): Record<ArcadeGameId, number> =>
  Object.fromEntries(ARCADE_GAMES.map((g) => [g.id, p.arcade?.[g.id] || 0])) as Record<
    ArcadeGameId,
    number
  >;

/**
 * Records a finished (or running) run: keeps the best score and returns the key of the
 * achievement this run earned for the first time (or null).
 */
export function recordArcade(
  p: Profile,
  game: ArcadeGame,
  score: number,
): { best: number; record: boolean; achKey: string | null } {
  const prev = p.arcade?.[game.id] || 0;
  const record = score > prev;
  if (record) (p.arcade ??= {})[game.id] = score;
  const key = `arcade:${game.ach.id}`;
  let achKey: string | null = null;
  if (score >= game.ach.score && !p.achievements[key]) {
    p.achievements[key] = { at: Date.now(), count: 1 };
    achKey = key;
  }
  return { best: Math.max(prev, score), record, achKey };
}
