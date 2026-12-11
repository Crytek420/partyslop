import type { Grid, IconKit } from '../game-icons.ts';

/** Krabbenvolley: a red crab with its claws up, a beach volleyball over its head. */
export default ({ fromRows }: IconKit): Grid =>
  fromRows([
    '......wyyw......',
    '.....wyyyww.....',
    '.....bbwwwy.....',
    '.....wbbbyy.....',
    '......wbby......',
    '................',
    '.rr..........rr.',
    '.rRr..w..w..rRr.',
    '..rr..k..k..rr..',
    '...r.rrrrrr.r...',
    '....rrrrrrrr....',
    '...rrrkrrkrrr...',
    '...rrrrkkrrrr...',
    '....RRRRRRRR....',
    '...R.R.RR.R.R...',
    '..R..R....R..R..',
  ]);
