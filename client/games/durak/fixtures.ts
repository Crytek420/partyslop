/** Sample TV screens for /preview.html?game=durak (see client/js/preview/fixture.ts). */
import type { Fixtures, PreviewCtx } from '/js/preview/fixture.js';
import type { DurakHostView, DurakSeat, DurakTypes, TablePair } from '/shared/games/durak.js';

type Table = Extract<DurakHostView, { screen: 'table' }>;

/** Seats for every player: the first attacks, the second defends; `f` changes single seats. */
function seats(
  ctx: PreviewCtx,
  f: (s: DurakSeat, i: number) => Partial<DurakSeat> = () => ({}),
): DurakSeat[] {
  return ctx.players.map((p, i) => {
    const s: DurakSeat = {
      pid: p.id,
      n: 6,
      role: i === 0 ? 'attacker' : i === 1 ? 'defender' : null,
      passed: false,
      out: null,
      online: true,
    };
    return { ...s, ...f(s, i) };
  });
}

/** A table view with sensible defaults (player 1 attacks player 2). */
function table(ctx: PreviewCtx, v: Partial<Table>): Table {
  const [a, d] = ctx.players;
  return {
    screen: 'table',
    key: 'preview',
    seats: seats(ctx),
    table: [],
    trumpCard: '9D',
    trump: 'D',
    deck: 14,
    discard: 8,
    attacker: a.id,
    defender: d.id,
    taking: false,
    limit: 6,
    bout: 4,
    cheating: false,
    schieben: true,
    endsAt: ctx.now + 20000,
    closing: false,
    log: [],
    ...v,
  };
}

const pairs = (ctx: PreviewCtx, list: [string, string | null][]): TablePair[] =>
  list.map(([a, d]) => ({ a, d, by: ctx.players[0].id }));

export const fixtures: Fixtures<DurakTypes> = {
  intro: {
    title: 'rules with Schieben and cheating',
    players: 4,
    min: 2,
    max: 6,
    view: (ctx) => ({
      screen: 'intro',
      key: 'preview',
      endsAt: ctx.now + 14000,
      cheating: true,
      schieben: true,
      trumpCard: '9D',
      players: ctx.players.length,
    }),
  },
  defend: {
    title: 'a bout in progress – one card beaten, two open',
    players: 4,
    min: 2,
    max: 6,
    view: (ctx) =>
      table(ctx, {
        table: pairs(ctx, [
          ['10D', '13D'],
          ['10S', '12H'],
          ['12S', null],
        ]),
        seats: seats(ctx, (s, i) =>
          i === 0
            ? { n: 4 }
            : i === 1
              ? { n: 4 }
              : i === 2
                ? { n: 9, passed: true }
                : i === 3
                  ? { n: 0, out: 1 }
                  : {},
        ),
        log: [{ e: 'attack', pid: ctx.players[0].id, cards: ['10D'] }],
      }),
  },
  taking: {
    title: 'the defender takes – sad face, no sound',
    players: 5,
    min: 2,
    max: 6,
    view: (ctx) =>
      table(ctx, {
        table: pairs(ctx, [
          ['7C', '9C'],
          ['7H', null],
          ['9S', null],
        ]),
        taking: true,
        log: [{ e: 'take', pid: ctx.players[1].id }],
      }),
  },
  transfer: {
    title: 'Schieben: player 2 pushes the 7s on to player 3',
    players: 4,
    min: 3,
    max: 6,
    view: (ctx) => {
      const [, b, c] = ctx.players;
      return table(ctx, {
        table: [
          { a: '7H', d: null, by: ctx.players[0].id },
          { a: '7S', d: null, by: b.id },
        ],
        attacker: b.id,
        defender: c.id,
        seats: seats(ctx, (s, i) => ({
          role: i === 1 ? 'attacker' : i === 2 ? 'defender' : null,
          n: i === 1 ? 5 : 6,
        })),
        log: [{ e: 'transfer', pid: b.id, card: '7S', to: c.id }],
      });
    },
    events: (ctx) => [{ e: 'transfer', pid: ctx.players[1].id, card: '7S', to: ctx.players[2].id }],
  },
  end: {
    title: 'the Dummkopf with the clown hat',
    players: 4,
    min: 2,
    max: 6,
    view: (ctx) => ({
      screen: 'end',
      key: 'preview',
      durak: ctx.players[2].id,
      ranking: ctx.players.map((p, i) => ({
        pid: p.id,
        rank: i === 2 ? ctx.players.length : i < 2 ? i + 1 : i,
      })),
      hand: ['6C', '11H', '14S'],
    }),
  },
};
