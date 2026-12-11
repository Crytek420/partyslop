/** Sample TV screens for /preview.html?game=horde (see client/js/preview/fixture.ts). */
import type { Fixtures, PreviewCtx } from '/js/preview/fixture.js';
import {
  buildMap,
  encodeTiles,
  maxHpOf,
  weaponsAt,
  xpFor,
  P_ALIVE,
  P_DOWN,
  P_MOVING,
  P_SHOT,
  Z_MOVING,
  Z_WINDUP,
  ZOMBIES,
  WEAPONS,
  type HordeHostEvent,
  type HordeHostView,
  type HordeTick,
  type HordeTypes,
  type MapId,
  type Phase,
  type PlayerRow,
  type ZombieRow,
} from '/shared/games/horde.js';

type Play = Extract<HordeHostView, { screen: 'play' }>;

const pids = (ctx: PreviewCtx) => ctx.players.map((p) => p.id);

function play(ctx: PreviewCtx, map: MapId, v: Partial<Play> = {}): Play {
  const m = buildMap(map);
  const order = pids(ctx);
  return {
    screen: 'play',
    key: 'play',
    map,
    w: m.w,
    h: m.h,
    tiles: encodeTiles(m.tiles),
    order,
    heroes: order.map((pid, i) => {
      const level = 1 + ((i * 3) % 8);
      return {
        pid,
        level,
        xp: Math.floor(xpFor(level) * ((i % 3) / 3)),
        kills: 4 + i * 5,
        score: 120 + i * 85,
        weapons: weaponsAt(level),
      };
    }),
    wave: 4,
    waves: 10,
    phase: 'fight' as Phase,
    phaseEndsAt: ctx.now,
    left: 23,
    boss: false,
    result: null,
    ...v,
  };
}

/** The players around the middle, shooting; zombies coming from the gates. */
function tick(ctx: PreviewCtx, map: MapId, { boss = false, down = -1 } = {}): HordeTick {
  const m = buildMap(map);
  const n = ctx.players.length;
  const [sx, sy] = m.spawns[0];
  const p: PlayerRow[] = ctx.players.map((_, i) => {
    const a = (i / Math.max(1, n)) * Math.PI * 2;
    const x = sx + 0.5 + Math.cos(a) * 1.6,
      y = sy + 0.5 + Math.sin(a) * 1.2;
    const level = 1 + ((i * 3) % 8);
    const isDown = i === down;
    return [
      Math.round(x * 100),
      Math.round(y * 100),
      Math.round((a / (Math.PI * 2)) * 64) % 64,
      isDown ? P_DOWN : P_ALIVE | (i % 2 ? P_MOVING : 0) | (i % 3 === 0 ? P_SHOT : 0),
      isDown ? 0 : maxHpOf(level) - i * 17,
      maxHpOf(level),
      WEAPONS.indexOf(weaponsAt(level).at(-1)!),
      isDown ? 60 : 0,
    ];
  });
  const z: ZombieRow[] = [];
  let id = 1;
  m.gates.forEach(([gx, gy], gi) => {
    for (let k = 0; k < 3; k++) {
      const dx = gx === 0 ? 1 : gx === m.w - 1 ? -1 : 0,
        dy = gy === 0 ? 1 : gy === m.h - 1 ? -1 : 0;
      const x = gx + 0.5 + dx * (1 + k * 1.3) + (k % 2 ? 0.4 : -0.3),
        y = gy + 0.5 + dy * (1 + k * 1.3);
      const kind = (gi + k) % 5 === 4 ? 2 : (gi + k) % 3 === 2 ? 1 : 0;
      z.push([id++, Math.round(x * 100), Math.round(y * 100), kind, Z_MOVING, 100 - k * 20]);
    }
  });
  if (boss)
    z.push([
      id++,
      Math.round((m.w / 2 + 6) * 100),
      Math.round((m.h / 2 - 0.5) * 100),
      ZOMBIES.indexOf('boss'),
      Z_WINDUP,
      64,
    ]);
  const b = p
    .filter((r) => r[3] & P_SHOT)
    .map(
      (r, i) =>
        [
          100 + i,
          r[0] + Math.round(Math.cos((r[2] / 64) * Math.PI * 2) * 180),
          r[1] + Math.round(Math.sin((r[2] / 64) * Math.PI * 2) * 180),
          r[2],
          r[6],
        ] as [number, number, number, number, number],
    );
  return {
    p,
    z,
    b,
    k: [
      [900, (sx + 3) * 100 + 50, (sy + 2) * 100 + 50, 0],
      [901, (sx - 3) * 100 + 50, (sy - 1) * 100 + 50, 1],
    ],
  };
}

const ticks = (
  ctx: PreviewCtx,
  map: MapId,
  o: { boss?: boolean; down?: number } = {},
): HordeHostEvent[] => [{ e: 'tick', ...tick(ctx, map, o) }];

export const fixtures: Fixtures<HordeTypes> = {
  intro: {
    title: 'Intro',
    players: 4,
    min: 1,
    max: 8,
    view: (ctx) => ({
      screen: 'intro',
      key: 'intro',
      endsAt: ctx.now + 12_000,
      waves: 10,
      map: 'halle',
      difficulty: 'normal',
    }),
  },
  solo: {
    title: 'One player (Lagerhalle)',
    players: 1,
    min: 1,
    max: 1,
    view: (ctx) => play(ctx, 'halle', { wave: 1, left: 7 }),
    events: (ctx) => ticks(ctx, 'halle'),
  },
  four: {
    title: 'Four players, one down (Kreuzung)',
    players: 4,
    min: 2,
    max: 8,
    view: (ctx) => play(ctx, 'kreuzung'),
    events: (ctx) => ticks(ctx, 'kreuzung', { down: 1 }),
    emotes: (ctx) => [
      { pid: ctx.players[0].id, emote: { id: 'e1', type: 'emoji', value: '😱', emotion: null } },
    ],
  },
  boss: {
    title: 'Boss wave (Labor), eight players',
    players: 8,
    min: 1,
    max: 8,
    view: (ctx) => play(ctx, 'labor', { wave: 5, boss: true, left: 12 }),
    events: (ctx) => ticks(ctx, 'labor', { boss: true }),
  },
  break: {
    title: 'Between two waves',
    players: 3,
    min: 1,
    max: 8,
    view: (ctx) =>
      play(ctx, 'halle', { phase: 'break', phaseEndsAt: ctx.now + 5000, left: 0, wave: 3 }),
    events: (ctx) => ticks(ctx, 'halle'),
  },
  lost: {
    title: 'Overrun',
    players: 4,
    min: 1,
    max: 8,
    view: (ctx) => play(ctx, 'kreuzung', { phase: 'over', result: 'lost', wave: 7 }),
    events: (ctx) => ticks(ctx, 'kreuzung'),
  },
};
