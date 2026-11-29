/**
 * Achievements are namespaced "<game>:<id>". Core achievements use the namespace "core".
 * Each game module defines its own list in `achievements` with translations in its i18n file
 * under ach.<id>.name / ach.<id>.desc.
 */
import type { GameAchievement, GameDef } from './types.ts';
import type { Translate } from './i18n.ts';

/** An achievement with its texts, keyed "<game>:<id>". */
export interface AchievementDef {
  key: string;
  game: string;
  icon: string;
  secret: boolean;
  name: string;
  desc: string;
}

export const CORE_ACHIEVEMENTS: GameAchievement[] = [
  { id: 'first_game', icon: '🎈' },
  { id: 'first_win', icon: '🥇' },
  { id: 'games_10', icon: '🎮' },
  { id: 'wins_10', icon: '👑' },
  { id: 'games_50', icon: '🦉' },
];

export function buildRegistry(games: Map<string, GameDef>, t: Translate): Map<string, AchievementDef> {
  const reg = new Map<string, AchievementDef>();
  const add = (ns: string, a: GameAchievement, prefix: string) => reg.set(`${ns}:${a.id}`, {
    key: `${ns}:${a.id}`,
    game: ns,
    icon: a.icon,
    secret: !!a.secret,
    name: t(`${prefix}.ach.${a.id}.name`),
    desc: t(`${prefix}.ach.${a.id}.desc`),
  });
  for (const a of CORE_ACHIEVEMENTS) add('core', a, 'core');
  for (const g of games.values()) for (const a of g.achievements || []) add(g.id, a, g.id);
  return reg;
}
