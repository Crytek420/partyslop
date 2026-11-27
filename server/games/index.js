// Registry of all available games. To add a game, create server/games/<id>/index.js,
// public/games/<id>/{host,player}.js and register it here. See server/games/README.md.
import quiz from './quiz/index.js';

export const games = new Map([quiz].map((g) => [g.id, g]));
