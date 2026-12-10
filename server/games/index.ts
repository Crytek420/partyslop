// Registry of all available games. To add a game, create server/games/<id>/index.ts,
// client/games/<id>/{host,player}.ts and register it here. See server/games/README.md.
import quiz from './quiz/index.ts';
import poker from './poker/index.ts';
import songs from './songs/index.ts';
import whoami from './whoami/index.ts';
import bluff from './bluff/index.ts';
import price from './price/index.ts';
import draw from './draw/index.ts';
import taboo from './taboo/index.ts';
import geo from './geo/index.ts';
import durak from './durak/index.ts';
import quip from './quip/index.ts';
import karaoke from './karaoke/index.ts';
import muehle from './muehle/index.ts';
import memory from './memory/index.ts';
import bowling from './bowling/index.ts';
import snapshot from './snapshot/index.ts';
import salad from './salad/index.ts';
import rap from './rap/index.ts';
import blast from './blast/index.ts';
import type { GameDef } from '../types.ts';

const all: GameDef[] = [quiz, poker, songs, whoami, bluff, price, draw, taboo, geo, durak, quip, karaoke, muehle, memory, bowling, snapshot, salad, rap, blast];

/** Every game, beta ones included: texts and achievements (earned titles stay visible). */
export const allGames = new Map(all.map((g) => [g.id, g]));

/** The games players can pick: without the `beta` ones unless beta games are on (config.betaGames). */
export function enabledGames(betaGames: boolean): Map<string, GameDef> {
  return new Map(all.filter((g) => betaGames || !g.beta).map((g) => [g.id, g]));
}
