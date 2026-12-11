// UI icons, part 3: achievements, game items, game modes and fallback game icons.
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
  type G,
} from './kit.ts';

const ROWS = (...rows: string[]) => rows;
/** Repaints `from` pixels in the lower right half (x + y > k) with `to`. */
const shade = (g: G, from: string, to: string, k = 16) => {
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) if (at(g, x, y) === from && x + y > k) put(g, x, y, to);
};
/** A person: head, hair and a body in `color`. */
const person = (g: G, cx: number, top: number, color: string, hair: string, h = 6) => {
  disk(g, cx, top + 2, 2, 's');
  hline(g, Math.round(cx - 2), Math.round(cx + 1), top, hair);
  rect(g, Math.round(cx - 2), top + 4, 4, h, color);
};

export const AWARDS: Record<string, string[]> = {
  balloon: draw((g) => {
    ellipse(g, 8, 6, 4.5, 5.2, 'r');
    shade(g, 'r', 'R', 17);
    put(g, 6, 3, 'w');
    put(g, 5, 4, 'w');
    rect(g, 7, 11, 2, 1, 'R');
    put(g, 8, 12, '*');
    put(g, 7, 13, '*');
    put(g, 8, 14, '*');
  }),

  medal: draw((g) => {
    seg(g, 3, 1, 7, 6, 1.8, 'b');
    seg(g, 12, 1, 8, 6, 1.8, 'r');
    layer(g, (t) => {
      disk(t, 8, 10.5, 4.3, 'y', 'Y');
      vline(t, 8, 8, 12, 'Y');
      put(t, 7, 9, 'Y');
    });
  }),

  owl: ROWS(
    '................',
    '..n..........n..',
    '..nn........nn..',
    '..nnnnnnnnnnnn..',
    '.nnwwwnnnnwwwnn.',
    '.nwwkwwnnwwkwwn.',
    '.nwwkwwnnwwkwwn.',
    '.nnwwwnyynwwwnn.',
    '.nnnnnnyynnnnnn.',
    '..nssssssssssn..',
    '..nsSsSsSsSsSn..',
    '..nssssssssssn..',
    '...nNNNNNNNNn...',
    '....yy....yy....',
    '................',
    '................',
  ),

  chain: draw((g) => {
    const link = (t: G, cx: number, cy: number) => {
      ring(t, cx, cy, 3.4, 1.7, 'w');
      shade(t, 'w', 'm', Math.round(cx + cy));
    };
    link(g, 4, 12);
    layer(g, (t) => link(t, 8, 8));
    layer(g, (t) => link(t, 12, 4));
  }),

  bricks: ROWS(
    '................',
    '................',
    '.oooooo.ooooooo.',
    '.OOOOOO.OOOOOOO.',
    '................',
    '.ooo.ooooooo.oo.',
    '.OOO.OOOOOOO.OO.',
    '................',
    '.oooooo.ooooooo.',
    '.OOOOOO.OOOOOOO.',
    '................',
    '.ooo.ooooooo.oo.',
    '.OOO.OOOOOOO.OO.',
    '................',
    '................',
    '................',
  ),

  dove: ROWS(
    '................',
    '................',
    '.........ww.....',
    '........www.....',
    '.......wwww.....',
    '..wk..wwwww.....',
    '.ywwwwwwwwww....',
    '...wwwwwwwwwww..',
    '....wwwwwwwwwwm.',
    '.....mwwwwwm.mm.',
    '......mmmm......',
    '.......g.g......',
    '......gg.gg.....',
    '................',
    '................',
    '................',
  ),

  ladder: ROWS(
    '...nN......nN...',
    '...nN......nN...',
    '...nnnnnnnnnN...',
    '...nN......nN...',
    '...nN......nN...',
    '...nN......nN...',
    '...nnnnnnnnnN...',
    '...nN......nN...',
    '...nN......nN...',
    '...nN......nN...',
    '...nnnnnnnnnN...',
    '...nN......nN...',
    '...nN......nN...',
    '...nN......nN...',
    '................',
    '................',
  ).map((r, i) => (i === 0 ? '................' : r)),

  bubbles: draw((g) => {
    ring(g, 6, 9.5, 4.8, 1, 'l');
    put(g, 4, 7, 'w');
    put(g, 3, 8, 'w');
    ring(g, 12, 4, 2.8, 1, 'l');
    put(g, 11, 3, 'w');
    ring(g, 12.5, 12, 2, 1, 'l');
  }),

  liar: draw((g) => {
    disk(g, 7, 8, 6, 'y', 'Y');
    rect(g, 4, 6, 1, 2, 'k');
    rect(g, 8, 6, 1, 2, 'k');
    hline(g, 4, 8, 11, 'k');
    layer(g, (t) => {
      rect(t, 7, 8, 8, 2, 'o');
      hline(t, 7, 14, 9, 'O');
    });
  }),

  halo: draw((g) => {
    disk(g, 8, 9.5, 5.5, 'y', 'Y');
    rect(g, 5, 8, 1, 2, 'k');
    rect(g, 10, 8, 1, 2, 'k');
    put(g, 5, 12, 'k');
    hline(g, 6, 9, 13, 'k');
    put(g, 10, 12, 'k');
    ring(g, 8, 2, 4.5, 1, 'c');
    for (let y = 3; y < 16; y++)
      for (let x = 0; x < 16; x++) if (at(g, x, y) === 'c') put(g, x, y, '.');
    hline(g, 4, 11, 1, 'c');
    hline(g, 3, 12, 2, 'C');
  }),

  sheep: ROWS(
    '................',
    '................',
    '................',
    '....ww.ww.......',
    '..wwwwwwwww.dd..',
    '.wwwwwwwwwwwddd.',
    '.wwwwwwwwwwwdkd.',
    '.wwwwwwwwwwwddd.',
    '.wwwwwwwwwwww...',
    '..wmwwmwwmwm....',
    '...d.d...d.d....',
    '...d.d...d.d....',
    '................',
    '................',
    '................',
    '................',
  ).map((r, i, a) => a[(i + 15) % 16]),

  turkey: draw((g) => {
    const bands = 'royoryoro';
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const dx = x + 0.5 - 8,
          dy = y + 0.5 - 10,
          d = Math.hypot(dx, dy);
        if (d > 7.2 || d < 3 || dy > 0.5) continue;
        const a = Math.atan2(-dy, dx);
        put(
          g,
          x,
          y,
          bands[Math.max(0, Math.min(bands.length - 1, Math.floor((a / Math.PI) * bands.length)))],
        );
      }
    layer(g, (t) => {
      disk(t, 8, 10.5, 3.8, 'n', 'N');
      rect(t, 7, 4, 2, 4, 'n');
      put(t, 7, 5, 'k');
      put(t, 6, 6, 'y');
      put(t, 7, 7, 'r');
    });
  }),

  wand: draw((g) => {
    seg(g, 3, 13, 10, 6, 1.6, (x, y, t) => (t > 0.8 ? 'w' : 'd'));
    for (const [x, y] of [
      [12, 2],
      [13, 4],
      [11, 1],
      [14, 3],
      [12, 3],
      [13, 2],
    ])
      put(g, x, y, '^');
    for (const [x, y] of [
      [8, 2],
      [14, 7],
    ])
      put(g, x, y, '*');
  }),

  broom: ROWS(
    '................',
    '............nn..',
    '...........nn...',
    '..........nn....',
    '.........nn.....',
    '........nn......',
    '.......nn.......',
    '.....rrrr.......',
    '....rrrr........',
    '...yyyyyy.......',
    '..yyyyyyY.......',
    '.yyyyyyYY.......',
    '.yyyyyYY........',
    '.yYyYyY.........',
    '................',
    '................',
  ),

  hole: draw((g) => {
    ellipse(g, 8, 9, 6.5, 3.5, 'M');
    ellipse(g, 8, 9.6, 5.4, 2.6, 'k');
  }),

  'test-tube': ROWS(
    '................',
    '....mmmmmmmm....',
    '.....wllllw.....',
    '.....wllllw.....',
    '.....wllllw.....',
    '.....wllllw.....',
    '.....gggggG.....',
    '.....gwgggG.....',
    '.....gggggG.....',
    '.....ggwggG.....',
    '.....gggggG.....',
    '.....gggggG.....',
    '......gggG......',
    '.......GG.......',
    '................',
    '................',
  ),

  palette: draw((g) => {
    ellipse(g, 8, 8, 6.5, 5.5, 'o');
    shade(g, 'o', 'O', 18);
    ellipse(g, 11, 10.5, 1.3, 1.3, '.');
    rect(g, 4, 5, 2, 2, 'r');
    rect(g, 7, 4, 2, 2, 'y');
    rect(g, 10, 5, 2, 2, 'b');
    rect(g, 3, 8, 2, 2, 'g');
    rect(g, 5, 11, 2, 2, 'u');
  }),

  eagle: ROWS(
    '................',
    '................',
    '................',
    '.n............n.',
    '.nn....ww....nn.',
    '.nnn..wkww..nnn.',
    '..nnn.yyww.nnn..',
    '..nnnnnwwnnnnn..',
    '...nnnnnnnnnn...',
    '....NnnnnnnN....',
    '......nnnn......',
    '.....NnnnnN.....',
    '.....yy..yy.....',
    '................',
    '................',
    '................',
  ),

  swirl: draw((g) => {
    for (let a = 0; a < Math.PI * 4.2; a += 0.02) {
      const r = 0.6 + a * 0.47;
      put(
        g,
        Math.floor(8 + r * Math.cos(a)),
        Math.floor(8 + r * Math.sin(a)),
        a > Math.PI * 2 ? 'c' : 'b',
      );
    }
  }),

  runner: ROWS(
    '................',
    '.........ss.....',
    '.........ss.....',
    '......bbbbb.....',
    '.....s.bbbbbbs..',
    '....s..bbbb.....',
    '.......bbbb.....',
    '.......dddd.....',
    '......dd..dd....',
    '.....dd....dd...',
    '....ss......ss..',
    '...ss.......s...',
    '..rr........rr..',
    '................',
    '................',
    '................',
  ),

  shark: ROWS(
    '................',
    '................',
    '................',
    '.......M........',
    '......MM........',
    '.....MMM........',
    '...mmmmmmmmm..M.',
    '..mmmmmmmmmmmMM.',
    '.mkmmmmmmmmmmM..',
    '.wwwwwwwwwmmmMM.',
    '..wkkkwwwwmm..M.',
    '....wwwwm.......',
    '................',
    '................',
    '................',
    '................',
  ),

  compass: draw((g) => {
    disk(g, 8, 8, 6.5, 'y', 'Y');
    disk(g, 8, 8, 5, 'w', 'm');
    seg(g, 8, 7, 11, 4, 1.3, 'r');
    seg(g, 7, 8, 4, 11, 1.3, 'M');
    put(g, 7, 7, 'k');
    put(g, 8, 8, 'k');
  }),

  'upside-down': face((g) => {
    eyes(g, 8);
    hline(g, 6, 9, 4, 'k');
    put(g, 5, 5, 'k');
    put(g, 10, 5, 'k');
  }),

  scroll: ROWS(
    '................',
    '..ssssssssss....',
    '.sSSSSSSSSSSs...',
    '..ssssssssss....',
    '...ssssssssss...',
    '...sNNNNNNNss...',
    '...ssssssssss...',
    '...sNNNNNssss...',
    '...ssssssssss...',
    '...sNNNNNNNss...',
    '...ssssssssss...',
    '...SSSSSSSSSS...',
    '....ssssssssss..',
    '...sSSSSSSSSSSs.',
    '....ssssssssss..',
    '................',
  ),

  letters: draw((g) => {
    rect(g, 1, 3, 14, 10, 'b');
    hline(g, 1, 14, 12, 'B');
    paste(g, 3, 5, ['ww.', '..w', 'www', 'w.w', 'www']);
    paste(g, 7, 5, ['w..', 'w..', 'www', 'w.w', 'www']);
    paste(g, 11, 5, ['...', '...', 'www', 'w..', 'www']);
  }),

  clap: draw((g) => {
    ellipse(g, 6, 9.5, 3.4, 4.6, 's');
    shade(g, 's', 'S', 17);
    layer(g, (t) => {
      ellipse(t, 9.5, 8.5, 3.4, 4.6, 's');
      shade(t, 's', 'S', 19);
      vline(t, 9, 5, 8, 'S');
    });
    for (const [x, y] of [
      [2, 2],
      [3, 3],
      [8, 1],
      [8, 2],
      [13, 2],
      [12, 3],
      [1, 8],
    ])
      put(g, x, y, '^');
  }),

  hearts: draw((g) => {
    const heart = [
      '.ppp.ppp.',
      'ppppppppp',
      'ppppppppp',
      'ppppppppp',
      '.ppppppp.',
      '..ppppp..',
      '...ppp...',
      '....p....',
    ];
    paste(g, 1, 6, heart);
    shade(g, 'p', 'P', 17);
    put(g, 2, 7, 'w');
    layer(g, (t) => {
      paste(t, 8, 1, ['.pp.pp.', 'ppppppp', 'ppppppp', '.ppppp.', '..ppp..', '...p...']);
      shade(t, 'p', 'P', 15);
    });
  }),

  swords: draw((g) => {
    seg(g, 2, 2, 10, 10, 1, 'm');
    seg(g, 9, 12, 12, 9, 1, 'y');
    seg(g, 11, 11, 13, 13, 1.2, 'n');
    layer(g, (t) => {
      seg(t, 13, 2, 5, 10, 1, 'w');
      seg(t, 3, 9, 6, 12, 1, 'y');
      seg(t, 4, 11, 2, 13, 1.2, 'n');
    });
  }),

  scales: ROWS(
    '................',
    '.......yy.......',
    '..yyyyyyyyyyyy..',
    '...m...yy...m...',
    '..m.m..yy..m.m..',
    '.m...m.yy.m...m.',
    '.yyyyy.yy.yyyyy.',
    '..YYY..yy..YYY..',
    '.......yy.......',
    '.......yy.......',
    '.......yy.......',
    '.......yy.......',
    '.......yy.......',
    '....YYYYYYYY....',
    '................',
    '................',
  ),

  gem: ROWS(
    '................',
    '................',
    '................',
    '....lllccccc....',
    '...llllcccccC...',
    '..lllllccccccC..',
    '..cccccccccCCC..',
    '...ccccccccCC...',
    '....cccccccC....',
    '.....ccccCC.....',
    '......ccCC......',
    '.......cC.......',
    '................',
    '................',
    '................',
    '................',
  ).map((r, i, a) => a[(i + 15) % 16]),

  leg: ROWS(
    '................',
    '....sssss.......',
    '....sssss.......',
    '.....ssssS......',
    '.....ssssS......',
    '......sssS......',
    '......sssS......',
    '.....ssssS......',
    '.....sssS.......',
    '.....sssS.......',
    '.....sssS.......',
    '.....sssS.......',
    '.....sssssss....',
    '.....SSSSSSS....',
    '................',
    '................',
  ),

  cool: face((g) => {
    paste(g, 2, 5, ['kkkkkkkkkkkk', '.kkkk..kkkk.', '..kk....kk..']);
    put(g, 3, 5, 'M');
    put(g, 9, 5, 'M');
    put(g, 5, 10, 'k');
    hline(g, 6, 9, 11, 'k');
    put(g, 10, 10, 'k');
  }),

  'money-bag': draw((g) => {
    disk(g, 8, 9.5, 5.5, 'n', 'N');
    rect(g, 6, 2, 4, 3, 'n');
    put(g, 5, 1, 'n');
    put(g, 10, 1, 'n');
    hline(g, 6, 9, 4, 'Y');
    paste(g, 7, 7, ['yyy', 'y..', 'yyy', '..y', 'yyy']);
    put(g, 8, 6, 'y');
    put(g, 8, 12, 'y');
  }),

  facepalm: face((g) => {
    hline(g, 6, 9, 11, 'k');
    layer(g, (t) => {
      rect(t, 3, 4, 7, 4, 's');
      vline(t, 5, 4, 7, 'S');
      vline(t, 7, 4, 7, 'S');
      rect(t, 9, 6, 3, 3, 's');
    });
  }),

  pinch: ROWS(
    '................',
    '................',
    '....sssssss.....',
    '...ssssssssS....',
    '...sssss..sS....',
    '...ssss.........',
    '...ssss...sS....',
    '...sssssssssS...',
    '...ssssssssS....',
    '...ssssssS......',
    '....ssssS.......',
    '....ssssS.......',
    '....SSSSS.......',
    '................',
    '................',
    '................',
  ),

  zap: ROWS(
    '................',
    '.........yyyy...',
    '........yyyy....',
    '.......yyyy.....',
    '......yyyy......',
    '.....yyyy.......',
    '....yyyyyyyy....',
    '....yyyyyyyy....',
    '.........yyy....',
    '........yyy.....',
    '.......yyY......',
    '......yyY.......',
    '.....yY.........',
    '....yY..........',
    '................',
    '................',
  ),

  cart: ROWS(
    '................',
    '................',
    '.mmm............',
    '...m............',
    '...mmmmmmmmmmmm.',
    '...mwmwmwmwmwm..',
    '....mmmmmmmmmm..',
    '....mwmwmwmwm...',
    '.....mmmmmmmm...',
    '.....m..........',
    '.....mmmmmmmmm..',
    '................',
    '......dd....dd..',
    '......dd....dd..',
    '................',
    '................',
  ),

  twins: draw((g) => {
    for (const cx of [4, 12]) {
      put(g, cx - 2, 1, 'd');
      put(g, cx + 1, 1, 'd');
      rect(g, cx - 2, 2, 1, 1, 'd');
      rect(g, cx + 1, 2, 1, 1, 'd');
      person(g, cx, 3, 'd', 'D', 5);
      vline(g, cx - 2, 12, 14, 's');
      vline(g, cx + 1, 12, 14, 's');
    }
  }),

  brain: draw((g) => {
    ellipse(g, 8, 8, 6.5, 5.3, 'p');
    shade(g, 'p', 'P', 18);
    vline(g, 8, 3, 13, 'P');
    for (const [x, y] of [
      [4, 6],
      [5, 7],
      [11, 5],
      [12, 6],
      [4, 10],
      [5, 9],
      [11, 10],
      [10, 11],
      [6, 4],
    ])
      put(g, x, y, 'P');
  }),

  'see-no-evil': draw((g) => {
    disk(g, 2.5, 8, 1.6, 'n');
    disk(g, 13.5, 8, 1.6, 'n');
    disk(g, 8, 8, 6, 'n', 'N');
    ellipse(g, 8, 9.5, 4.2, 3.5, 's');
    put(g, 7, 11, 'k');
    put(g, 8, 11, 'k');
    layer(g, (t) => {
      rect(t, 2, 5, 5, 3, 's');
      rect(t, 9, 5, 5, 3, 's');
      hline(t, 2, 6, 7, 'S');
      hline(t, 9, 13, 7, 'S');
    });
  }),

  pen: draw((g) => {
    seg(g, 13, 2, 6, 9, 2.6, (x, y, t) => (t > 0.75 ? 'm' : x + y > 15 ? 'D' : 'd'));
    seg(g, 6, 9, 3, 12, 1.4, 'M');
    put(g, 2, 13, 'k');
    put(g, 7, 8, 'k');
  }),

  chef: draw((g) => {
    ellipse(g, 5, 3, 2.4, 2, 'w');
    ellipse(g, 11, 3, 2.4, 2, 'w');
    ellipse(g, 8, 2.5, 2.6, 2.2, 'w');
    rect(g, 4, 3, 8, 3, 'w');
    hline(g, 4, 11, 5, 'm');
    layer(g, (t) => {
      disk(t, 8, 10.5, 4, 's', 'S');
      put(t, 6, 9, 'k');
      put(t, 9, 9, 'k');
      hline(t, 6, 9, 11, 'n');
    });
  }),

  newspaper: ROWS(
    '................',
    '................',
    '..wwwwwwwwwwww..',
    '..wddddddddddm..',
    '..wwwwwwwwwwwm..',
    '..wmmmmwMMMMwm..',
    '..wmmmmwwwwwwm..',
    '..wmmmmwMMMMwm..',
    '..wwwwwwwwwwwm..',
    '..wMMMMMMMMMwm..',
    '..wwwwwwwwwwwm..',
    '..wMMMMMMMwwwm..',
    '..wwwwwwwwwwwm..',
    '..mmmmmmmmmmmm..',
    '................',
    '................',
  ),

  family: draw((g) => {
    person(g, 3.5, 1, 'b', 'n', 8);
    person(g, 12.5, 1, 'r', 'o', 8);
    layer(g, (t) => person(t, 8, 7, 'y', 'n', 4));
  }),

  telescope: draw((g) => {
    seg(g, 7, 9, 4, 14, 1, 'n');
    seg(g, 7, 9, 7, 14, 1, 'n');
    seg(g, 7, 9, 10, 14, 1, 'n');
    layer(g, (t) => {
      seg(t, 2, 10, 12, 4, 2.8, (x, y, tt) => (tt > 0.9 ? 'l' : x + y > 14 ? 'B' : 'b'));
    });
  }),

  'dotted-face': face(
    (g) => {
      eyes(g, 6, 'M');
      hline(g, 6, 9, 10, 'M');
    },
    'm',
    'M',
  ),

  calendar: ROWS(
    '................',
    '....M......M....',
    '.rrrMrrrrrrMrrr.',
    '.rrrrrrrrrrrrrr.',
    '.RRRRRRRRRRRRRR.',
    '.wwwwwwwwwwwwww.',
    '.wwkwwkwwkwwkwm.',
    '.wwwwwwwwwwwwwm.',
    '.wwkwwkwwkwwkwm.',
    '.wwwwwwwwwwwwwm.',
    '.wwkwwkwwrrwkwm.',
    '.wwwwwwwwrrwwwm.',
    '.mmmmmmmmmmmmmm.',
    '................',
    '................',
    '................',
  ),

  disc: draw((g) => {
    disk(g, 8, 8, 6.5, 'm', 'M');
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        if (at(g, x, y) === '.') continue;
        const d = x - y;
        if (d >= 3 && d <= 4) put(g, x, y, 'p');
        if (d >= 5 && d <= 6) put(g, x, y, 'l');
        if (d <= -4 && d >= -5) put(g, x, y, 'y');
      }
    disk(g, 8, 8, 2.4, 'w');
    ellipse(g, 8, 8, 1.1, 1.1, '.');
  }),

  ruler: ROWS(
    '................',
    '................',
    '................',
    '................',
    '................',
    '.yyyyyyyyyyyyyy.',
    '.ykykykykykykyy.',
    '.ykyyykyyykyyyy.',
    '.yyyyyyyyyyyyyy.',
    '.yyyyyyyyyyyyyy.',
    '.YYYYYYYYYYYYYY.',
    '................',
    '................',
    '................',
    '................',
    '................',
  ),

  'zipper-mouth': face((g) => {
    eyes(g, 5);
    for (let x = 4; x <= 11; x++) put(g, x, 10, x % 2 ? 'M' : 'w');
    rect(g, 12, 9, 1, 3, 'M');
  }),

  speaking: draw((g) => {
    ellipse(g, 6.5, 7, 4.6, 4.8, 'M');
    rect(g, 3, 11, 5, 3, 'M');
    put(g, 11, 8, 'M');
    put(g, 9, 6, 'd');
    for (const [x, y] of [
      [13, 5],
      [14, 4],
      [13, 8],
      [14, 8],
      [13, 11],
      [14, 12],
    ])
      put(g, x, y, '*');
  }),

  soap: draw((g) => {
    rect(g, 2, 7, 12, 6, 'c');
    rect(g, 3, 6, 10, 1, 'l');
    hline(g, 2, 13, 12, 'C');
    ellipse(g, 5, 4, 1.8, 1.8, 'w');
    ellipse(g, 9, 2.5, 1.3, 1.3, 'w');
    ellipse(g, 12, 4, 1, 1, 'w');
  }),

  'crystal-ball': draw((g) => {
    disk(g, 8, 7, 5.5, 'u', 'U');
    put(g, 6, 4, 'w');
    put(g, 5, 5, 'w');
    layer(g, (t) => {
      rect(t, 5, 11, 6, 1, 'N');
      rect(t, 4, 12, 8, 2, 'n');
    });
  }),

  clover: draw((g) => {
    seg(g, 9, 10, 12, 14, 1, 'G');
    for (const [cx, cy] of [
      [5.5, 5.5],
      [10.5, 5.5],
      [5.5, 10.5],
      [10.5, 10.5],
    ])
      disk(g, cx, cy, 2.8, 'g');
    shade(g, 'g', 'G', 18);
    put(g, 7, 7, 'G');
    put(g, 8, 8, 'G');
  }),

  pager: ROWS(
    '................',
    '................',
    '................',
    '.mmmmmmmmmmmmmm.',
    '.mGGGGGGGGGGGGm.',
    '.mGggGgggGgGGGm.',
    '.mGGGGGGGGGGGGm.',
    '.mmmmmmmmmmmmmm.',
    '.mmMMmmMMmmMMmm.',
    '.mmmmmmmmmmmmmm.',
    '.MMMMMMMMMMMMMM.',
    '................',
    '................',
    '................',
    '................',
    '................',
  ).map((r, i, a) => a[(i + 15) % 16]),

  dagger: draw((g) => {
    seg(g, 13, 2, 7, 8, 1.6, (x, y) => (x + y > 15 ? 'm' : 'w'));
    seg(g, 4, 7, 8, 11, 1.2, 'y');
    seg(g, 5, 10, 2, 13, 1.6, 'n');
  }),

  mushroom: ROWS(
    '................',
    '................',
    '.....rrrrrr.....',
    '...rrwwrrrrrr...',
    '..rrwwrrrrwwrr..',
    '.rrrrrrrrrwwrrr.',
    '.rrwwrrrrrrrrrR.',
    '.rrwwrrrwwrrrRR.',
    '.RRRRRRRRRRRRRR.',
    '.....wwwwwm.....',
    '.....wwwwwm.....',
    '.....wwwwwm.....',
    '....wwwwwwmm....',
    '.....mmmmmm.....',
    '................',
    '................',
  ),

  banana: ROWS(
    '................',
    '................',
    '............n...',
    '...........yy...',
    '...........yyY..',
    '..........yyyY..',
    '..........yyyY..',
    '.........yyyYY..',
    '........yyyyY...',
    '......yyyyyY....',
    '...yyyyyyyY.....',
    '.nyyyyyyYY......',
    '..YYYYYY........',
    '................',
    '................',
    '................',
  ),

  trap: ROWS(
    '................',
    '................',
    '................',
    '................',
    '................',
    '....mmmmmmmm....',
    '....m......m....',
    '....m..yy..m....',
    '.nnnnnnnnnnnnnn.',
    '.nnnnnnnnnnnnnn.',
    '.NNNNNNNNNNNNNN.',
    '................',
    '................',
    '................',
    '................',
    '................',
  ),

  clown: draw((g) => {
    disk(g, 2.5, 6, 2.2, 'o');
    disk(g, 13.5, 6, 2.2, 'o');
    disk(g, 8, 8.5, 6, 'w', 'm');
    eyes(g, 6);
    rect(g, 7, 8, 2, 2, 'r');
    put(g, 4, 11, 'r');
    hline(g, 5, 10, 12, 'r');
    put(g, 11, 11, 'r');
  }),

  detective: draw((g) => {
    disk(g, 8, 10, 4.8, 's', 'S');
    put(g, 6, 9, 'k');
    put(g, 10, 9, 'k');
    hline(g, 7, 9, 12, 'N');
    layer(g, (t) => {
      rect(t, 4, 1, 8, 4, 'n');
      hline(t, 4, 11, 4, 'N');
      hline(t, 1, 14, 5, 'n');
    });
  }),

  map: draw((g) => {
    for (let x = 1; x <= 14; x++) {
      const panel = Math.floor(((x - 1) / 14) * 3);
      const top = panel % 2 ? 3 : 2;
      for (let y = top; y < top + 11; y++) put(g, x, y, panel % 2 ? 'C' : 'c');
    }
    paste(g, 2, 4, [
      'gg........',
      'ggg...gg..',
      '.gg..gggg.',
      '.....ggg..',
      '..........',
      'gg.....ggg',
      'ggg....gg.',
    ]);
    for (const [x, y] of [
      [3, 11],
      [5, 10],
      [7, 9],
      [9, 8],
      [11, 6],
      [12, 5],
    ])
      put(g, x, y, 'r');
  }),

  cards: draw((g) => {
    rect(g, 6, 1, 8, 11, 'r');
    rect(g, 7, 2, 6, 9, 'R');
    layer(g, (t) => {
      rect(t, 2, 4, 8, 11, 'w');
      vline(t, 9, 4, 14, 'm');
      hline(t, 2, 9, 14, 'm');
      paste(t, 3, 7, ['..p..', '.ppp.', 'ppppp', '.ppp.', '..p..']);
    });
  }),

  tag: ROWS(
    '................',
    '................',
    '................',
    '.*..............',
    '..*..yyyyyyyyY..',
    '...*yyyyyyyyyY..',
    '...yyyyyyyyyyY..',
    '..yykkyyyyyyyY..',
    '..yykkyyyyyyyY..',
    '...yyyyyyyyyyY..',
    '....yyyyyyyyyY..',
    '.....YYYYYYYYY..',
    '................',
    '................',
    '................',
    '................',
  ),

  numbers: draw((g) => {
    rect(g, 1, 3, 14, 10, 'b');
    hline(g, 1, 14, 12, 'B');
    paste(g, 3, 5, ['.w.', 'ww.', '.w.', '.w.', 'www']);
    paste(g, 7, 5, ['ww.', '..w', '.w.', 'w..', 'www']);
    paste(g, 11, 5, ['ww.', '..w', '.w.', '..w', 'ww.']);
  }),

  chick: draw((g) => {
    disk(g, 8, 9, 5.5, 'y', 'Y');
    put(g, 8, 3, 'y');
    put(g, 7, 2, 'y');
    put(g, 6, 8, 'k');
    put(g, 10, 8, 'k');
    rect(g, 7, 10, 2, 1, 'o');
    put(g, 3, 10, 'Y');
    put(g, 12, 10, 'Y');
  }),
};
