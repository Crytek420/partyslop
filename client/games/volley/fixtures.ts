/** Sample TV screens for /preview.html?game=volley (see client/js/preview/fixture.ts). */
import type { Fixtures, PreviewCtx } from '/js/preview/fixture.js';
import {
  B_HELD,
  C_CPU,
  C_GROUND,
  C_HIT,
  C_SERVE,
  GROUND,
  W,
  type BallRow,
  type CrabRow,
  type Phase,
  type SideInfo,
  type VolleyHostEvent,
  type VolleyHostView,
  type VolleyTypes,
} from '/shared/games/volley.js';

type Play = Extract<VolleyHostView, { screen: 'play' }>;

const TEAMS = [
  { name: 'Team Rot', color: '#ff4057' },
  { name: 'Team Blau', color: '#4a8cff' },
];

/** The players split into two sides (the first half left). */
function sides(ctx: PreviewCtx, score: [number, number] = [0, 0]): SideInfo[] {
  const pids = ctx.players.map((p) => p.id);
  const half = Math.ceil(pids.length / 2);
  return [0, 1].map((side) => ({
    side,
    team: side,
    ...TEAMS[side],
    members: side === 0 ? pids.slice(0, half) : pids.slice(half),
    score: score[side],
  }));
}

function play(ctx: PreviewCtx, v: Partial<Play> = {}, score: [number, number] = [7, 5]): Play {
  const sd = sides(ctx, score);
  const order = [...sd[0].members, ...sd[1].members];
  return {
    screen: 'play',
    key: 'play',
    order,
    sideOf: order.map((pid) => (sd[0].members.includes(pid) ? 0 : 1)),
    sides: sd,
    points: 11,
    touches: true,
    phase: 'rally' as Phase,
    phaseEndsAt: ctx.now,
    server: order[0] ?? null,
    serveSide: 0,
    last: null,
    setPoint: -1,
    winner: null,
    ...v,
  };
}

/** The crabs spread over their halves, one jumping at the ball near the net. */
function tick(
  ctx: PreviewCtx,
  { serve = false, ball = [300, 120] as [number, number], cpu = -1 } = {},
): VolleyHostEvent {
  const sd = sides(ctx);
  const c: CrabRow[] = [];
  for (const s of sd) {
    const n = s.members.length;
    s.members.forEach((_, k) => {
      let x = 48 + ((k + 0.5) * 172) / n;
      if (s.side === 1) x = W - x;
      const jumping = !serve && s.side === 1 && k === n - 1;
      const y = jumping ? GROUND - 60 : GROUND;
      const flags =
        (jumping ? C_HIT : C_GROUND) |
        (serve && s.side === 0 && k === 0 ? C_SERVE : 0) |
        (c.length === cpu ? C_CPU : 0);
      c.push([Math.round(x * 10), y * 10, k % 2 ? 900 : 0, jumping ? -2000 : 0, flags]);
    });
  }
  const b: BallRow = [ball[0] * 10, ball[1] * 10, -2600, -1500, serve ? B_HELD : 0];
  return { e: 'tick', c, b, n: serve ? 0 : 2, s: serve ? -1 : 1 };
}

export const fixtures: Fixtures<VolleyTypes> = {
  intro: {
    title: 'Intro',
    players: 5,
    min: 2,
    max: 8,
    view: (ctx) => ({
      screen: 'intro',
      key: 'intro',
      endsAt: ctx.now + 12_000,
      points: 11,
      touches: true,
      pace: 'normal',
      sides: sides(ctx),
    }),
  },
  duel: {
    title: 'One against one, a rally',
    players: 2,
    min: 2,
    max: 2,
    view: (ctx) => play(ctx),
    events: (ctx) => [tick(ctx)],
  },
  serve: {
    title: 'Serve (3 against 2)',
    players: 5,
    min: 2,
    max: 8,
    view: (ctx) => play(ctx, { phase: 'serve', server: ctx.players[0].id, serveSide: 0 }, [3, 4]),
    events: (ctx) => [tick(ctx, { serve: true, ball: [67, GROUND - 112] })],
  },
  eight: {
    title: 'Four against four, a CPU crab, set ball',
    players: 8,
    min: 4,
    max: 8,
    view: (ctx) => play(ctx, { setPoint: 0 }, [10, 8]),
    events: (ctx) => [tick(ctx, { cpu: 2, ball: [250, 90] })],
    emotes: (ctx) => [
      { pid: ctx.players[1].id, emote: { id: 'e1', type: 'emoji', value: '🦀', emotion: null } },
    ],
  },
  point: {
    title: 'An ace',
    players: 4,
    min: 2,
    max: 8,
    view: (ctx) =>
      play(
        ctx,
        {
          phase: 'point',
          last: { side: 0, reason: 'sand', by: ctx.players[0].id, ace: true },
        },
        [8, 5],
      ),
    events: (ctx) => [
      tick(ctx, { ball: [380, GROUND - 8] }),
      { e: 'sand', x: 380, y: GROUND - 8 },
      { e: 'point', side: 0, reason: 'sand', by: ctx.players[0].id, ace: true, rally: 1 },
    ],
  },
  won: {
    title: 'The set is won',
    players: 6,
    min: 2,
    max: 8,
    view: (ctx) => [play(ctx, {}, [10, 9]), play(ctx, { phase: 'over', winner: 1 }, [10, 12])],
    events: (ctx) => [tick(ctx, { ball: [120, GROUND - 8] })],
  },
};
