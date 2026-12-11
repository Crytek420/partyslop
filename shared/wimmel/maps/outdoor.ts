/** Wimmelbild maps outdoors: countryside farm, winter village, beach, funfair. */
import { hashSeed, tint, type Color } from '../raster.ts';
import { C, MapBuilder, SCENE_W as W, SCENE_H as H } from '../kit.ts';

// ------------------------------------------------------------------ countryside

export function farm(): MapBuilder {
  const b = new MapBuilder(hashSeed('wimmel:farm'), 'summer');
  const { r } = b;
  r.rect(0, 0, W, 100, 0x8fd3ff);
  r.disk(880, 32, 14, 0xffe680);
  r.disk(880, 32, 11, 0xfff2b0);
  b.clouds(10, 60, 5);
  b.hills(86, 16, 0x7cbf5a, 100);
  b.hills(102, 10, 0x6aae4a, 70);
  // patchwork of fields
  const fields: [number, number, Color, Color][] = [
    [0, 170, 0xe0c050, 0xc8a838],
    [170, 330, 0x4f9a3a, 0x3f8a2a],
    [330, 520, 0x8a5a33, 0x6b4426],
    [520, 700, 0x5aa846, 0xffd23f],
    [700, W, 0x9a7ad8, 0x7a5ab8],
  ];
  for (const [x0, x1, c, d] of fields) {
    r.rect(x0, 108, x1 - x0, 112, c);
    for (let y = 110; y < 220; y += 4)
      for (let x = x0; x < x1; x += c === 0x5aa846 ? 5 : 1) r.px(x, y, d);
    r.rect(x1 - 2, 108, 3, 112, 0x2e6b2a);
  }
  r.rect(0, 218, W, 3, 0x2e6b2a);
  b.walk(0, 112, W, 106);
  b.ground(0, 221, W, H - 221, 0x6cb84a, [0x5aa846, 0x7cc85a], 0.07);
  b.walk(0, 223, W, H - 223);
  b.path(
    [
      [0, 344],
      [200, 334],
      [400, 372],
      [620, 386],
      [W, 364],
    ],
    14,
    0xc9a66b,
    [0xb8955a],
  );
  b.path(
    [
      [120, 300],
      [140, 340],
    ],
    12,
    0xc9a66b,
  );
  // farmhouse, barn, silo
  b.house({
    x: 60,
    base: 300,
    w: 110,
    h: 56,
    wall: 0xf4ead2,
    roofC: C.roofRed,
    shutters: 0x2e7d32,
    chimney: true,
    door: 110,
  });
  r.rect(186, 232, 150, 78, 0xb5222b);
  for (let x = 186; x < 336; x += 6) r.rect(x, 232, 1, 78, 0x9a1a22);
  r.tri(180, 234, 342, 234, 261, 186, 0x5a3a22);
  r.tri(190, 232, 332, 232, 261, 192, 0x7a4b2a);
  r.rect(236, 262, 50, 48, 0x8a1a22);
  r.rect(236, 262, 50, 2, C.white);
  r.rect(236, 262, 2, 48, C.white);
  r.rect(284, 262, 2, 48, C.white);
  r.line(238, 264, 284, 308, C.white, 2);
  r.line(284, 264, 238, 308, C.white, 2);
  r.rect(250, 210, 22, 18, 0x3a2030);
  r.rect(250, 210, 22, 2, C.white);
  r.rect(252, 216, 18, 10, 0xe0c050);
  b.block(178, 184, 168, 128);
  r.rect(346, 214, 26, 96, 0xb8bcc8);
  for (let y = 220; y < 310; y += 8) r.rect(346, y, 26, 1, 0x9a9eaa);
  r.ellipse(359, 214, 13, 8, 0x8a8e9a);
  b.block(344, 200, 30, 112);
  // windmill
  r.poly(
    [
      [845, 260],
      [885, 260],
      [876, 190],
      [854, 190],
    ],
    0xe8e0d0,
  );
  r.tri(850, 192, 880, 192, 865, 174, 0x5a3a22);
  r.rect(859, 240, 12, 20, C.darkWood);
  b.window(861, 210, { w: 7, h: 8, spot: false });
  for (const [dx, dy] of [
    [-38, -30],
    [38, 30],
    [-30, 38],
    [30, -38],
  ]) {
    r.line(865, 186, 865 + dx, 186 + dy, C.darkWood, 2);
    r.line(
      865 + dx * 0.35,
      186 + dy * 0.35,
      865 + dx + dy * 0.12,
      186 + dy - dx * 0.12,
      0xf4ead2,
      3,
    );
  }
  b.block(840, 172, 50, 90);
  // paddock with cows, sheep and horses
  b.fence(420, 760, 252, 0xc8a06a, false);
  b.fence(420, 760, 362);
  b.fenceV(420, 252, 362);
  b.fenceV(760, 252, 362);
  b.animal('cow', 5, { x: 432, y: 262, w: 316, h: 94 });
  b.animal('sheep', 8, { x: 432, y: 262, w: 316, h: 94 });
  b.animal('horse', 2, { x: 432, y: 262, w: 316, h: 94 });
  // pig pen
  b.ground(200, 404, 110, 54, 0x7a5a3a, [0x6a4a2a, 0x8a6a4a], 0.1);
  b.fence(200, 310, 402, 0xc8a06a, false);
  b.fence(200, 310, 460);
  b.fenceV(200, 402, 460);
  b.fenceV(310, 402, 460);
  b.animal('pig', 4, { x: 210, y: 412, w: 90, h: 44 });
  // pond with ducks
  b.pond(640, 450, 64, 26);
  b.animal('duck', 6, { x: 580, y: 430, w: 120, h: 40 }, true);
  // tractor
  b.prop(
    { x: 104, y: 380, w: 40, h: 30 },
    410,
    (rr) => {
      rr.rect(110, 392, 26, 10, 0x2e8b3a);
      rr.rect(112, 380, 14, 13, 0x2e8b3a);
      rr.rect(114, 382, 10, 7, C.glass);
      rr.rect(134, 386, 2, 6, 0x2b2b38);
      rr.disk(116, 404, 6, 0x1a1a22);
      rr.disk(116, 404, 2, 0xffd23f);
      rr.disk(136, 406, 4, 0x1a1a22);
      rr.disk(136, 406, 1, 0xffd23f);
    },
    { x: 108, y: 404, w: 34, h: 7 },
  );
  // scarecrow in the field
  b.prop({ x: 414, y: 150, w: 20, h: 40 }, 190, (rr) => {
    rr.rect(423, 156, 2, 34, C.darkWood);
    rr.rect(414, 164, 20, 2, C.darkWood);
    rr.rect(418, 162, 12, 12, 0x3346a8);
    rr.disk(424, 157, 3, 0xe0c050);
    rr.rect(418, 152, 12, 2, 0xd9b060);
    rr.rect(421, 149, 6, 3, 0xd9b060);
  });
  for (const [hx, hy] of [
    [380, 430],
    [394, 436],
    [800, 420],
    [470, 520],
  ] as const)
    b.hay(hx, hy);
  b.seats.push({ x: 387, y: 431 }, { x: 807, y: 421 }, { x: 477, y: 521 });
  for (const [tx, ty] of [
    [30, 440],
    [90, 470],
    [150, 520],
    [40, 530],
    [110, 420],
    [240, 520],
  ] as const)
    b.tree(tx, ty, 'apple');
  for (const [tx, ty, s] of [
    [380, 262, 1],
    [790, 290, 1.2],
    [930, 300, 1],
    [940, 520, 1.1],
    [560, 300, 0.8],
  ] as const)
    b.tree(tx, ty, 'round', s);
  // picnic
  b.towel(780, 480, 0xe8323c);
  b.towel(840, 500, 0x3346a8);
  b.towel(720, 510, 0xe8323c);
  b.flowers(500, 470, 80, 60, 50);
  b.flowers(860, 400, 90, 50, 40);
  b.animal('chicken', 10, { x: 40, y: 300, w: 150, h: 80 });
  b.animal('dog', 3, { x: 0, y: 230, w: W, h: 310 });
  b.animal('cat', 2, { x: 0, y: 300, w: 400, h: 100 });
  b.crowd = 0.75;
  return b;
}

// ------------------------------------------------------------------ winter

export function winter(): MapBuilder {
  const b = new MapBuilder(hashSeed('wimmel:winter'), 'winter');
  const { r, rnd } = b;
  r.rect(0, 0, W, 120, 0xcfe6f7);
  for (const [mx, mh, mw] of [
    [80, 90, 160],
    [250, 110, 200],
    [460, 80, 150],
    [640, 120, 220],
    [860, 95, 170],
  ] as const) {
    r.tri(mx - mw / 2, 120, mx + mw / 2, 120, mx, 120 - mh, 0x8aa0c0);
    r.tri(mx - mw / 2, 120, mx, 120, mx, 120 - mh, 0x7a90b0);
    r.tri(mx - mw * 0.14, 120 - mh * 0.72, mx + mw * 0.14, 120 - mh * 0.72, mx, 120 - mh, C.white);
  }
  b.hills(112, 10, 0xdfeaf7, 80);
  b.ground(0, 116, W, H - 116, C.snow, [0xd8e4f4, 0xffffff, 0xe4eefa], 0.06);
  b.walk(0, 120, W, H - 120);
  // ski slope with a lift
  r.poly(
    [
      [600, 120],
      [W, 120],
      [W, 270],
    ],
    0xf8fbff,
  );
  for (let i = 0; i < 8; i++) {
    const x = 640 + i * 40;
    r.line(x, 124, x + 120, 124 + 80, 0xdce8f6);
  }
  for (let i = 0; i < 5; i++) {
    const x = 640 + i * 70;
    const y = 120 + i * 30;
    r.rect(x, y - 30, 2, 30, 0x5a5a66);
    r.rect(x - 4, y - 31, 10, 2, 0x5a5a66);
  }
  r.line(640, 89, 920, 209, 0x2b2b38);
  for (let i = 0; i < 6; i++) {
    const x = 660 + i * 46;
    const y = 98 + i * 19.7;
    r.rect(x, y, 1, 6, 0x2b2b38);
    r.rect(x - 3, y + 6, 7, 3, rnd.pick([0xe8323c, 0x29adff, 0xffd23f]));
  }
  // frozen lake (skating!)
  b.pond(330, 330, 150, 58, { ice: true });
  // log cabins and a chalet
  b.house({
    x: 30,
    base: 220,
    w: 96,
    h: 52,
    wall: 0x8a5a33,
    roofC: 0x5a3a22,
    logs: true,
    snow: true,
    chimney: true,
    door: 60,
    shutters: 0xb5222b,
    frame: 0xf4ead2,
  });
  b.house({
    x: 150,
    base: 206,
    w: 82,
    h: 46,
    wall: 0x7a4b2a,
    roofC: 0x5a3a22,
    logs: true,
    snow: true,
    door: 200,
    roof: 'gable',
    roofH: 30,
    frame: 0xf4ead2,
  });
  b.house({
    x: 690,
    base: 330,
    w: 110,
    h: 58,
    wall: 0xa86a3a,
    roofC: 0x5a3a22,
    logs: true,
    snow: true,
    chimney: true,
    door: 760,
    shutters: 0x2e7d32,
    frame: 0xf4ead2,
  });
  for (const [cx, cy] of [
    [115, 130],
    [816, 246],
  ] as const)
    for (let i = 0; i < 4; i++) r.disk(cx + i * 3, cy - i * 7, 3 + i, 0xdde4ec);
  // igloo
  // igloo: a half dome of snow blocks
  for (let y = 392; y < 420; y++) {
    const t = (420 - y) / 28;
    const hw = 34 * Math.sqrt(1 - t * t);
    for (let x = Math.round(900 - hw) - 1; x <= 900 + hw + 1; x++) {
      const edge = x < 900 - hw + 1 || x > 900 + hw - 1 || y === 392;
      const brick = (420 - y) % 6 === 0 || (x + (Math.floor((420 - y) / 6) % 2) * 5) % 10 === 0;
      r.px(x, y, edge ? 0x8aa0c0 : brick ? 0xb8c8e0 : x > 905 ? 0xdde8f6 : C.white);
    }
  }
  r.rect(866, 418, 68, 2, 0x8aa0c0);
  r.rect(892, 404, 16, 16, 0x5a7aa0);
  r.disk(900, 404, 8, 0x5a7aa0);
  b.block(864, 392, 72, 30);
  b.window(895, 405, { w: 10, h: 12, frame: C.white, spot: true });
  // christmas market
  const reds = [0xb5222b, 0x2e7d32];
  for (let i = 0; i < 6; i++)
    b.stall(30 + i * 70, 528, 50, reds[i % 2], [0xffd23f, 0xe8323c, 0xf4f0ff, 0x8a5a33]);
  for (let x = 20; x < 450; x += 5)
    r.px(
      x,
      478 + Math.round(6 * Math.sin(((x - 20) / 70) * Math.PI) ** 2),
      [0xffd23f, 0xe8323c, 0x29adff, 0x3ddc84][(x / 5) % 4],
    );
  // the big tree
  b.prop(
    { x: 538, y: 400, w: 56, h: 130 },
    528,
    (rr) => {
      rr.rect(564, 516, 6, 12, C.trunk);
      for (let t = 0; t < 4; t++) {
        const ty = 518 - t * 26;
        const tw = 26 - t * 5;
        rr.tri(567 - tw, ty, 567 + tw, ty, 567, ty - 44, 0x1b5e3a);
        rr.tri(567 - tw + 4, ty - 2, 567, ty - 2, 567, ty - 40, 0x2a7a4a);
      }
      for (let i = 0; i < 34; i++) {
        const y = 420 + i * 3;
        const half = ((y - 402) / 116) * 24;
        rr.px(
          567 - half + ((i * 13) % Math.max(1, half * 2)),
          y,
          [0xe8323c, 0xffd23f, 0x29adff, C.white][i % 4],
        );
      }
      rr.tri(563, 404, 571, 404, 567, 396, 0xffd23f);
    },
    { x: 556, y: 520, w: 22, h: 9 },
  );
  for (const [sx, sy] of [
    [520, 240],
    [140, 300],
    [620, 450],
    [800, 470],
    [470, 420],
  ] as const)
    b.snowman(sx, sy);
  for (const [tx, ty, s] of [
    [20, 300, 1.1],
    [60, 330, 0.9],
    [240, 250, 1],
    [520, 180, 1.2],
    [560, 200, 0.9],
    [600, 380, 1],
    [660, 420, 1.1],
    [940, 310, 1.2],
    [910, 500, 1],
    [300, 450, 0.9],
    [200, 470, 1],
    [100, 440, 1.2],
    [960 - 120, 360, 0.9],
    [480, 300, 0.8],
  ] as const)
    b.tree(tx, ty, 'snowpine', s);
  // sleds
  for (const [sx, sy] of [
    [420, 230],
    [700, 470],
    [130, 380],
  ] as const) {
    b.prop(
      { x: sx, y: sy - 6, w: 16, h: 6 },
      sy,
      (rr) => {
        rr.rect(sx + 2, sy - 5, 12, 3, 0xb5222b);
        rr.rect(sx, sy - 1, 16, 1, C.darkWood);
        rr.px(sx, sy - 2, C.darkWood);
        rr.rect(sx + 4, sy - 2, 1, 1, C.darkWood);
        rr.rect(sx + 11, sy - 2, 1, 1, C.darkWood);
      },
      { x: sx, y: sy - 2, w: 16, h: 3 },
    );
  }
  for (const [bx, by] of [
    [600, 300],
    [250, 420],
    [760, 520],
  ] as const)
    b.bench(bx, by, 0x7a4b2a);
  b.animal('deer', 4, { x: 0, y: 230, w: 300, h: 120 });
  b.animal('dog', 4, { x: 0, y: 220, w: W, h: 300 });
  b.crowd = 0.95;
  return b;
}

// ------------------------------------------------------------------ beach

export function beach(): MapBuilder {
  const b = new MapBuilder(hashSeed('wimmel:beach'), 'summer');
  const { r, rnd } = b;
  r.rect(0, 0, W, 40, 0x8fd3ff);
  b.clouds(4, 28, 4);
  r.rect(0, 40, W, 140, 0x2f86d0);
  r.rect(0, 40, W, 26, 0x2370b8);
  for (let i = 0; i < 260; i++) r.rect(b.rnd() * W, 44 + b.rnd() * 128, rnd.int(3, 9), 1, 0x7cc4ff);
  b.water(0, 66, W, 106, true);
  for (let x = 0; x < W; x++) r.rect(x, 174 + Math.round(Math.sin(x / 9) * 2), 1, 4, C.white);
  b.ground(0, 180, W, 14, 0xd7b46a, [0xc9a35a], 0.05);
  b.ground(0, 194, W, H - 194, C.sand, [0xdcb862, 0xf3d995], 0.08);
  b.walk(0, 186, W, H - 186);
  // boats
  for (const [bx, by, c] of [
    [160, 96, 0xe8323c],
    [380, 70, C.white],
    [860, 110, 0xffd23f],
  ] as const) {
    r.poly(
      [
        [bx - 18, by],
        [bx + 18, by],
        [bx + 12, by + 7],
        [bx - 12, by + 7],
      ],
      0x8a5a33,
    );
    r.rect(bx, by - 30, 1, 30, 0x5a3a22);
    r.tri(bx + 1, by - 28, bx + 1, by - 3, bx + 17, by - 3, c);
    r.tri(bx - 1, by - 22, bx - 1, by - 3, bx - 13, by - 3, C.white);
    b.maskEllipse(bx, by, 24, 14, 0);
  }
  // pier
  r.rect(640, 50, 40, 140, 0xa0693a);
  for (let y = 52; y < 190; y += 4) r.rect(640, y, 40, 1, 0x8a5a33);
  for (let y = 60; y < 190; y += 26) {
    r.rect(638, y, 3, 10, 0x5a3a22);
    r.rect(679, y, 3, 10, 0x5a3a22);
  }
  b.walk(643, 64, 34, 126);
  // lifeguard tower
  b.prop(
    { x: 452, y: 206, w: 40, h: 54 },
    260,
    (rr) => {
      rr.line(458, 260, 464, 230, C.white, 2);
      rr.line(486, 260, 480, 230, C.white, 2);
      rr.rect(458, 214, 28, 16, 0xe8323c);
      rr.rect(458, 214, 28, 3, C.white);
      rr.rect(463, 219, 18, 7, C.glass);
      rr.tri(455, 214, 489, 214, 472, 206, C.white);
      rr.rect(486, 192, 1, 16, 0x2b2b38);
      rr.rect(487, 192, 8, 5, 0xffd23f);
      for (let y = 234; y < 260; y += 5) rr.rect(466, y, 12, 1, C.white);
    },
    { x: 456, y: 256, w: 32, h: 5 },
  );
  // volleyball
  b.prop(
    { x: 200, y: 290, w: 96, h: 40 },
    330,
    (rr) => {
      rr.rect(204, 296, 2, 34, 0x2b2b38);
      rr.rect(290, 296, 2, 34, 0x2b2b38);
      for (let y = 298; y < 310; y += 3) rr.rect(206, y, 84, 1, C.white);
      for (let x = 206; x < 290; x += 3) rr.rect(x, 298, 1, 12, C.white);
      rr.rect(206, 297, 84, 2, C.white);
    },
    { x: 202, y: 326, w: 92, h: 5 },
  );
  b.stall(560, 300, 42, 0xff6fb0, [0xffd23f, 0xff6fb0, 0xf4f0ff, 0x8a5a33]);
  // beach huts
  const pastel = [0xff9ab8, 0x9ad8ff, 0xffe680, 0xa6e6a0, 0xd0b0ff, 0xffc090];
  for (let i = 0; i < 6; i++)
    b.house({
      x: 664 + i * 48,
      base: 536,
      w: 40,
      h: 36,
      wall: pastel[i],
      roofC: C.white,
      roof: 'gable',
      roofH: 16,
      floorH: 60,
      winGap: 60,
      door: 674 + i * 48,
      doorC: tint(pastel[i], -0.3),
    });
  // towels, umbrellas, deck chairs, sandcastles
  const colors = [0xe8323c, 0x29adff, 0xffd23f, 0x3ddc84, 0xa259ff, 0xff8a1a, 0xff6fb0];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 8; col++) {
      const x = 20 + col * 118 + rnd.int(-10, 10);
      const y = 214 + row * 66 + rnd.int(-6, 6);
      if (y > 430 && x > 620) continue;
      if (x > 180 && x < 320 && y > 270 && y < 340) continue;
      if (x > 430 && x < 620 && y < 320) continue;
      if (!rnd.chance(0.62)) continue;
      b.towel(x, y, rnd.pick(colors));
      if (rnd.chance(0.6)) b.umbrella(x + 28, y + 2, rnd.pick(colors));
    }
  }
  for (const [cx, cy] of [
    [120, 470],
    [160, 480],
    [380, 520],
    [420, 530],
    [600, 520],
    [80, 520],
  ] as const) {
    b.prop(
      { x: cx, y: cy - 14, w: 12, h: 14 },
      cy,
      (rr) => {
        rr.rect(cx + 1, cy - 10, 10, 10, 0x6aa0ff);
        rr.rect(cx + 1, cy - 1, 10, 1, 0x5a90ef);
        rr.rect(cx + 2, cy - 14, 2, 4, 0x6aa0ff);
        rr.rect(cx + 7, cy - 14, 2, 4, 0x6aa0ff);
        rr.rect(cx + 2, cy - 7, 2, 3, 0x2b3a6a);
      },
      { x: cx, y: cy - 3, w: 12, h: 4 },
    );
    b.seats.push({ x: cx + 6, y: cy + 1 });
  }
  for (const [sx, sy] of [
    [300, 400],
    [330, 440],
    [720, 300],
    [530, 470],
  ] as const) {
    r.rect(sx, sy - 6, 14, 6, 0xd9b45f);
    r.rect(sx + 2, sy - 10, 4, 4, 0xd9b45f);
    r.rect(sx + 8, sy - 12, 4, 6, 0xd9b45f);
    r.px(sx + 9, sy - 14, 0xe8323c);
    b.block(sx, sy - 4, 14, 4);
  }
  for (const [tx, ty, s] of [
    [26, 260, 1.1],
    [60, 400, 1],
    [930, 240, 1.2],
    [900, 330, 0.9],
    [620, 250, 1],
  ] as const)
    b.tree(tx, ty, 'palm', s);
  b.animal('gull', 10, { x: 0, y: 190, w: W, h: 340 });
  b.animal('dog', 3, { x: 0, y: 200, w: W, h: 330 });
  b.crowd = 1;
  return b;
}

// ------------------------------------------------------------------ funfair

export function fair(): MapBuilder {
  const b = new MapBuilder(hashSeed('wimmel:fair'), 'mild');
  const { r, rnd } = b;
  r.rect(0, 0, W, 70, 0x8fd3ff);
  b.clouds(6, 40, 4);
  b.ground(0, 60, W, H - 60, 0x9a7a56, [0x8a6a4a, 0xaa8a66, 0x7a5a3a], 0.08);
  b.walk(0, 70, W, H - 70);
  b.path(
    [
      [0, 330],
      [300, 320],
      [600, 340],
      [W, 320],
    ],
    30,
    0xb89a72,
    [0xa88a62],
  );
  // roller coaster
  const track = (x: number) => 110 - 40 * Math.sin(x / 60) * Math.cos(x / 140) - 10;
  for (let x = 0; x < 380; x += 20) r.rect(x, track(x), 2, 200 - track(x), 0x8a8e9a);
  for (let x = 0; x < 380; x++) {
    r.rect(x, track(x), 1, 3, 0xe8323c);
    r.px(x, track(x) + 3, 0x9a1a22);
  }
  for (let i = 0; i < 4; i++) {
    const x = 200 + i * 9;
    r.rect(x, track(x) - 5, 8, 5, [0xffd23f, 0x29adff, 0x3ddc84, 0xa259ff][i]);
  }
  for (let x = 0; x < 380; x += 20) b.block(x - 1, 196, 4, 6);
  // ferris wheel
  const cx = 800;
  const cy = 150;
  const rad = 100;
  r.line(cx, cy, cx - 60, 286, 0x5a5f78, 4);
  r.line(cx, cy, cx + 60, 286, 0x5a5f78, 4);
  for (let a = 0; a < 16; a++)
    r.line(
      cx,
      cy,
      cx + rad * Math.cos((a * Math.PI) / 8),
      cy + rad * Math.sin((a * Math.PI) / 8),
      0xd0d4e6,
    );
  for (let a = 0; a < 720; a++)
    r.rect(
      cx + rad * Math.cos((a * Math.PI) / 360),
      cy + rad * Math.sin((a * Math.PI) / 360),
      2,
      2,
      C.white,
    );
  for (let a = 0; a < 12; a++) {
    const t = (a * Math.PI) / 6 + 0.2;
    const gx = cx + rad * Math.cos(t);
    const gy = cy + rad * Math.sin(t);
    r.rect(gx, gy, 1, 4, 0x5a5f78);
    r.rect(gx - 5, gy + 4, 11, 8, rnd.pick([0xe8323c, 0x29adff, 0xffd23f, 0x3ddc84, 0xff6fb0]));
    r.rect(gx - 4, gy + 6, 9, 3, C.glass);
  }
  r.disk(cx, cy, 6, 0xffd23f);
  r.rect(cx - 70, 282, 140, 8, 0x5a5f78);
  b.block(cx - 106, 44, 212, 248);
  // string lights
  for (let x = 0; x < W; x += 6)
    r.rect(
      x,
      66 + Math.round(18 * Math.sin(Math.PI * ((x % 240) / 240))),
      2,
      2,
      [0xff4f9a, 0xffd23f, 0x29adff, 0x3ddc84][(x / 6) % 4],
    );
  // carousel
  b.prop(
    { x: 424, y: 200, w: 96, h: 92 },
    290,
    (rr) => {
      rr.ellipse(472, 284, 46, 8, 0x8a5a33);
      rr.ellipse(472, 282, 44, 6, 0xc8a06a);
      for (let i = 0; i < 9; i++) {
        const hx = 436 + i * 9;
        rr.rect(hx, 236, 1, 46, 0xffd23f);
        rr.rect(hx - 3, 262 + (i % 3) * 3, 7, 4, i % 2 ? C.white : 0x8a5a33);
        rr.rect(hx + 3, 259 + (i % 3) * 3, 2, 3, i % 2 ? C.white : 0x8a5a33);
      }
      for (let x = 0; x < 100; x++) {
        const top = 236 - (1 - Math.abs(x - 50) / 50) * 32;
        rr.rect(422 + x, top, 1, 238 - top, Math.floor(x / 6) % 2 ? 0xe8323c : C.white);
      }
      for (let x = 424; x < 520; x += 6) rr.disk(x + 3, 238, 2, x % 12 ? 0xe8323c : C.white);
      rr.rect(471, 196, 2, 9, 0x2b2b38);
      rr.tri(473, 196, 473, 201, 480, 198, 0xffd23f);
    },
    { x: 428, y: 276, w: 90, h: 16 },
  );
  // bumper cars
  r.rect(150, 200, 250, 76, 0x4a4a56);
  for (let i = 0; i < 9; i++) {
    const x = 165 + ((i * 53) % 220);
    const y = 212 + ((i * 29) % 50);
    const c = [0xe8323c, 0x29adff, 0xffd23f, 0x3ddc84, 0xff6fb0][i % 5];
    r.rect(x, y, 14, 8, c);
    r.rect(x + 1, y + 7, 12, 2, 0x2b2b38);
    r.rect(x + 6, y - 6, 1, 6, 0x9a9aa8);
  }
  for (let x = 150; x <= 400; x += 50) r.rect(x, 170, 3, 106, 0x9a9aa8);
  r.rect(148, 168, 256, 4, 0xb5222b);
  b.fence(150, 400, 280, 0xb5222b, false);
  b.block(146, 166, 260, 116);
  // strength tester
  b.prop(
    { x: 560, y: 370, w: 16, h: 70 },
    440,
    (rr) => {
      rr.rect(566, 376, 4, 64, 0xf4f0ff);
      for (let y = 380; y < 436; y += 8)
        rr.rect(566, y, 4, 4, y < 400 ? 0xe8323c : y < 420 ? 0xffd23f : 0x3ddc84);
      rr.disk(568, 372, 4, 0xffd23f);
      rr.rect(562, 436, 12, 4, 0x5a3a22);
    },
    { x: 562, y: 436, w: 12, h: 5 },
  );
  const awnings = [0xe8323c, 0x29adff, 0x3ddc84, 0xa259ff, 0xff8a1a, 0xff6fb0];
  for (let i = 0; i < 5; i++) b.stall(40 + i * 72, 410, 50, awnings[i % 6]);
  for (let i = 0; i < 4; i++) b.stall(640 + i * 76, 420, 52, awnings[(i + 3) % 6]);
  for (let i = 0; i < 3; i++) b.stall(60 + i * 90, 536, 54, awnings[(i + 1) % 6]);
  for (const [tx, ty] of [
    [420, 500],
    [480, 506],
    [540, 500],
    [620, 520],
    [700, 526],
    [780, 520],
    [860, 528],
  ] as const)
    b.table(tx, ty, rnd.pick([0xe8323c, C.white]));
  for (const [bx, by] of [
    [610, 330],
    [420, 360],
    [880, 340],
    [40, 300],
  ] as const)
    b.bench(bx, by, 0x5a3a22);
  for (const lx of [100, 300, 520, 680, 900]) b.lamp(lx, 352);
  for (const [tx, ty, s] of [
    [930, 470, 1.1],
    [20, 470, 1],
    [400, 450, 0.9],
    [620, 450, 0.8],
  ] as const)
    b.tree(tx, ty, 'round', s);
  b.animal('dog', 4, { x: 0, y: 300, w: W, h: 240 });
  b.animal('pigeon', 10, { x: 0, y: 290, w: W, h: 250 });
  b.crowd = 1.1;
  return b;
}
