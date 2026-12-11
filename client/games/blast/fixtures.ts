/** Sample TV screens for /preview.html?game=blast (see client/js/preview/fixture.ts). */
import type { Fixtures, PreviewCtx } from '/js/preview/fixture.js';
import {
  buildArena,
  encodeTiles,
  itemCode,
  spawns,
  ARENA_NAMES,
  CRATE,
  F_ALIVE,
  F_BUBBLE,
  F_GHOST,
  F_GIFT,
  F_MOVING,
  FLOOR,
  ITEMS,
  LAYOUTS,
  type ArenaInfo,
  type ArenaTick,
  type BlastHostEvent,
  type BlastHostView,
  type BlastTypes,
  type Layout,
  type PlayerRow,
} from '/shared/games/blast.js';

type Play = Extract<BlastHostView, { screen: 'play' }>;

/** An arena from a fixed seed with a few crates already blown away and items lying around. */
function arena(id: number, layout: Layout, order: string[], over = false): ArenaInfo {
  const m = buildArena(11 + id, layout);
  const { w, h } = LAYOUTS[layout];
  let n = 0;
  for (let i = 0; i < m.tiles.length; i++) {
    if (m.tiles[i] !== CRATE) continue;
    if (n % 5 === 0) m.tiles[i] = FLOOR;
    else if (n % 17 === 0) m.tiles[i] = itemCode(ITEMS[(n / 17) % ITEMS.length]);
    n++;
  }
  const places: Record<string, number> = {};
  if (order.length > 2) places[order[order.length - 1]] = order.length;
  if (over) order.slice(1).forEach((pid, i) => (places[pid] = i + 2));
  return {
    id,
    name: ARENA_NAMES[id],
    layout,
    w,
    h,
    tiles: encodeTiles(m.tiles),
    order,
    places,
    over,
    winners: over ? [order[0]] : [],
    suddenOn: false,
  };
}

function play(ctx: PreviewCtx, arenas: ArenaInfo[], v: Partial<Play> = {}): Play {
  const scores = Object.fromEntries(ctx.players.map((p, i) => [p.id, (i * 7) % 13]));
  return {
    screen: 'play',
    key: 'r2',
    round: 2,
    rounds: 5,
    final: false,
    arenas,
    goAt: ctx.now - 5000,
    endsAt: ctx.now + 95_000,
    suddenAt: ctx.now + 35_000,
    scores,
    teams: [],
    watching: [],
    ...v,
  };
}

/** Everybody near their spawn, one ghost, some bombs and a flame cross. */
function tick(a: ArenaInfo): ArenaTick {
  const sp = spawns(a.layout);
  const p: PlayerRow[] = a.order.map((pid, i) => {
    const [x, y] = sp[i % sp.length];
    const out = a.places[pid] !== undefined && !a.winners.includes(pid);
    const dx = i % 2 ? 0.4 : 0;
    return [
      Math.round((x + dx) * 100),
      y * 100,
      i % 4,
      out ? F_GHOST | F_GIFT : F_ALIVE | (i === 1 ? F_BUBBLE : 0) | (i % 3 === 2 ? F_MOVING : 0),
    ];
  });
  const [x0, y0] = sp[0];
  const cx = Math.floor(a.w / 2) | 1,
    cy = Math.floor(a.h / 2) | 1;
  return {
    a: a.id,
    p,
    b: [
      [1, (x0 + 1) * 100, y0 * 100, 2, 18],
      [2, (cx + 2) * 100, cy * 100, 3, 4],
    ],
    f: [
      [cy * a.w + cx, 4],
      [cy * a.w + cx - 1, 1],
      [cy * a.w + cx + 1, 1],
      [(cy - 1) * a.w + cx, 2],
      [(cy + 1) * a.w + cx, 2],
    ],
    d: [],
  };
}

const ticks = (v: Play): BlastHostEvent[] => [{ e: 'tick', t: v.arenas.map(tick) }];

const pids = (ctx: PreviewCtx) => ctx.players.map((p) => p.id);
const halves = (ctx: PreviewCtx) => {
  const all = pids(ctx);
  return [all.filter((_, i) => i % 2 === 0), all.filter((_, i) => i % 2 === 1)];
};

export const fixtures: Fixtures<BlastTypes> = {
  intro: {
    title: 'Intro (two arenas, ladder, final)',
    players: 12,
    min: 1,
    max: 16,
    view: (ctx) => ({
      screen: 'intro',
      key: 'intro',
      endsAt: ctx.now + 15_000,
      rounds: 5,
      arenas: 2,
      items: [...ITEMS],
      teams: false,
      mix: 'ladder',
      final: true,
      ghosts: true,
    }),
  },
  small: {
    title: 'One small arena (≤ 4 players)',
    players: 4,
    min: 2,
    max: 4,
    view: (ctx) => play(ctx, [arena(0, 'small', pids(ctx))]),
    events: (ctx) => ticks(play(ctx, [arena(0, 'small', pids(ctx))])),
  },
  wide: {
    title: 'One wide arena (5–8 players)',
    players: 8,
    min: 5,
    max: 8,
    view: (ctx) => play(ctx, [arena(0, 'wide', pids(ctx))]),
    events: (ctx) => ticks(play(ctx, [arena(0, 'wide', pids(ctx))])),
    // emotes pop up over the heads (and over a ghost)
    emotes: (ctx) => [
      { pid: ctx.players[0].id, emote: { id: 'e1', type: 'emoji', value: '😂', emotion: null } },
      {
        pid: ctx.players[ctx.players.length - 1].id,
        emote: { id: 'e2', type: 'emoji', value: '😱', emotion: null },
      },
    ],
  },
  two: {
    title: 'Two arenas side by side (9–16 players), sudden death',
    players: 16,
    min: 9,
    max: 16,
    view: (ctx) => {
      const [a, b] = halves(ctx);
      return play(ctx, [arena(0, 'square', a), arena(1, 'square', b)], {
        suddenAt: ctx.now - 2000,
      });
    },
    events: (ctx) => {
      const [a, b] = halves(ctx);
      return ticks(play(ctx, [arena(0, 'square', a), arena(1, 'square', b)]));
    },
  },
  waiting: {
    title: 'Arena A decided, waiting for arena B',
    players: 12,
    min: 9,
    max: 16,
    view: (ctx) => {
      const [a, b] = halves(ctx);
      return play(ctx, [arena(0, 'square', a, true), arena(1, 'square', b)]);
    },
    events: (ctx) => {
      const [a, b] = halves(ctx);
      return ticks(play(ctx, [arena(0, 'square', a, true), arena(1, 'square', b)]));
    },
  },
  break: {
    title: 'Between the rounds: results, ladder, next the final',
    players: 14,
    min: 4,
    max: 16,
    view: (ctx) => {
      const [a, b] = halves(ctx);
      const res = (g: string[], arena: number) =>
        g.map((pid, i) => ({
          pid,
          arena,
          place: i + 1,
          pts: ([5, 3, 2, 1][i] ?? 0) + (i % 3 === 0 ? 1 : 0),
          kills: i % 3 === 0 ? 1 : 0,
        }));
      const results = [...res(a, 0), ...res(b, 1)];
      const totals = Object.fromEntries(pids(ctx).map((pid, i) => [pid, 20 - i]));
      return {
        screen: 'break',
        key: 'b4',
        round: 4,
        rounds: 5,
        endsAt: ctx.now + 9000,
        results,
        totals,
        up: b.slice(0, 2),
        down: a.slice(-2),
        next: 'final',
        finalists: [...a.slice(0, 4), ...b.slice(0, 4)],
        teams: [],
        arenas: 2,
      };
    },
  },
};
