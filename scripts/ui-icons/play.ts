// UI icons, part 2: games (reactions, items, status), wardrobe slots and the arcade.
import {
  draw,
  paste,
  disk,
  face,
  eyes,
  layer,
  seg,
  ring,
  rect,
  put,
  at,
  ellipse,
  vline,
  hline,
} from './kit.ts';

const ROWS = (...rows: string[]) => rows;

export const PLAY: Record<string, string[]> = {
  'dot-on': draw((g) => {
    disk(g, 8, 8, 5, 'g', 'G');
    rect(g, 5, 5, 2, 1, 'w');
    put(g, 5, 6, 'w');
  }),
  'dot-off': draw((g) => {
    disk(g, 8, 8, 5, 'w', 'm');
  }),

  flag: ROWS(
    '................',
    '...m............',
    '...mrrrrrrrr....',
    '...mrrrrrrrrrr..',
    '...mrrrrrrrrrr..',
    '...mrrrrrrrrR...',
    '...mRRRRRRR.....',
    '...m............',
    '...m............',
    '...m............',
    '...m............',
    '...m............',
    '...m............',
    '..mmm...........',
    '................',
    '................',
  ),

  bug: draw((g) => {
    put(g, 5, 1, 'D');
    put(g, 10, 1, 'D');
    disk(g, 8, 4, 2.6, 'D');
    layer(g, (t) => {
      disk(t, 8, 9.5, 5.3, 'r', 'R');
      vline(t, 7, 5, 14, 'k');
      vline(t, 8, 5, 14, 'k');
      for (const [x, y] of [
        [4, 8],
        [11, 8],
        [5, 11],
        [10, 11],
      ])
        rect(t, x, y, 1, 1, 'k');
      put(t, 4, 6, 'w');
    });
  }),

  memo: draw((g) => {
    rect(g, 2, 1, 10, 14, 'w');
    rect(g, 2, 14, 10, 1, 'm');
    for (const [y, w] of [
      [3, 7],
      [5, 6],
      [7, 7],
      [9, 5],
      [11, 6],
    ])
      hline(g, 3, 3 + w - 1, y, 'M');
    layer(g, (t) => {
      seg(t, 14, 2, 8, 8, 1.6, (x, y, tt) => (tt < 0.15 ? 'p' : tt > 0.85 ? 's' : 'y'));
      put(t, 7, 9, 'k');
    });
  }),

  octopus: draw((g) => {
    ellipse(g, 8, 6.5, 5.5, 4.8, 'p');
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) if (at(g, x, y) === 'p' && x + y > 15) put(g, x, y, 'P');
    paste(g, 1, 10, ['.pppppppppppp.', 'pp.pp.pp.pp.pp', 'p..p..pp..p..p', '.pp..p....p.pp']);
    rect(g, 5, 6, 1, 2, 'k');
    rect(g, 10, 6, 1, 2, 'k');
    put(g, 4, 3, 'w');
  }),

  picture: ROWS(
    '................',
    '................',
    '.nnnnnnnnnnnnnn.',
    '.nccccccccccccn.',
    '.ncccccccccyycn.',
    '.ncccccccccyycn.',
    '.nccccccccccccn.',
    '.ncccggcccccccn.',
    '.nccggggccgcccn.',
    '.ncggggggggggcn.',
    '.nggggggggggggn.',
    '.nGGGGGGGGGGGGn.',
    '.nnnnnnnnnnnnnn.',
    '................',
    '................',
    '................',
  ),

  crayon: draw((g) => {
    for (let y = 0; y < 16; y++)
      for (let x = 2; x <= 13; x++) {
        const d = x + y - 15;
        if (x === 2 && d !== 0) continue;
        if (Math.abs(d) > 1) continue;
        if (x <= 4) put(g, x, y, d > 0 ? 'P' : 'p');
        else if (x >= 7 && x <= 10) put(g, x, y, d > 0 ? 'm' : 'w');
        else put(g, x, y, d > 0 ? 'P' : 'p');
      }
  }),

  gift: ROWS(
    '................',
    '...yyy....yyy...',
    '...y..yyyy..y...',
    '....yyyyyyyy....',
    '.rrrrrryyrrrrrr.',
    '.rrrrrryyrrrrrr.',
    '.RRRRRRYYRRRRRR.',
    '..rrrrryyrrrrr..',
    '..rrrrryyrrrrR..',
    '..rrrrryyrrrrR..',
    '..rrrrryyrrrrR..',
    '..rrrrryyrrrrR..',
    '..rrrrryyrrrrR..',
    '..RRRRRYYRRRRR..',
    '................',
    '................',
  ),

  trophy: ROWS(
    '................',
    '...yyyyyyyyyy...',
    '.yyywyyyyyyyYyy.',
    '.y.ywyyyyyyyY.y.',
    '.y.ywyyyyyyyY.y.',
    '.yyyyyyyyyyyYyy.',
    '...yyyyyyyyYY...',
    '....yyyyyyYY....',
    '.....yyyyYY.....',
    '.......YY.......',
    '.......YY.......',
    '.....yyyyYY.....',
    '....nnnnnnnn....',
    '....NNNNNNNN....',
    '................',
    '................',
  ),

  skull: ROWS(
    '................',
    '................',
    '....wwwwwwww....',
    '...wwwwwwwwww...',
    '..wwwwwwwwwwww..',
    '..wwwwwwwwwwww..',
    '..wwkkkwwkkkwm..',
    '..wwkkkwwkkkwm..',
    '..wwwkwwwwkwwm..',
    '...wwwwkkwwwm...',
    '...mwwwwwwwmm...',
    '....wkwkwkwm....',
    '....mmmmmmmm....',
    '................',
    '................',
    '................',
  ),

  sparkles: ROWS(
    '................',
    '............y...',
    '...........yyy..',
    '......y.....y...',
    '......y.........',
    '.....yyy........',
    '..yyyyyyyyy.....',
    '.....yyy........',
    '......y.........',
    '......y.........',
    '................',
    '............y...',
    '...........yyy..',
    '............y...',
    '................',
    '................',
  ),

  forbidden: draw((g) => {
    ring(g, 8, 8, 6.5, 2, 'r');
    seg(g, 3.5, 3.5, 11.5, 11.5, 1.8, 'r');
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) if (at(g, x, y) === 'r' && x + y > 17) put(g, x, y, 'R');
  }),

  bulb: draw((g) => {
    disk(g, 8, 6, 4.6, 'y', 'Y');
    put(g, 6, 4, 'w');
    put(g, 5, 5, 'w');
    rect(g, 6, 10, 4, 1, 'Y');
    rect(g, 6, 11, 4, 1, 'm');
    rect(g, 6, 12, 4, 1, 'M');
    rect(g, 7, 13, 2, 1, 'M');
  }),

  finish: ROWS(
    '................',
    '..m.............',
    '..mwwkkwwkkww...',
    '..mwwkkwwkkww...',
    '..mkkwwkkwwkk...',
    '..mkkwwkkwwkk...',
    '..mwwkkwwkkww...',
    '..mwwkkwwkkww...',
    '..m.............',
    '..m.............',
    '..m.............',
    '..m.............',
    '..m.............',
    '.mmm............',
    '................',
    '................',
  ),

  bowling: draw((g) => {
    paste(g, 3, 1, [
      '..ww..',
      '.wwww.',
      '.wwww.',
      '..ww..',
      '..rr..',
      '.wwww.',
      'wwwwww',
      'wwwwww',
      'wwwwwm',
      'wwwwwm',
      '.wwwm.',
      '.mmmm.',
    ]);
    layer(g, (t) => {
      disk(t, 11, 10.5, 3.6, 'b', 'B');
      put(t, 10, 9, 'k');
      put(t, 12, 9, 'k');
      put(t, 11, 11, 'k');
    });
  }),

  shield: ROWS(
    '................',
    '..mmmmmmmmmmmm..',
    '..mbbbbbBBBBBm..',
    '..mbbbbbBBBBBm..',
    '..mbbbbbBBBBBm..',
    '..mbbbbbBBBBBm..',
    '..mbbbbbBBBBBm..',
    '..mbbbbbBBBBBm..',
    '...mbbbbBBBBm...',
    '...mbbbbBBBBm...',
    '....mbbbBBBm....',
    '.....mbbBBm.....',
    '......mbBm......',
    '.......mm.......',
    '................',
    '................',
  ),

  shush: draw((g) => {
    disk(g, 8, 7.5, 6, 'y', 'Y');
    eyes(g, 5);
    hline(g, 5, 6, 10, 'k');
    hline(g, 9, 10, 10, 'k');
    layer(g, (t) => {
      rect(t, 7, 8, 2, 5, 's');
      rect(t, 6, 12, 4, 3, 's');
      vline(t, 8, 8, 12, 'S');
      hline(t, 6, 9, 14, 'S');
    });
  }),

  siren: ROWS(
    '................',
    '..^....^^....^..',
    '...^........^...',
    '.....rrrrrr.....',
    '....rwwrrrrr....',
    '....rwrrrrrR....',
    '....rrrrrrrR....',
    '....rrrrrrRR....',
    '....rrrrrrRR....',
    '....RRRRRRRR....',
    '..mmmmmmmmmmmm..',
    '..MMMMMMMMMMMM..',
    '................',
    '................',
    '................',
    '................',
  ),

  target: draw((g) => {
    disk(g, 7.5, 8.5, 6, 'r');
    disk(g, 7.5, 8.5, 4.5, 'w');
    disk(g, 7.5, 8.5, 3, 'r');
    disk(g, 7.5, 8.5, 1.4, 'w');
    layer(g, (t) => {
      seg(t, 7, 8, 12, 3, 1, 'd');
      put(t, 13, 1, 'c');
      put(t, 13, 2, 'c');
      put(t, 14, 2, 'c');
      put(t, 12, 1, 'c');
      put(t, 14, 3, 'c');
    });
  }),

  crown: ROWS(
    '................',
    '................',
    '................',
    '..y....yy....y..',
    '..yy...yy...yy..',
    '..yyy.yyyy.yyy..',
    '..yyyyyyyyyyyy..',
    '..yyyryycyyryy..',
    '..yyyyyyyyyyyY..',
    '..yyyyyyyyyyYY..',
    '..YYYYYYYYYYYY..',
    '................',
    '................',
    '................',
    '................',
    '................',
  ).map((r, i, a) => a[(i + 13) % 16]),

  'money-wings': ROWS(
    '................',
    '................',
    '................',
    '.ww..........ww.',
    '.www........www.',
    '.wwwwggggggwwww.',
    '..wwwgGGGGgwww..',
    '...wwgGggGgww...',
    '....wgGggGgw....',
    '.....gGGGGg.....',
    '.....gggggg.....',
    '.....GGGGGG.....',
    '................',
    '................',
    '................',
    '................',
  ),

  speechless: face((g) => eyes(g, 6)),

  dice: ROWS(
    '................',
    '................',
    '..wwwwwwwwwwww..',
    '..wwwwwwwwwwwm..',
    '..wwkkwwwwkkwm..',
    '..wwkkwwwwkkwm..',
    '..wwwwwwwwwwwm..',
    '..wwwwwkkwwwwm..',
    '..wwwwwkkwwwwm..',
    '..wwwwwwwwwwwm..',
    '..wwkkwwwwkkwm..',
    '..wwkkwwwwkkwm..',
    '..wwwwwwwwwwwm..',
    '..mmmmmmmmmmmm..',
    '................',
    '................',
  ),

  writing: draw((g) => {
    hline(g, 1, 6, 14, 'c');
    seg(g, 3, 13, 11, 5, 1.4, 'd');
    put(g, 2, 13, 'k');
    layer(g, (t) => {
      ellipse(t, 10, 6.5, 4.2, 3.6, 's');
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++) if (at(t, x, y) === 's' && x + y > 18) put(t, x, y, 'S');
      hline(t, 8, 12, 4, 'S');
    });
  }),

  fire: ROWS(
    '................',
    '.......r........',
    '......rr........',
    '......rrr..r....',
    '.....rrrr..rr...',
    '..r..rrrrr.rrr..',
    '..rr.rrorrrrrr..',
    '..rrrrroorrrrr..',
    '.rrrrrooooorrrr.',
    '.rrrroooyooorrr.',
    '.rrroooyyyooorr.',
    '.Rrrooyyyyyoorr.',
    '..Rrooyyyyyoor..',
    '...RRooyyyooR...',
    '.....RRRRRR.....',
    '................',
  ),

  tomato: draw((g) => {
    disk(g, 8, 9, 5.8, 'r', 'R');
    put(g, 5, 7, 'w');
    put(g, 5, 8, 'w');
    paste(g, 5, 2, ['...g..', '.gggg.', 'gg..gg']);
  }),

  radio: ROWS(
    '................',
    '............m...',
    '...........m....',
    '..........m.....',
    '.........m......',
    '.nnnnnnnnnnnnnn.',
    '.nmmmmmmnnyyyyn.',
    '.nmkmkmmnnyykyn.',
    '.nmmmmmmnnyyyyn.',
    '.nmkmkmmnnnnnnn.',
    '.nmmmmmmnnkknkn.',
    '.nmkmkmmnnkknkn.',
    '.nmmmmmmnnnnnnn.',
    '.NNNNNNNNNNNNNN.',
    '................',
    '................',
  ),

  salad: ROWS(
    '................',
    '................',
    '................',
    '.....g..g.g.....',
    '...gggggggggg...',
    '..ggrggGggrggg..',
    '.gggggggggGgggg.',
    '.cccccccccccccc.',
    '.cccccccccccccC.',
    '..ccccccccccCC..',
    '...ccccccccCC...',
    '....CCCCCCCC....',
    '......CCCC......',
    '................',
    '................',
    '................',
  ),

  scissors: ROWS(
    '................',
    '...m........m...',
    '...mm......mm...',
    '....mm....mm....',
    '.....mm..mm.....',
    '......mmmm......',
    '.......kk.......',
    '......mmmm......',
    '.....rr..rr.....',
    '....rr....rr....',
    '..rrrr....rrrr..',
    '.rr..rr..rr..rr.',
    '.rr..rr..rr..rr.',
    '..rrrr....rrrr..',
    '................',
    '................',
  ),

  magnifier: draw((g) => {
    seg(g, 10, 10, 13, 13, 2.2, 'n');
    ring(g, 6.5, 6.5, 5, 1.4, 'm');
    ellipse(g, 6.5, 6.5, 3.6, 3.6, 'l');
    put(g, 4, 5, 'w');
    put(g, 5, 4, 'w');
  }),

  coin: draw((g) => {
    disk(g, 8, 8, 6.5, 'y', 'Y');
    ring(g, 8, 8, 4.6, 1, 'Y');
    rect(g, 7, 5, 2, 6, 'Y');
    put(g, 4, 4, 'w');
    put(g, 3, 5, 'w');
  }),

  ghost: ROWS(
    '................',
    '.....wwwwww.....',
    '....wwwwwwww....',
    '...wwwwwwwwww...',
    '...wwkkwwkkww...',
    '...wwkkwwkkww...',
    '...wwwwwwwwww...',
    '...wwwwkkwwwm...',
    '...wwwwkkwwwm...',
    '...wwwwwwwwwm...',
    '...wwwwwwwwwm...',
    '...wwwwwwwwmm...',
    '...ww.www.wwm...',
    '...w...w...m....',
    '................',
    '................',
  ),

  boom: ROWS(
    '................',
    '.......r........',
    '..r....rr...r...',
    '...rr.rrrr.rr...',
    '...rrrroorrrr...',
    '.rrrroooooorrrr.',
    '..rroooyyooorr..',
    '...rooyyyyoor...',
    '..rrooyyyyyorr..',
    '.rrrooyyyyoorrr.',
    '...rrooooooorr..',
    '..rrrrroooorrrr.',
    '...rr.rrrr.rr...',
    '..r....rr...r...',
    '.......r........',
    '................',
  ),

  question: ROWS(
    '................',
    '................',
    '.....rrrrr......',
    '....rrrrrrr.....',
    '....rrR..rrR....',
    '........rrrR....',
    '.......rrrR.....',
    '......rrrR......',
    '......rrR.......',
    '......rrR.......',
    '................',
    '......rrR.......',
    '......RRR.......',
    '................',
    '................',
    '................',
  ),

  bomb: draw((g) => {
    disk(g, 7, 9.5, 5, 'd', 'D');
    put(g, 4, 7, 'M');
    put(g, 5, 6, 'M');
    put(g, 4, 8, 'M');
    rect(g, 8, 3, 3, 2, 'M');
    put(g, 11, 2, 'n');
    put(g, 12, 1, 'n');
    for (const [x, y] of [
      [13, 0],
      [14, 1],
      [13, 1],
      [12, 0],
      [14, 0],
    ])
      put(g, x, y, '^');
  }),

  // ---------------------------------------------------------------- wardrobe slots
  'top-hat': ROWS(
    '................',
    '................',
    '....Mddddddd....',
    '....Mddddddd....',
    '....Mddddddd....',
    '....MddddddD....',
    '....MddddddD....',
    '....MddddddD....',
    '....rrrrrrrr....',
    '....MdddddDD....',
    '.MddddddddddddD.',
    '.DDDDDDDDDDDDDD.',
    '................',
    '................',
    '................',
    '................',
  ),

  haircut: ROWS(
    '................',
    '.....nnnnnn.....',
    '...nnnnnnnnnn...',
    '..nnnnnnnnnnnn..',
    '..nnnnnnnNnnnn..',
    '..nnssssssssnn..',
    '..nnskssssksnn..',
    '..nnssssssssnn..',
    '..nnsssskkssnn..',
    '..nnnssssssnnn..',
    '..nnn.ssss.nnn..',
    '..nnn......nnn..',
    '..NNN......NNN..',
    '................',
    '................',
    '................',
  ),

  sunglasses: ROWS(
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '.dddddddddddddd.',
    '.dDDDDd..dDDDDd.',
    '.dDmDDd..dDmDDd.',
    '..dDDd....dDDd..',
    '...dd......dd...',
    '................',
    '................',
    '................',
    '................',
    '................',
  ),

  shirt: ROWS(
    '................',
    '................',
    '...bbbb..bbbb...',
    '..bbbbbbbbbbbb..',
    '.bbbbbbbbbbbbbb.',
    '.bbbbbbbbbbbbbb.',
    '.BBbbbbbbbbbbBB.',
    '...bbbbbbbbbB...',
    '...bbbbbbbbbB...',
    '...bbbbbbbbbB...',
    '...bbbbbbbbbB...',
    '...bbbbbbbbbB...',
    '...bbbbbbbbbB...',
    '...BBBBBBBBBB...',
    '................',
    '................',
  ),

  pants: ROWS(
    '................',
    '...BBBBBBBBBB...',
    '...bbbbbbbbbb...',
    '...bbbbbbbbbb...',
    '...bbbbbbbbbb...',
    '...bbbB..bbbB...',
    '...bbbB..bbbB...',
    '...bbbB..bbbB...',
    '...bbbB..bbbB...',
    '...bbbB..bbbB...',
    '...bbbB..bbbB...',
    '...bbbB..bbbB...',
    '...bbbB..bbbB...',
    '...BBBB..BBBB...',
    '................',
    '................',
  ),

  arm: ROWS(
    '................',
    '................',
    '.........sss....',
    '........sssss...',
    '........sssss...',
    '.........sssS...',
    '..........ssS...',
    '....sss...ssS...',
    '..sssssss.ssS...',
    '.ssssssssssss...',
    '.ssssssssssSS...',
    '.SSSSSSSSSSS....',
    '................',
    '................',
    '................',
    '................',
  ),

  cape: ROWS(
    '................',
    '................',
    '.....yy..yy.....',
    '....rrrrrrrr....',
    '...rrrrrrrrrR...',
    '...rrrrrrrrrR...',
    '..rrrrrrrrrrRR..',
    '..rrrrrrrrrrRR..',
    '..rrrrrrrrrrRR..',
    '.rrrrrrrrrrrRRR.',
    '.rrrrrrrrrrrRRR.',
    '.rrrrrrrrrrrRRR.',
    '.rrRrrrRrrrRRRR.',
    '.RR.RRR.RRR.RRR.',
    '................',
    '................',
  ),

  boot: ROWS(
    '................',
    '....ooooo.......',
    '....nnnnN.......',
    '....nnnnN.......',
    '....nnnnN.......',
    '....nnnnN.......',
    '....nnnnN.......',
    '....nnnnN.......',
    '....nnnnnN......',
    '....nnnnnnnnN...',
    '....nnnnnnnnnN..',
    '....nnnnnnnnnnN.',
    '....NNNNNNNNNNN.',
    '................',
    '................',
    '................',
  ),

  // ---------------------------------------------------------------- arcade
  basketball: draw((g) => {
    disk(g, 8, 8, 6.5, 'o', 'O');
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        if (at(g, x, y) === '.') continue;
        const l = Math.abs(Math.hypot(x + 0.5 + 1.5, y + 0.5 - 8) - 7) < 0.55;
        const r = Math.abs(Math.hypot(x + 0.5 - 17.5, y + 0.5 - 8) - 7) < 0.55;
        if (x === 7 || y === 7 || l || r) put(g, x, y, 'N');
      }
  }),

  frog: ROWS(
    '................',
    '................',
    '...ggg....ggg...',
    '..gwwwg..gwwwg..',
    '..gwkwggggwkwg..',
    '.gggggggggggggg.',
    '.gggggggggggggg.',
    '.ggkggggggggkgg.',
    '.gggkkkkkkkkggg.',
    '.gggggggggggggg.',
    '..gggggggggggG..',
    '...GGGGGGGGGG...',
    '................',
    '................',
    '................',
    '................',
  ),

  chicken: ROWS(
    '................',
    '................',
    '....r.r.........',
    '....rrr.........',
    '...wwwww........',
    '..ywkwww........',
    '.yywwwww....ww..',
    '...rwwww...www..',
    '....wwwwwwwwww..',
    '....wwwwwwwwwm..',
    '....wwwwwwwwmm..',
    '.....mwwwwwmm...',
    '......mmmmmm....',
    '.......y..y.....',
    '......yy.yy.....',
    '................',
  ),
};
