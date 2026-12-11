/** Wimmelbild maps with buildings: castle, village, city street, shopping mall. */
import { hashSeed, tint, type Color } from '../raster.ts';
import { C, MapBuilder, SCENE_W as W, SCENE_H as H } from '../kit.ts';

const GRASS = [0x4c9a3c, 0x67b552, 0x52a040];

/** Stone blocks on a wall. */
function bricks(b: MapBuilder, x: number, y: number, w: number, h: number, c: Color) {
  b.r.rect(x, y, w, h, c);
  for (let yy = y + 4; yy < y + h; yy += 5) {
    b.r.rect(x, yy, w, 1, tint(c, -0.14));
    const off = ((yy - y) / 5) % 2 ? 0 : 5;
    for (let xx = x + off; xx < x + w; xx += 10) b.r.rect(xx, yy - 4, 1, 4, tint(c, -0.14));
  }
  for (let i = 0; i < (w * h) / 40; i++)
    b.r.px(x + b.rnd() * w, y + b.rnd() * h, tint(c, b.rnd.pick([-0.1, 0.1])));
}

function battlements(b: MapBuilder, x: number, y: number, w: number, c: Color) {
  for (let xx = x; xx < x + w - 3; xx += 8) b.r.rect(xx, y - 5, 5, 5, c);
}

function flag(b: MapBuilder, x: number, y: number, c: Color) {
  b.r.rect(x, y - 14, 1, 14, 0x3b2a20);
  b.r.tri(x + 1, y - 14, x + 1, y - 8, x + 10, y - 11, c);
}

function well(b: MapBuilder, x: number, base: number) {
  b.prop(
    { x: x - 10, y: base - 26, w: 21, h: 26 },
    base,
    (r) => {
      r.ellipse(x, base - 4, 9, 4, 0x8a8a96);
      r.rect(x - 9, base - 8, 19, 5, 0x9a9aa8);
      r.ellipse(x, base - 8, 8, 2, 0x2a3a5a);
      r.rect(x - 8, base - 22, 1, 14, C.darkWood);
      r.rect(x + 8, base - 22, 1, 14, C.darkWood);
      r.tri(x - 11, base - 21, x + 12, base - 21, x, base - 28, C.roofRed);
      r.rect(x - 1, base - 18, 3, 6, 0x6b3e1f);
    },
    { x: x - 9, y: base - 6, w: 19, h: 7 },
  );
}

// ------------------------------------------------------------------ castle

export function castle(): MapBuilder {
  const b = new MapBuilder(hashSeed('wimmel:castle'), 'mild');
  const { r } = b;
  r.rect(0, 0, W, 130, 0x8fd3ff);
  r.rect(0, 70, W, 60, 0xa8defa);
  b.clouds(8, 60, 7);
  b.hills(100, 16, 0x6fae5a, 90);
  b.ground(0, 112, W, H - 112, C.grass, GRASS, 0.07);
  b.walk(0, 118, W, H - 118);
  // the castle: keep, walls, towers, moat with drawbridge
  const stone = 0xa4a2b0;
  bricks(b, 300, 92, 360, 113, tint(stone, -0.06));
  battlements(b, 300, 92, 360, tint(stone, -0.06));
  bricks(b, 420, 34, 120, 171, stone);
  battlements(b, 420, 34, 120, stone);
  for (const [tx, roof] of [
    [278, C.roofRed],
    [638, 0x3346a8],
  ] as const) {
    bricks(b, tx, 56, 44, 154, tint(stone, 0.06));
    r.rect(tx, 56, 3, 154, tint(stone, -0.15));
    r.tri(tx - 5, 57, tx + 49, 57, tx + 22, 8, roof);
    for (let yy = 20; yy < 56; yy += 4)
      for (let xx = tx - 5; xx < tx + 49; xx++)
        if (r.get(xx, yy) === roof) r.px(xx, yy, tint(roof, -0.18));
    flag(b, tx + 22, 10, roof === C.roofRed ? 0xffd23f : C.white);
    for (const wy of [90, 140]) r.rect(tx + 20, wy, 3, 9, 0x2a2030);
  }
  for (const [x, y] of [
    [440, 64],
    [511, 64],
    [440, 106],
    [511, 106],
  ])
    b.window(x, y, { frame: 0xc8c6d4 });
  r.rect(457, 44, 9, 22, 0xb5222b);
  r.rect(460, 50, 3, 6, 0xffd23f);
  r.rect(495, 44, 9, 22, 0x3346a8);
  r.rect(498, 50, 3, 6, C.white);
  for (const x of [330, 360, 390, 570, 600, 630]) r.rect(x, 130, 2, 9, 0x2a2030);
  r.rect(464, 160, 32, 45, 0x2a2030);
  r.disk(480, 162, 16, 0x2a2030);
  for (let x = 467; x < 494; x += 4) r.rect(x, 150, 1, 50, 0x5a5a66);
  for (let y = 158; y < 200; y += 5) r.rect(464, y, 32, 1, 0x5a5a66);
  b.block(270, 0, 420, 226);
  r.rect(266, 205, 428, 20, C.water);
  for (let i = 0; i < 40; i++) r.rect(270 + b.rnd() * 420, 207 + b.rnd() * 15, 4, 1, 0x5fa8ff);
  r.rect(266, 203, 428, 2, 0x7a6a4a);
  for (let x = 462; x < 498; x += 4) r.rect(x, 203, 3, 23, x % 8 ? C.wood : tint(C.wood, -0.15));
  b.walk(462, 204, 36, 24);
  // the path down to the village
  b.path(
    [
      [480, 228],
      [470, 300],
      [500, 380],
      [470, 460],
      [490, 545],
    ],
    22,
    0xc9a66b,
    [0xb8955a, 0xd8b67b],
  );
  // tournament: stands, fenced field with the tilt barrier
  for (let t = 0; t < 3; t++) {
    r.rect(40, 296 + t * 10, 290, 10, tint(C.wood, -0.05 * t));
    r.rect(40, 296 + t * 10, 290, 1, tint(C.wood, 0.25));
  }
  for (const x of [40, 180, 328]) r.rect(x, 280, 2, 16, C.darkWood);
  for (let x = 40; x < 330; x += 4)
    r.rect(x, 276, 4, 5, Math.floor(x / 8) % 2 ? 0xb5222b : 0xffd23f);
  b.block(38, 276, 294, 60);
  for (const ty of [306, 316, 326]) for (let x = 50; x < 324; x += 11) b.seats.push({ x, y: ty });
  b.ground(42, 342, 287, 137, 0xd8c08a, [0xc8b07a, 0xe0cc98], 0.06);
  b.fence(40, 330, 342, 0xc8a06a, false);
  b.fence(40, 330, 482);
  b.fenceV(40, 342, 482);
  b.fenceV(330, 342, 482);
  for (let x = 70; x < 300; x += 6)
    r.rect(x, 408, 6, 3, Math.floor(x / 6) % 2 ? 0xb5222b : C.white);
  b.block(68, 406, 234, 6);
  b.animal('horse', 3, { x: 60, y: 360, w: 250, h: 110 });
  // knights' tents, market, well
  b.tent(700, 300, 40, 0xb5222b);
  b.tent(760, 312, 44, 0x3346a8);
  b.tent(832, 298, 40, 0x2e8b3a);
  b.tent(892, 314, 38, 0xa259ff);
  b.stall(370, 292, 40, 0x3346a8);
  b.stall(540, 318, 40, 0xb5222b);
  b.stall(594, 336, 40, 0xffd23f);
  well(b, 640, 430);
  for (const [x, y, s] of [
    [18, 160, 1.1],
    [70, 196, 0.9],
    [210, 170, 1],
    [250, 230, 0.8],
    [740, 190, 1],
    [800, 200, 1.2],
    [900, 170, 1],
    [942, 230, 0.9],
    [610, 520, 1.1],
    [900, 470, 1.2],
    [370, 535, 1],
    [20, 530, 1.1],
    [690, 245, 0.8],
  ] as const)
    b.tree(x, y, 'round', s);
  b.hay(360, 486);
  b.hay(376, 494);
  b.hay(820, 400);
  b.seats.push({ x: 367, y: 487 }, { x: 827, y: 401 });
  b.bench(560, 470);
  b.bench(700, 450);
  b.bench(390, 525);
  b.flowers(560, 230, 80, 30, 30);
  b.animal('chicken', 8, { x: 350, y: 250, w: 320, h: 160 });
  b.animal('dog', 4, { x: 0, y: 240, w: W, h: 300 });
  b.animal('pigeon', 6, { x: 380, y: 230, w: 200, h: 120 });
  b.crowd = 0.9;
  return b;
}

// ------------------------------------------------------------------ village

const WALLS: Color[] = [0xf4ead2, 0xf2d0a0, 0xe8e0d0, 0xd8e8f0, 0xf0c8c8, 0xe0f0d0];
const ROOFS: Color[] = [C.roofRed, 0x8a4a3a, 0x5a5a6a, 0xa0522d];
const SHUTTERS: (Color | undefined)[] = [0x2e7d32, 0x3346a8, 0xb5222b, undefined, undefined];

export function village(): MapBuilder {
  const b = new MapBuilder(hashSeed('wimmel:village'), 'mild');
  const { r, rnd } = b;
  r.rect(0, 0, W, 80, 0x9ad8ff);
  b.clouds(6, 40, 5);
  b.hills(66, 12, 0x6fae5a, 80);
  b.ground(0, 64, W, H - 64, C.grass, GRASS, 0.07);
  b.walk(0, 164, W, H - 164);
  // the street in front of the houses, the square, the way down
  b.cobbles(0, 160, W, 30);
  b.cobbles(250, 190, 460, 230);
  b.cobbles(430, 420, 100, 120);
  r.rect(250, 419, 180, 1, tint(C.cobble, -0.3));
  r.rect(530, 419, 180, 1, tint(C.cobble, -0.3));
  // the back row of houses with the church
  const row = (from: number, to: number) => {
    for (let x = from; to - x >= 60; ) {
      const w = to - x < 66 + 60 ? to - x : rnd.int(66, 96);
      b.house({
        x,
        base: 160,
        w,
        h: rnd.int(52, 74),
        wall: rnd.pick(WALLS),
        roofC: rnd.pick(ROOFS),
        timber: rnd.chance(0.6),
        shutters: rnd.pick(SHUTTERS),
        chimney: rnd.chance(0.5),
        roof: w < 72 ? 'gable' : 'saddle',
        door: x + rnd.int(8, w - 20),
      });
      x += w + rnd.int(8, 14);
    }
  };
  row(6, 736);
  b.house({
    x: 750,
    base: 160,
    w: 70,
    h: 62,
    wall: 0xe8e0d0,
    roofC: 0x5a5a6a,
    door: 780,
    winGap: 20,
  });
  r.rect(826, 20, 34, 140, 0xe8e0d0);
  r.rect(826, 20, 2, 140, tint(0xe8e0d0, -0.12));
  r.tri(822, 22, 864, 22, 843, -14, 0x5a5a6a);
  r.disk(843, 48, 7, C.white);
  r.disk(843, 48, 6, 0xf4f0ff);
  r.rect(843, 43, 1, 6, 0x2b2b38);
  r.rect(843, 48, 4, 1, 0x2b2b38);
  r.rect(838, 70, 10, 14, 0x3a3048);
  r.disk(843, 70, 5, 0x3a3048);
  r.rect(837, 132, 12, 28, C.darkWood);
  r.disk(843, 132, 6, C.darkWood);
  b.block(820, 0, 46, 162);
  row(874, W - 4);
  // side houses: bakery and inn, two at the bottom
  b.house({
    x: 20,
    base: 330,
    w: 96,
    h: 60,
    wall: 0xf2d0a0,
    roofC: C.roofRed,
    awning: [0xb5222b, C.white],
    door: 90,
    chimney: true,
  });
  b.house({
    x: 846,
    base: 340,
    w: 100,
    h: 64,
    wall: 0xf4ead2,
    roofC: 0x8a4a3a,
    timber: true,
    door: 880,
    shutters: 0x2e7d32,
  });
  r.rect(828, 290, 16, 12, 0x5a3a22);
  r.rect(830, 292, 12, 8, 0xffd23f);
  r.rect(843, 286, 6, 1, 0x2b2b38);
  b.house({
    x: 40,
    base: 540,
    w: 104,
    h: 66,
    wall: 0xe8e0d0,
    roofC: 0x5a5a6a,
    timber: true,
    door: 70,
  });
  b.house({
    x: 800,
    base: 545,
    w: 120,
    h: 70,
    wall: 0xf0c8c8,
    roofC: C.roofRed,
    shutters: 0x3346a8,
    door: 900,
    chimney: true,
  });
  // fountain in the middle of the square
  const fx = 480;
  const fy = 305;
  r.ellipse(fx, fy, 36, 15, 0x8a8a96);
  r.ellipse(fx, fy - 2, 33, 12, 0x9a9aa8);
  r.ellipse(fx, fy - 2, 30, 10, C.water);
  for (let i = 0; i < 18; i++)
    r.rect(fx - 24 + b.rnd() * 48, fy - 8 + b.rnd() * 12, 3, 1, 0x7cc4ff);
  r.rect(fx - 3, fy - 30, 6, 28, 0x9a9aa8);
  r.ellipse(fx, fy - 30, 10, 3, 0x8a8a96);
  for (const dx of [-8, -4, 4, 8]) r.line(fx, fy - 34, fx + dx, fy - 26 + Math.abs(dx), 0xbfe8ff);
  r.rect(fx - 1, fy - 40, 2, 7, 0xbfe8ff);
  b.maskEllipse(fx, fy, 38, 17, 0);
  b.block(fx - 6, fy - 42, 12, 42);
  for (let sx = fx - 26; sx <= fx + 26; sx += 9) b.seats.push({ x: sx, y: fy + 14 });
  // maypole
  b.prop(
    { x: 340, y: 186, w: 40, h: 76 },
    262,
    (rr) => {
      for (let y = 192; y < 262; y++)
        rr.rect(359, y, 3, 1, Math.floor(y / 3) % 2 ? 0x3346a8 : C.white);
      rr.ellipse(360, 196, 9, 4, C.leaf);
      for (const [dx, c] of [
        [-18, 0xe8323c],
        [-10, 0xffd23f],
        [10, 0x3ddc84],
        [18, 0x29adff],
      ] as const)
        rr.line(360, 198, 360 + dx, 236, c);
      rr.rect(355, 186, 10, 3, 0xffd23f);
    },
    { x: 356, y: 258, w: 9, h: 5 },
  );
  b.stall(270, 262, 42, 0xb5222b);
  b.stall(640, 252, 42, 0x2e8b3a);
  b.stall(640, 400, 42, 0x29adff);
  b.stall(280, 400, 42, 0xff8a1a);
  for (const lx of [262, 700, 440, 520]) b.lamp(lx, lx < 300 || lx > 600 ? 200 : 424);
  for (const [bx, by] of [
    [560, 404],
    [380, 410],
    [200, 320],
    [700, 340],
  ] as const)
    b.bench(bx, by);
  // cart with hay
  b.prop(
    { x: 120, y: 278, w: 40, h: 24 },
    300,
    (rr) => {
      rr.rect(124, 284, 30, 10, C.wood);
      rr.rect(124, 280, 30, 5, 0xe0c050);
      rr.disk(130, 296, 4, C.darkWood);
      rr.disk(148, 296, 4, C.darkWood);
      rr.disk(130, 296, 1, 0x9a9aa8);
      rr.disk(148, 296, 1, 0x9a9aa8);
      rr.line(154, 290, 166, 298, C.darkWood);
    },
    { x: 122, y: 292, w: 36, h: 8 },
  );
  // gardens
  b.ground(180, 446, 200, 76, 0x7a5a3a, [0x6a4a2a], 0.05);
  for (let y = 452; y < 518; y += 7)
    b.flowers(186, y, 186, 2, 22, y % 2 ? [0x3ddc84, 0x2e7d32] : [0xe8323c, 0xffd23f, 0xff8a1a]);
  b.fence(180, 380, 446);
  b.fence(180, 380, 524);
  b.fenceV(180, 446, 524);
  b.fenceV(380, 446, 516);
  b.flowers(600, 450, 160, 70, 50);
  for (const [tx, ty, k] of [
    [226, 244, 'round'],
    [740, 240, 'round'],
    [150, 390, 'apple'],
    [770, 440, 'round'],
    [930, 440, 'birch'],
    [200, 536, 'apple'],
    [590, 536, 'round'],
    [700, 520, 'apple'],
    [26, 410, 'round'],
  ] as const)
    b.tree(tx, ty, k);
  b.animal('chicken', 6, { x: 186, y: 452, w: 190, h: 70 });
  b.animal('cat', 4, { x: 0, y: 170, w: W, h: 360 });
  b.animal('dog', 4, { x: 0, y: 170, w: W, h: 360 });
  b.animal('pigeon', 12, { x: 250, y: 190, w: 460, h: 230 });
  return b;
}

// ------------------------------------------------------------------ city street with park

export function city(): MapBuilder {
  const b = new MapBuilder(hashSeed('wimmel:city'), 'mild');
  const { r, rnd } = b;
  r.rect(0, 0, W, 40, 0xa8defa);
  b.ground(0, 200, W, 28, 0xbcb8c4, [0xa8a4b0], 0.05);
  b.walk(0, 202, W, 26);
  let x = 0;
  while (x < W) {
    const w = W - x < 84 + 84 ? W - x : rnd.int(84, 130);
    const wall = rnd.pick([0xd8c8b8, 0xc8d0d8, 0xe8d8c0, 0xb8a8a0, 0xd0b0a0, 0xa8b8c8, 0xe0c8d8]);
    b.house({
      x,
      base: 202,
      w,
      h: rnd.int(150, 186),
      wall,
      roof: 'flat',
      floorH: 28,
      winGap: 17,
      awning: rnd.chance(0.75)
        ? [rnd.pick([0xb5222b, 0x2e7d32, 0x3346a8, 0xff8a1a, 0xa259ff]), C.white]
        : undefined,
      door: x + rnd.int(6, w - 18),
    });
    x += w;
  }
  b.block(0, 0, W, 200);
  // the road with a zebra crossing
  r.rect(0, 226, W, 2, 0x8a8696);
  r.rect(0, 228, W, 64, 0x4a4a56);
  for (let i = 0; i < 300; i++) r.px(b.rnd() * W, 228 + b.rnd() * 64, 0x55555f);
  for (let xx = 0; xx < W; xx += 22) r.rect(xx, 259, 12, 2, C.white);
  b.block(0, 226, W, 68);
  for (let y = 231; y < 290; y += 6) r.rect(430, y, 60, 3, C.white);
  b.walk(430, 226, 60, 68);
  const cars: [number, number, Color, boolean][] = [
    [40, 254, 0xe8323c, false],
    [180, 290, 0x29adff, true],
    [300, 254, 0xffd23f, false],
    [560, 290, 0x3ddc84, true],
    [700, 254, C.white, false],
    [860, 290, 0x2b2b38, true],
    [820, 254, 0xff8a1a, false],
  ];
  for (const [cx, cy, c, f] of cars) b.car(cx, cy, c, f);
  for (const [lx, ly] of [
    [424, 226],
    [496, 226],
    [424, 300],
    [496, 300],
  ] as const) {
    b.prop({ x: lx - 3, y: ly - 26, w: 7, h: 26 }, ly, (rr) => {
      rr.rect(lx, ly - 22, 1, 22, 0x2b2b38);
      rr.rect(lx - 2, ly - 26, 5, 8, 0x2b2b38);
      rr.px(lx, ly - 24, 0xe8323c);
      rr.px(lx, ly - 20, 0x3ddc84);
    });
  }
  // the other pavement and the park
  r.rect(0, 292, W, 2, 0x8a8696);
  b.ground(0, 294, W, 22, 0xbcb8c4, [0xa8a4b0], 0.05);
  b.ground(0, 316, W, H - 316, C.grass, GRASS, 0.07);
  b.walk(0, 296, W, H - 296);
  b.path(
    [
      [460, 316],
      [460, 380],
      [300, 450],
      [200, 545],
    ],
    16,
    0xd8b46a,
    [0xc9a35a],
  );
  b.path(
    [
      [460, 380],
      [640, 440],
      [800, 545],
    ],
    16,
    0xd8b46a,
    [0xc9a35a],
  );
  for (const lx of [60, 220, 380, 560, 720, 880]) {
    b.lamp(lx, 220);
    b.lamp(lx + 40, 312);
  }
  // café terrace
  b.cobbles(16, 322, 210, 96, 0xc8b8a8);
  for (const [tx, ty] of [
    [46, 350],
    [106, 352],
    [166, 350],
    [56, 398],
    [118, 400],
    [180, 396],
  ] as const)
    b.table(tx, ty, rnd.pick([C.white, 0xffd23f, 0xff6fb0]));
  b.umbrella(76, 344, 0xb5222b);
  b.umbrella(150, 390, 0x2e7d32);
  // bus stop
  b.prop(
    { x: 590, y: 286, w: 44, h: 28 },
    314,
    (rr) => {
      rr.rect(590, 286, 44, 3, 0x2b2b38);
      rr.shade(592, 289, 40, 22, 0xbfe8ff, 0.45);
      rr.rect(591, 289, 1, 25, 0x2b2b38);
      rr.rect(632, 289, 1, 25, 0x2b2b38);
      rr.rect(596, 290, 10, 6, 0xffd23f);
    },
    { x: 590, y: 309, w: 44, h: 4 },
  );
  // food truck: the cook looks out of the hatch
  r.rect(300, 330, 52, 24, 0xff6fb0);
  r.rect(300, 330, 52, 3, tint(0xff6fb0, -0.25));
  r.rect(312, 334, 26, 13, 0x3a3048);
  r.rect(310, 346, 30, 2, C.white);
  r.rect(352, 338, 12, 16, 0xff6fb0);
  r.rect(354, 340, 8, 6, C.glass);
  for (const wx of [310, 345]) r.disk(wx, 355, 4, 0x1a1a22);
  b.windows.push({ x: 325, y: 351, clip: { x: 312, y: 334, w: 26, h: 12 } });
  b.block(298, 326, 68, 32);
  // playground
  b.ground(720, 330, 210, 110, C.sand, [0xd9b45f], 0.05);
  b.prop(
    { x: 744, y: 352, w: 40, h: 36 },
    388,
    (rr) => {
      rr.rect(746, 356, 2, 32, 0xe8323c);
      rr.rect(756, 356, 2, 32, 0xe8323c);
      for (let y = 360; y < 388; y += 5) rr.rect(746, y, 12, 1, 0xe8323c);
      rr.rect(746, 354, 12, 3, 0x3346a8);
      rr.line(758, 356, 782, 386, 0xffd23f, 3);
    },
    { x: 744, y: 384, w: 40, h: 5 },
  );
  b.prop(
    { x: 830, y: 350, w: 60, h: 36 },
    386,
    (rr) => {
      rr.line(834, 386, 842, 352, 0x3346a8, 2);
      rr.line(850, 386, 842, 352, 0x3346a8, 2);
      rr.line(870, 386, 878, 352, 0x3346a8, 2);
      rr.line(886, 386, 878, 352, 0x3346a8, 2);
      rr.rect(842, 352, 37, 2, 0x3346a8);
      for (const sx of [852, 866]) {
        rr.rect(sx, 354, 1, 22, 0x9a9aa8);
        rr.rect(sx + 5, 354, 1, 22, 0x9a9aa8);
        rr.rect(sx, 376, 6, 2, 0xe8323c);
      }
    },
    { x: 832, y: 382, w: 58, h: 5 },
  );
  // statue
  b.prop(
    { x: 466, y: 452, w: 28, h: 50 },
    500,
    (rr) => {
      rr.rect(468, 484, 24, 16, 0x9a9aa8);
      rr.rect(466, 482, 28, 3, 0xb0b0bc);
      const g = 0x4a8a6a;
      rr.rect(476, 466, 8, 12, g);
      rr.disk(480, 461, 4, g);
      rr.rect(476, 478, 3, 6, g);
      rr.rect(481, 478, 3, 6, g);
      rr.line(484, 467, 490, 456, g, 2);
      rr.rect(470, 467, 3, 9, g);
    },
    { x: 466, y: 488, w: 28, h: 13 },
  );
  for (const [tx, ty, s] of [
    [30, 470, 1.2],
    [140, 520, 1],
    [260, 360, 1],
    [330, 520, 1.1],
    [600, 360, 1],
    [620, 520, 1.2],
    [700, 460, 0.9],
    [940, 480, 1.1],
    [560, 470, 0.8],
    [380, 470, 0.9],
    [900, 340, 0.8],
  ] as const)
    b.tree(tx, ty, 'round', s);
  for (const [bx, by] of [
    [240, 410],
    [520, 520],
    [660, 400],
    [400, 380],
    [80, 520],
  ] as const)
    b.bench(bx, by);
  b.flowers(250, 460, 100, 40, 40);
  b.animal('dog', 6, { x: 0, y: 300, w: W, h: 240 });
  b.animal('pigeon', 16, { x: 0, y: 200, w: W, h: 340 });
  b.animal('cat', 2, { x: 0, y: 330, w: W, h: 200 });
  b.crowd = 1;
  return b;
}

// ------------------------------------------------------------------ shopping mall

const SHOP_COLORS: Color[] = [
  0xe8323c, 0x3346a8, 0x2e8b3a, 0xff8a1a, 0xa259ff, 0x14a394, 0xff6fb0, 0x2b2b38,
];

const GOODS: Color[] = [
  0xff4f9a, 0xffd23f, 0x3ddc84, 0x29adff, 0xe8323c, 0xf4f0ff, 0xa259ff, 0xff8a1a,
];

/** A shop: sign, shop window with what it sells (clothes, shelves of boxes, books, shoes), shoppers inside. */
function shopFront(b: MapBuilder, x: number, top: number, w: number, base: number) {
  const { r, rnd } = b;
  const c = rnd.pick(SHOP_COLORS);
  r.rect(x, top, w, base - top, 0xe8e4ec);
  r.rect(x, top, w, 12, c);
  for (let i = 0; i < 4; i++)
    r.rect(x + w / 2 - 14 + i * 7, top + 3, 5, 6, i % 2 ? C.white : tint(c, 0.5));
  const gx = x + 4;
  const gy = top + 16;
  const gw = w - 34;
  const gh = base - top - 18;
  r.rect(gx, gy, gw, gh, 0xf4f0f8);
  r.rect(gx, gy + gh - 3, gw, 3, 0xc8c4d4);
  const kind = rnd.pick(['clothes', 'shelves', 'books', 'shoes'] as const);
  if (kind === 'clothes') {
    for (const ry of [gy + 6, gy + gh / 2 + 2]) {
      r.rect(gx + 2, ry, gw - 4, 1, 0x8a8a96);
      for (let hx = gx + 4; hx < gx + gw - 8; hx += 7) {
        const sc = rnd.pick(GOODS);
        r.rect(hx + 2, ry + 1, 1, 1, 0x8a8a96);
        r.rect(hx, ry + 2, 5, 7, sc);
        r.rect(hx - 1, ry + 2, 7, 2, sc);
      }
    }
  } else {
    for (let sy = gy + 10; sy < gy + gh - 4; sy += 12) {
      r.rect(gx + 2, sy, gw - 4, 2, 0xb08a5a);
      for (let ix = gx + 4; ix < gx + gw - 6; ) {
        if (kind === 'books') {
          r.rect(ix, sy - 7, 2, 7, rnd.pick(GOODS));
          ix += 2 + (rnd.chance(0.15) ? 3 : 0);
        } else if (kind === 'shoes') {
          const sc = rnd.pick(GOODS);
          r.rect(ix, sy - 3, 4, 3, sc);
          r.rect(ix + 5, sy - 3, 4, 3, sc);
          ix += 13;
        } else {
          r.rect(ix, sy - 6, 5, 6, rnd.pick(GOODS));
          r.rect(ix, sy - 6, 5, 1, C.white);
          ix += 7;
        }
      }
    }
  }
  r.rect(gx, gy, gw, 1, 0xb8b4c4);
  r.rect(gx, gy, 1, gh, 0xb8b4c4);
  r.rect(gx + gw - 1, gy, 1, gh, 0xb8b4c4);
  const clip = { x: gx + 1, y: gy + 1, w: gw - 2, h: gh - 1 };
  for (let px = gx + 10; px < gx + gw - 8; px += 24)
    b.insides.push({ x: px + rnd.int(-4, 4), y: base - 3, clip });
  const door = x + w - 26;
  r.rect(door, base - 22, 18, 22, 0x3a3048);
  r.rect(door + 8, base - 22, 1, 22, 0x6a6a78);
  r.rect(x, top, 2, base - top, 0xb8b4c4);
}

export function mall(): MapBuilder {
  const b = new MapBuilder(hashSeed('wimmel:mall'), 'mild');
  const { r } = b;
  // upper floor: shops, walkway, glass railing
  r.rect(0, 0, W, 104, 0xd0ccd8);
  for (let x = 0; x < W; ) {
    const w = W - x < 110 + 110 ? W - x : b.rnd.int(110, 150);
    shopFront(b, x, 4, w, 100);
    x += w;
  }
  b.ground(0, 100, W, 28, 0xd8d4e0, [0xc8c4d0], 0.03);
  b.walk(0, 102, W, 26);
  b.prop({ x: 0, y: 114, w: W, h: 16 }, 130, (rr) => {
    rr.shade(0, 116, W, 13, 0xdff2ff, 0.35);
    rr.rect(0, 115, W, 2, 0xb8bcc8);
    for (let x = 0; x < W; x += 48) rr.rect(x, 115, 2, 15, 0xb8bcc8);
  });
  r.rect(0, 128, W, 10, 0x8a8696);
  r.shade(0, 138, W, 10, 0, 0.25);
  // ground floor
  r.rect(0, 138, W, 140, 0xd0ccd8);
  for (let x = 0; x < W; ) {
    const w = W - x < 110 + 110 ? W - x : b.rnd.int(110, 140);
    shopFront(b, x, 150, w, 272);
    x += w;
  }
  for (let y = 272; y < H; y += 12)
    for (let x = 0; x < W; x += 12) r.rect(x, y, 12, 12, ((x + y) / 12) % 2 ? 0xe8e4ec : 0xe0dce8);
  for (let i = 0; i < 400; i++) r.px(b.rnd() * W, 272 + b.rnd() * (H - 272), C.white);
  b.block(0, 0, W, 102);
  b.block(0, 128, W, 146);
  b.walk(0, 274, W, H - 274);
  // escalators on both sides
  for (const [x0, dir] of [
    [20, 1],
    [940, -1],
  ] as const) {
    const bottom = 300;
    const pts: [number, number][] = [
      [x0, bottom],
      [x0 + dir * 50, bottom],
      [x0 + dir * 150, 126],
      [x0 + dir * 100, 126],
    ];
    r.poly(pts, 0x6a6a78);
    for (let y = 130; y < bottom; y += 4) {
      const t = (y - 126) / (bottom - 126);
      const xa = x0 + dir * (100 - 100 * t);
      r.rect(Math.min(xa, xa + dir * 50), y, 50, 1, 0x8a8a96);
    }
    r.line(x0, bottom, x0 + dir * 100, 126, 0x2b2b38, 2);
    r.line(x0 + dir * 50, bottom, x0 + dir * 150, 126, 0x2b2b38, 2);
    b.block(Math.min(x0, x0 + dir * 150) - 2, 120, 154, bottom - 118);
  }
  // nobody shops behind the escalators
  b.insides = b.insides.filter((s) => s.y < 200 || (s.x > 196 && s.x < 764));
  // fountain, planters, benches
  r.ellipse(480, 390, 46, 18, 0xb8b4c4);
  r.ellipse(480, 388, 42, 15, 0x5fa8ff);
  r.ellipse(480, 388, 38, 12, C.water);
  for (let i = 0; i < 20; i++)
    r.line(480, 380, 480 + b.rnd.int(-20, 20), 360 + b.rnd.int(0, 10), 0xbfe8ff);
  b.maskEllipse(480, 390, 48, 20, 0);
  b.block(470, 352, 20, 30);
  for (let sx = 448; sx <= 512; sx += 9) b.seats.push({ x: sx, y: 408 });
  for (const [px, py] of [
    [250, 340],
    [710, 340],
    [250, 470],
    [710, 470],
    [120, 330],
    [840, 330],
  ] as const) {
    b.prop(
      { x: px - 10, y: py - 30, w: 21, h: 30 },
      py,
      (rr) => {
        rr.rect(px - 7, py - 10, 15, 10, 0x8a5a33);
        rr.rect(px - 8, py - 11, 17, 2, 0xa0693a);
        rr.ellipse(px, py - 18, 10, 9, C.leafDark);
        rr.ellipse(px - 1, py - 19, 8, 7, C.leaf);
        rr.ellipse(px - 3, py - 22, 3, 2, C.leafLight);
      },
      { x: px - 8, y: py - 3, w: 17, h: 4 },
    );
  }
  for (const [bx, by] of [
    [300, 360],
    [640, 360],
    [150, 440],
    [790, 440],
    [330, 480],
  ] as const)
    b.bench(bx, by, 0x6a6a78);
  // coffee kiosk and the food court
  b.stall(440, 525, 52, 0x8a5a33, [0xf4f0ff, 0x8a5a33, 0xffd23f]);
  for (const [tx, ty] of [
    [640, 470],
    [700, 476],
    [760, 470],
    [820, 476],
    [880, 470],
    [670, 520],
    [740, 526],
    [810, 520],
    [880, 526],
  ] as const)
    b.table(tx, ty, C.white);
  r.rect(600, 430, 340, 2, 0xb8b4c4);
  b.animal('dog', 2, { x: 0, y: 280, w: W, h: 260 });
  b.crowd = 1.05;
  return b;
}
