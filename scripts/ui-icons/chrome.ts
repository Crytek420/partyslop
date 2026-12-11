// UI icons, part 1: the interface itself (buttons, headings, badges, toasts).
import {
  draw,
  paste,
  disk,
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

export const CHROME: Record<string, string[]> = {
  gear: ROWS(
    '................',
    '......mmmm......',
    '...mm.mmmm.mm...',
    '...mmmmmmmmmm...',
    '....mmmmmmmm....',
    '.mmmmmmMMmmmmmm.',
    '.mmmmmM..Mmmmmm.',
    '..mmmM....MmmM..',
    '..mmmM....MmmM..',
    '.mmmmmM..MmmmMM.',
    '.mmmmmmMMmmmmMM.',
    '....mmmmmmmM....',
    '...mmmmmmmMMM...',
    '...MM.MMMM.MM...',
    '......MMMM......',
    '................',
  ),

  tv: ROWS(
    '................',
    '....M.....M.....',
    '.....M...M......',
    '......M.M.......',
    '.dddddddddddddd.',
    '.dllcccccccccCd.',
    '.dlccccccccccCd.',
    '.dcccccccccccCd.',
    '.dcccccccccccCd.',
    '.dcccccccccccCd.',
    '.dccccccccccCCd.',
    '.dCCCCCCCCCCCCd.',
    '.dddddddddddddd.',
    '..DD........DD..',
    '................',
    '................',
  ),

  phone: ROWS(
    '................',
    '....dddddddd....',
    '....dddMMddd....',
    '....dllccccd....',
    '....dlcccccd....',
    '....dccccccd....',
    '....dccccccd....',
    '....dccccccd....',
    '....dccccccd....',
    '....dccccccd....',
    '....dcccccCd....',
    '....dCCCCCCd....',
    '....dddddddd....',
    '....dddmmddd....',
    '....dddddddd....',
    '................',
  ),

  'phone-off': draw((g) => {
    rect(g, 5, 2, 6, 12, 'd');
    rect(g, 6, 4, 4, 7, 'c');
    disk(g, 8, 8, 0.1, 'r');
    layer(g, (t) => {
      ring(t, 8, 8, 7, 1.6, 'r');
      seg(t, 3.5, 3.5, 12.5, 12.5, 1.8, 'r');
    });
  }),

  signal: draw((g) => {
    [3, 6, 9, 12].forEach((h, i) => {
      rect(g, 2 + i * 3, 14 - h, 2, h, 'c');
      rect(g, 3 + i * 3, 14 - h, 1, h, 'C');
    });
  }),

  warning: ROWS(
    '................',
    '.......yy.......',
    '......yyyy......',
    '......yyyy......',
    '.....yykkyy.....',
    '.....yykkyy.....',
    '....yyykkyyy....',
    '....yyykkyyy....',
    '...yyyykkyyyy...',
    '...yyyykkyyyy...',
    '..yyyyyyyyyyyy..',
    '..yyyyykkyyyyy..',
    '.yyyyyykkyyyyyy.',
    '.YYYYYYYYYYYYYY.',
    '................',
    '................',
  ),

  mic: ROWS(
    '................',
    '.........mmm....',
    '........mmmmm...',
    '.......mmwmmmM..',
    '.......mwmmmmM..',
    '.......mmmmmMM..',
    '........mmMMM...',
    '.......ddMMM....',
    '......ddd.......',
    '.....ddd........',
    '....ddd.........',
    '...ddd..........',
    '..ddd...........',
    '..dd............',
    '................',
    '................',
  ),

  'studio-mic': ROWS(
    '................',
    '......mmmm......',
    '.....mwmmmM.....',
    '.....wmmmmM.....',
    '.....mmmmmM.....',
    '.....MMMMMM.....',
    '.....mmmmmM.....',
    '.....mmmmmM.....',
    '..M..mmmmmM..M..',
    '..M...MMMM...M..',
    '...M........M...',
    '....MMMMMMMM....',
    '.......MM.......',
    '.......MM.......',
    '....MMMMMMMM....',
    '................',
  ),

  speaker: ROWS(
    '................',
    '................',
    '.......m........',
    '......mm....~...',
    '.....mmm..~..~..',
    '.mmmmmmm...~..~.',
    '.mmmmmmm...~..~.',
    '.mmmmmmM.~.~..~.',
    '.mmmmmmM.~.~..~.',
    '.MMMMMMM...~..~.',
    '.MMMMMMM...~..~.',
    '.....MMM..~..~..',
    '......MM....~...',
    '.......M........',
    '................',
    '................',
  ),

  mute: ROWS(
    '................',
    '................',
    '.......m........',
    '......mm........',
    '.....mmm........',
    '.mmmmmmm.rr..rr.',
    '.mmmmmmm..rrrr..',
    '.mmmmmmM...rr...',
    '.mmmmmmM...rr...',
    '.MMMMMMM..rrrr..',
    '.MMMMMMM.rr..rr.',
    '.....MMM........',
    '......MM........',
    '.......M........',
    '................',
    '................',
  ),

  note: ROWS(
    '................',
    '................',
    '.........c......',
    '.........cc.....',
    '.........ccc....',
    '.........c.cc...',
    '.........c..c...',
    '.........c..c...',
    '.........c......',
    '.........c......',
    '......cccc......',
    '.....ccccc......',
    '.....ccccC......',
    '......CCC.......',
    '................',
    '................',
  ),

  notes: ROWS(
    '................',
    '..........cccc..',
    '......cccccccc..',
    '......ccccc..c..',
    '......c......c..',
    '......c......c..',
    '......c......c..',
    '......c......c..',
    '......c...cccc..',
    '......c..ccccc..',
    '...cccc..ccccC..',
    '..ccccc...CCC...',
    '..ccccC.........',
    '...CCC..........',
    '................',
    '................',
  ),

  play: ROWS(
    '................',
    '................',
    '....w...........',
    '....www.........',
    '....wwwww.......',
    '....wwwwwww.....',
    '....wwwwwwwww...',
    '....wwwwwwwwww..',
    '....mmmmmmmmmm..',
    '....mmmmmmmmm...',
    '....mmmmmmm.....',
    '....mmmmm.......',
    '....mmm.........',
    '....m...........',
    '................',
    '................',
  ),

  pause: draw((g) => {
    rect(g, 3, 2, 4, 12, 'w');
    rect(g, 6, 2, 1, 12, 'm');
    rect(g, 9, 2, 4, 12, 'w');
    rect(g, 12, 2, 1, 12, 'm');
  }),

  skip: ROWS(
    '................',
    '................',
    '................',
    '.w....w.....ww..',
    '.ww...ww....ww..',
    '.www..www...ww..',
    '.wwww.wwww..ww..',
    '.wwwwwwwwww.ww..',
    '.mmmmmmmmmm.mm..',
    '.mmmm.mmmm..mm..',
    '.mmm..mmm...mm..',
    '.mm...mm....mm..',
    '.m....m.....mm..',
    '................',
    '................',
    '................',
  ),

  stopwatch: draw((g) => {
    rect(g, 6, 1, 4, 1, 'M');
    rect(g, 7, 2, 2, 1, 'M');
    put(g, 12, 3, 'M');
    disk(g, 8, 9, 6, 'M');
    disk(g, 8, 9, 4.8, 'w', 'm');
    vline(g, 8, 5, 9, 'k');
    hline(g, 8, 10, 9, 'k');
    put(g, 8, 4, 'r');
  }),

  repeat: ROWS(
    '................',
    '..........c.....',
    '..........cc....',
    '..ccccccccccc...',
    '.cccccccccccc...',
    '.cc.......cc....',
    '.cc.......c.....',
    '.cc.............',
    '.............CC.',
    '.....C.......CC.',
    '....CC.......CC.',
    '...CCCCCCCCCCCC.',
    '...CCCCCCCCCCC..',
    '....CC..........',
    '.....C..........',
    '................',
  ),

  shuffle: draw((g) => {
    seg(g, 2, 3, 12, 12, 1.6, 'C');
    hline(g, 9, 13, 13, 'C');
    vline(g, 13, 9, 13, 'C');
    layer(g, (t) => {
      seg(t, 2, 12, 12, 3, 1.6, 'c');
      hline(t, 9, 13, 2, 'c');
      vline(t, 13, 2, 6, 'c');
    });
  }),

  undo: ROWS(
    '................',
    '................',
    '.....w..........',
    '....ww..........',
    '...www..........',
    '..wwwwwwwwww....',
    '..wwwwwwwwwww...',
    '...www.....www..',
    '....ww......ww..',
    '.....w......ww..',
    '............mm..',
    '...........mmm..',
    '......mmmmmmm...',
    '......mmmmmm....',
    '................',
    '................',
  ),

  trash: ROWS(
    '................',
    '......mmmm......',
    '.mmmmmmmmmmmmmm.',
    '.MMMMMMMMMMMMMM.',
    '................',
    '..mmmmmmmmmmMM..',
    '..mmMmmMmmMmMM..',
    '..mmMmmMmmMmMM..',
    '..mmMmmMmmMmMM..',
    '..mmMmmMmmMmMM..',
    '..mmMmmMmmMmMM..',
    '..mmMmmMmmMmMM..',
    '..mmmmmmmmmmMM..',
    '...MMMMMMMMMM...',
    '................',
    '................',
  ),

  bucket: ROWS(
    '................',
    '.....dddddd.....',
    '....d......d....',
    '...d........d...',
    '.bbbbbbbbbbbbbb.',
    '.BBBBBBBBBBBBBB.',
    '..blbbbbbbbbBB..',
    '..blbbbbbbbbBB..',
    '...lbbbbbbbBB...',
    '...bbbbbbbbBB...',
    '...bbbbbbbbBB...',
    '....bbbbbbBB....',
    '....bbbbbbBB....',
    '....BBBBBBBB....',
    '................',
    '................',
  ),

  plus: draw((g) => {
    rect(g, 6, 2, 4, 12, 'g');
    rect(g, 2, 6, 12, 4, 'g');
    rect(g, 2, 9, 12, 1, 'G');
    rect(g, 9, 2, 1, 12, 'G');
    rect(g, 6, 13, 4, 1, 'G');
  }),

  new: draw((g) => {
    rect(g, 1, 3, 14, 9, 'b');
    rect(g, 1, 11, 14, 1, 'B');
    paste(g, 1, 5, [
      'w..w.www.w...w',
      'ww.w.w...w...w',
      'w.ww.ww..w.w.w',
      'w..w.w...w.w.w',
      'w..w.www..w.w.',
    ]);
  }),

  adult: draw((g) => {
    disk(g, 8, 8, 6.5, 'w', 'm');
    ring(g, 8, 8, 6.5, 1.7, 'r');
    paste(g, 4, 5, ['.k..kkk', 'kk..k.k', '.k..kkk', '.k..k.k', 'kkk.kkk']);
  }),

  teddy: draw((g) => {
    disk(g, 3.5, 4, 2.4, 'n');
    disk(g, 12.5, 4, 2.4, 'n');
    put(g, 3, 4, 'N');
    put(g, 12, 4, 'N');
    disk(g, 8, 9, 5.8, 'n', 'N');
    ellipse(g, 8, 11.5, 2.6, 2, 's');
    rect(g, 7, 10, 2, 1, 'k');
    put(g, 5, 7, 'k');
    put(g, 10, 7, 'k');
  }),

  clipboard: ROWS(
    '................',
    '......MMMM......',
    '...nnMmmmmMnn...',
    '..nnnMMMMMMnnn..',
    '..nwwwwwwwwwwn..',
    '..nwMMMMMMMwwn..',
    '..nwwwwwwwwwwn..',
    '..nwMMMMMwwwwn..',
    '..nwwwwwwwwwwn..',
    '..nwMMMMMMMwwn..',
    '..nwwwwwwwwwwn..',
    '..nwMMMMwwwwwn..',
    '..nwwwwwwwwwmn..',
    '..NNNNNNNNNNNN..',
    '................',
    '................',
  ),

  megaphone: ROWS(
    '................',
    '............w...',
    '..........rrw...',
    '........rrrrw...',
    '......rrrrrrw...',
    '.wwwrrrrrrrrw.^.',
    '.wwwrrrrrrrrw...',
    '.wwwRRRRRRRRw.^.',
    '.wwwRRRRRRRRw...',
    '..nn..RRRRRRw.^.',
    '..nn....RRRRw...',
    '..nn......RRw...',
    '............w...',
    '................',
    '................',
    '................',
  ),

  robot: ROWS(
    '................',
    '................',
    '.......rr.......',
    '.......MM.......',
    '..mmmmmmmmmmmm..',
    '..mmmmmmmmmmmM..',
    '.MmccmmmmmmccmM.',
    '.MmccmmmmmmccmM.',
    '..mmmmmmmmmmmM..',
    '..mmmkkkkkkmmM..',
    '..mmmkMkMkkmmM..',
    '..mmmmmmmmmmmM..',
    '..MMMMMMMMMMMM..',
    '................',
    '................',
    '................',
  ),

  /** A foot mid-kick: the leg swings forward past speed lines, the toes about to hit a ball. */
  kick: draw((g) => {
    for (const [x, y] of [
      [0, 6],
      [1, 6],
      [0, 9],
      [1, 9],
      [2, 9],
      [1, 12],
      [2, 12],
    ])
      put(g, x, y, '*');
    seg(g, 3, 3, 6, 9, 2.6, (x, y) => (2 * x - y > 3 ? 'S' : 's'));
    rect(g, 5, 9, 4, 1, 's');
    rect(g, 4, 10, 7, 2, 's');
    hline(g, 5, 10, 12, 'S');
    put(g, 4, 12, 'S');
    put(g, 11, 11, 's');
    layer(g, (t) => {
      disk(t, 13, 9.5, 2.6, 'w', 'm');
      put(t, 13, 9, 'k');
      put(t, 12, 9, 'k');
      put(t, 14, 7, 'M');
      put(t, 11, 11, 'M');
      put(t, 14, 11, 'M');
    });
  }),

  globe: draw((g) => {
    disk(g, 8, 8, 6.5, 'b', 'B');
    const land = [
      '....ggg.....',
      '..ggggg..gg.',
      '.gggggg.ggg.',
      '..gggg..gggg',
      '...gg....gg.',
      '.....gg.....',
      '....gggg....',
      '....ggggg...',
      '.....gggg...',
      '.....ggg....',
      '......gg....',
    ];
    land.forEach((r, j) =>
      [...r].forEach((ch, i) => {
        const x = 2 + i,
          y = 2 + j,
          under = at(g, x, y);
        if (ch === 'g' && (under === 'b' || under === 'B')) put(g, x, y, under === 'b' ? 'g' : 'G');
      }),
    );
  }),

  party: draw((g) => {
    // cone from the bottom left, opening to the upper right
    const inCone = (x: number, y: number) => {
      const px = x + 0.5,
        py = y + 0.5;
      const ax = 2,
        ay = 14,
        bx = 5,
        by = 5,
        cx = 11,
        cy = 11;
      const s = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
      const t = (cx - bx) * (py - by) - (cy - by) * (px - bx);
      const u = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
      return (s >= 0 && t >= 0 && u >= 0) || (s <= 0 && t <= 0 && u <= 0);
    };
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) if (inCone(x, y)) put(g, x, y, (x - y + 30) % 4 < 2 ? 'y' : 'p');
    for (const [x, y, ch] of [
      [9, 2, '^'],
      [12, 1, '~'],
      [13, 5, '*'],
      [11, 4, '~'],
      [14, 8, '^'],
      [7, 1, '*'],
      [10, 7, '^'],
      [13, 11, '~'],
      [5, 2, '^'],
    ] as const)
      put(g, x, y, ch);
  }),

  coffee: ROWS(
    '................',
    '.....*...*......',
    '....*...*.......',
    '.....*...*......',
    '................',
    '..wwwwwwwwwww...',
    '..wnnnnnnnnnw...',
    '..wwwwwwwwwwwmm.',
    '..wwwwwwwwwww.m.',
    '..wwwwwwwwwww.m.',
    '..wwwwwwwwwwwm..',
    '...mwwwwwwwmm...',
    '....mmmmmmmm....',
    '.MMMMMMMMMMMMMM.',
    '................',
    '................',
  ),

  sleep: draw((g) => {
    paste(g, 1, 7, ['ccccccc', 'CCCCCCC', '....cc.', '...cc..', '..cc...', 'ccccccc', 'CCCCCCC']);
    paste(g, 9, 1, ['ccccc', '...cc', '..cc.', '.cc..', 'ccccc']);
  }),

  popcorn: ROWS(
    '................',
    '......w..w......',
    '....wwwwwwww....',
    '...wwywwwwywm...',
    '..wwwwwwwwwwwm..',
    '..rrwwrrwwrrww..',
    '..rrwwrrwwrrww..',
    '...rwwrrwwrrw...',
    '...rwwrrwwrrw...',
    '...rwwrrwwrrw...',
    '...rwwrrwwrrw...',
    '....wwrrwwrr....',
    '....wwrrwwrr....',
    '....RRRRRRRR....',
    '................',
    '................',
  ),

  eyes: ROWS(
    '................',
    '................',
    '................',
    '..wwww....wwww..',
    '.wwwwww..wwwwww.',
    '.wwwwww..wwwwww.',
    '.wkkwww..wkkwww.',
    '.wkkwww..wkkwww.',
    '.wkkwww..wkkwww.',
    '.wwwwww..wwwwww.',
    '.mwwwwm..mwwwwm.',
    '..mmmm....mmmm..',
    '................',
    '................',
    '................',
    '................',
  ),

  user: ROWS(
    '................',
    '......mmmm......',
    '.....mmmmmm.....',
    '.....mmmmmM.....',
    '.....mmmmmM.....',
    '.....mmmmMM.....',
    '......mMMM......',
    '................',
    '....mmmmmmmm....',
    '...mmmmmmmmmM...',
    '..mmmmmmmmmmMM..',
    '..mmmmmmmmmmMM..',
    '..mmmmmmmmmmMM..',
    '..MMMMMMMMMMMM..',
    '................',
    '................',
  ),

  users: draw((g) => {
    disk(g, 11, 4, 2.6, 'M', 'd');
    ellipse(g, 11, 12, 4.2, 4, 'M');
    layer(g, (t) => {
      disk(t, 6, 6.5, 2.8, 'm', 'M');
      ellipse(t, 6, 14.5, 5, 4.5, 'm');
    });
    rect(g, 0, 14, 16, 2, '.');
  }),

  star: ROWS(
    '................',
    '.......yy.......',
    '.......yy.......',
    '......yyyy......',
    '......yyyy......',
    '.yyyyyyyyyyyyyy.',
    '..yyyyyyyyyyyy..',
    '...yyyyyyyyyy...',
    '....yyyyyyyy....',
    '....yyyyyyyY....',
    '...yyyyyyyyYY...',
    '...yyyy..yyYY...',
    '..yyyY....yYYY..',
    '..yY........YY..',
    '................',
    '................',
  ),

  'star-glow': ROWS(
    '..*.............',
    '.......yy.....*.',
    '.......yy.......',
    '......ywyy......',
    '......ywyy......',
    '.yyyyyyyyyyyyyy.',
    '..yyyyyyyyyyyy..',
    '...yyyyyyyyyy...',
    '....yyyyyyyy....',
    '....yyyyyyyY....',
    '...yyyyyyyyYY...',
    '...yyyy..yyYY...',
    '..yyyY....yYYY..',
    '..yY........YY..',
    '^.............^.',
    '................',
  ),

  gamepad: ROWS(
    '................',
    '................',
    '................',
    '................',
    '...mmmmmmmmmm...',
    '..mmmmmmmmmmmm..',
    '.mmdmmmmmmmrmmm.',
    '.mdddmmmmmgmbmm.',
    '.mmdmmmmmmmymmm.',
    '.mmmmmmmmmmmmmm.',
    '.MmmmmmMMmmmmmM.',
    '.MMMM......MMMM.',
    '..MM........MM..',
    '................',
    '................',
    '................',
  ),

  remote: ROWS(
    '................',
    '.......MM.......',
    '.....dddddd.....',
    '....dddrrddD....',
    '....ddrprrdD....',
    '....ddrrrRdD....',
    '....dddRRddD....',
    '....dddddddD....',
    '....dmmddmmD....',
    '....dddddddD....',
    '....dmmddmmD....',
    '....dddddddD....',
    '....dmmddmmD....',
    '....dddddddD....',
    '.....DDDDDD.....',
    '................',
  ),

  joystick: ROWS(
    '................',
    '......rrrr......',
    '.....rwrrrR.....',
    '.....rrrrRR.....',
    '......RRRR......',
    '.......dd.......',
    '.......dd.......',
    '.......dd.......',
    '..mmmmmmmmmmmm..',
    '.mmrmmmmmmmmmmm.',
    '.MMMMMMMMMMMMMM.',
    '.dddddddddddddd.',
    '.DDDDDDDDDDDDDD.',
    '................',
    '................',
    '................',
  ),

  clapper: ROWS(
    '................',
    '................',
    '.wwkkwwkkwwkkww.',
    '.wwkkwwkkwwkkww.',
    '................',
    '.kkwwkkwwkkwwkk.',
    '.dddddddddddddd.',
    '.dddddddddddddd.',
    '.ddmmmmmmmmmmdd.',
    '.dddddddddddddd.',
    '.ddmmmmmmmddddd.',
    '.dddddddddddddd.',
    '.DDDDDDDDDDDDDD.',
    '................',
    '................',
    '................',
  ),

  camera: draw((g) => {
    rect(g, 3, 3, 3, 2, 'M');
    rect(g, 1, 4, 14, 9, 'm');
    rect(g, 1, 12, 14, 1, 'M');
    disk(g, 8, 8.5, 3.8, 'd');
    disk(g, 8, 8.5, 2.4, 'b', 'B');
    put(g, 7, 7, 'w');
    rect(g, 11, 5, 2, 1, 'c');
  }),

  'camera-flash': draw((g) => {
    rect(g, 3, 4, 3, 2, 'M');
    rect(g, 1, 5, 14, 9, 'm');
    rect(g, 1, 13, 14, 1, 'M');
    disk(g, 8, 9.5, 3.8, 'd');
    disk(g, 8, 9.5, 2.4, 'b', 'B');
    put(g, 7, 8, 'w');
    for (const [x, y] of [
      [12, 0],
      [11, 1],
      [12, 1],
      [13, 1],
      [12, 2],
      [14, 3],
      [10, 3],
    ])
      put(g, x, y, '^');
  }),

  folder: ROWS(
    '................',
    '................',
    '.YYYYY..........',
    '.YYYYYY.........',
    '.YYYYYYYYYYYYYY.',
    '.YYYYYYYYYYYYYY.',
    '.kkkkkkkkkkkkkk.',
    '.yyyyyyyyyyyyyy.',
    '.yyyyyyyyyyyyyy.',
    '.yyyyyyyyyyyyyy.',
    '.yyyyyyyyyyyyyy.',
    '.yyyyyyyyyyyyyy.',
    '.YYYYYYYYYYYYYY.',
    '................',
    '................',
    '................',
  ),

  floppy: ROWS(
    '................',
    '.bbbmmmmmmmbbb..',
    '.bbbmmmmkkmbbbb.',
    '.bbbmmmmkkmbbbb.',
    '.bbbmmmmmmmbbbb.',
    '.bbbbbbbbbbbbbb.',
    '.bbwwwwwwwwwwbb.',
    '.bbwMMMMMMMMwbb.',
    '.bbwwwwwwwwwwbb.',
    '.bbwMMMMMMwwwbb.',
    '.bbwwwwwwwwwwbb.',
    '.bbwwwwwwwwwwbb.',
    '.BBBBBBBBBBBBBB.',
    '................',
    '................',
    '................',
  ),

  books: ROWS(
    '................',
    '................',
    '...rrrrrrrrrrw..',
    '...ryyrrrrrrrw..',
    '...RRRRRRRRRRw..',
    '................',
    '.bbbbbbbbbbbw...',
    '.byybbbbbbbbw...',
    '.BBBBBBBBBBBw...',
    '................',
    '..gggggggggggw..',
    '..gyyggggggggw..',
    '..GGGGGGGGGGGw..',
    '................',
    '................',
    '................',
  ),

  plug: ROWS(
    '................',
    '.....y....y.....',
    '.....y....y.....',
    '.....y....y.....',
    '...mmmmmmmmmm...',
    '...mmmmmmmmmM...',
    '....mmmmmmmM....',
    '....mmmmmmMM....',
    '.....MMMMMM.....',
    '......MMMM......',
    '.......dd.......',
    '.......dd.......',
    '........dd......',
    '.........ddd....',
    '................',
    '................',
  ),
};
