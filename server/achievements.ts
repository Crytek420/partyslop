/**
 * Achievements are namespaced "<game>:<id>". Core achievements use the namespace "core".
 * Each game module defines its own list in `achievements` with translations in its i18n file
 * under ach.<id>.name / ach.<id>.desc.
 */
import type { GameAchievement, GameDef, Profile } from './types.ts';
import type { Translate } from './i18n.ts';
import { ARCADE_ACHIEVEMENTS } from './arcade.ts';
import { maskProfanity } from './text.ts';

/** An achievement with its texts, keyed "<game>:<id>". */
export interface AchievementDef {
  key: string;
  game: string;
  icon: string;
  secret: boolean;
  name: string;
  desc: string;
  /** texts for SFW lobbies (only for `nsfw` achievements) – use achText() */
  sfw?: { name: string; desc: string };
}

/** Name and description of an achievement as a lobby shows them (`sfw`: the family-friendly texts). */
export const achText = (a: AchievementDef, sfw: boolean): { name: string; desc: string } =>
  sfw && a.sfw ? a.sfw : a;

/**
 * Core achievements that follow from a profile's stats. They are checked after every game and
 * when a phone connects – so a rule added later is granted retroactively (with its items).
 */
export const CORE_ACHIEVEMENTS: (GameAchievement & { earned: (p: Profile) => boolean })[] = [
  { id: 'first_game', icon: '🎈', earned: (p) => p.stats.gamesPlayed >= 1 },
  { id: 'first_win', icon: '🥇', earned: (p) => p.stats.gamesWon >= 1 },
  { id: 'games_10', icon: '🎮', earned: (p) => p.stats.gamesPlayed >= 10 },
  { id: 'wins_10', icon: '👑', earned: (p) => p.stats.gamesWon >= 10 },
  { id: 'games_50', icon: '🦉', earned: (p) => p.stats.gamesPlayed >= 50 },
];

/** Keys of the core achievements a profile has earned by its stats but not unlocked yet. */
export const missingCoreAchievements = (p: Profile) =>
  CORE_ACHIEVEMENTS.filter((a) => a.earned(p) && !p.achievements[`core:${a.id}`]).map(
    (a) => `core:${a.id}`,
  );

export function buildRegistry(
  games: Map<string, GameDef>,
  t: Translate,
): Map<string, AchievementDef> {
  const reg = new Map<string, AchievementDef>();
  const add = (ns: string, a: GameAchievement, prefix: string) => {
    const k = `${prefix}.ach.${a.id}`;
    const name = t(`${k}.name`);
    const desc = t(`${k}.desc`);
    // an own SFW text if there is one (t returns the key when it's missing), else masked
    const own = (key: string, fallback: string) => (t(key) === key ? fallback : t(key));
    reg.set(`${ns}:${a.id}`, {
      key: `${ns}:${a.id}`,
      game: ns,
      icon: a.icon,
      secret: !!a.secret,
      name,
      desc,
      ...(a.nsfw
        ? {
            sfw: {
              name: own(`${k}.sfwName`, maskProfanity(name)),
              desc: own(`${k}.sfwDesc`, maskProfanity(desc)),
            },
          }
        : {}),
    });
  };
  for (const a of CORE_ACHIEVEMENTS) add('core', a, 'core');
  for (const g of games.values()) for (const a of g.achievements || []) add(g.id, a, g.id);
  for (const a of ARCADE_ACHIEVEMENTS) add('arcade', a, 'arcade');
  return reg;
}
