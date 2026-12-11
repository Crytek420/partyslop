import type { Grid, IconKit } from '../game-icons.ts';

/** Hordenalarm: a green zombie hand reaching up, a red alarm light blinking over it. */
export default ({ fromRows }: IconKit): Grid =>
  fromRows([
    '......kkkk......',
    '.....krrrrk.....',
    '....krRrrrrk....',
    '....kRrrwrrk....',
    '...kkkkkkkkkk...',
    '...kMMMMMMMMk...',
    '...kkkkkkkkkk...',
    '..k.k.k.k.......',
    '.kgkgkgkgk......',
    '.kgkgkgkgk.kk...',
    '.kgggggggkkgk...',
    '.kgGggggggggk...',
    '.kgGgggggggk....',
    '..kGGgggggk.....',
    '...kdddddk......',
    '...kdDDDdk......',
  ]);
