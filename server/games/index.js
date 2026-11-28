// Registry of all available games. To add a game, create server/games/<id>/index.js,
// public/games/<id>/{host,player}.js and register it here. See server/games/README.md.
import quiz from './quiz/index.js';
import poker from './poker/index.js';
import songs from './songs/index.js';
import whoami from './whoami/index.js';
import bluff from './bluff/index.js';
import price from './price/index.js';
import draw from './draw/index.js';
import taboo from './taboo/index.js';
import geo from './geo/index.js';
import durak from './durak/index.js';
import quip from './quip/index.js';

export const games = new Map([quiz, poker, songs, whoami, bluff, price, draw, taboo, geo, durak, quip].map((g) => [g.id, g]));
