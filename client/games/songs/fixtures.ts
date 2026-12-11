/** Sample TV screens for /preview.html?game=songs (see client/js/preview/fixture.ts). */
import type { Fixtures, PreviewCtx } from '/js/preview/fixture.js';
import type { SongHostView, SongPlayerInfo, SongTypes } from '/shared/games/songs.js';

type Reveal = Extract<SongHostView, { screen: 'reveal' }>;

const base = { mode: 'timeline' as const, round: 4, rounds: 10, target: 8 };
const LIST = { title: 'Welthits', icon: '🌍' };

function players(ctx: PreviewCtx, done: (i: number) => boolean): SongPlayerInfo[] {
  return ctx.players.map((p, i) => ({
    pid: p.id,
    cards: 3 + ((i * 2) % 5),
    timeline: [],
    tokens: (i + 2) % 4,
    points: 0,
    answered: done(i),
    named: i === 1,
    result: null,
  }));
}

/** The reveal: every other player right, the first one (top row) too. */
function reveal(ctx: PreviewCtx, winners = false): Reveal {
  return {
    ...base,
    screen: 'reveal',
    key: 'reveal-4',
    list: LIST,
    song: { key: 'x', artist: 'OutKast', title: 'Hey Ya!', year: 2003 },
    winners: winners ? [ctx.players[0].id] : [],
    players: players(ctx, () => true).map((p, i) => ({
      ...p,
      cards: winners && i === 0 ? base.target : p.cards,
      result: {
        correct: i % 2 === 0,
        points: 0,
        token: i === 0,
        named: i === 0 ? { title: true, artist: true, typedTitle: '', typedArtist: '' } : null,
        bought: false,
        slot: 1,
        between: i % 2 === 0 ? [1998, null] : [1984, 1987],
      },
    })),
  };
}

export const fixtures: Fixtures<SongTypes> = {
  intro: {
    title: 'Rules (timeline mode)',
    view: (ctx) => ({ ...base, round: 0, screen: 'intro', key: 'intro', endsAt: ctx.now + 14_000 }),
  },
  listen: {
    title: 'A song plays (no source in the preview), two have placed it',
    view: (ctx) => ({
      ...base,
      screen: 'listen',
      key: 'listen-4',
      list: LIST,
      source: null,
      startAt: null,
      clip: 30,
      endsAt: ctx.now + 22_000,
      players: players(ctx, (i) => i < 2),
    }),
  },
  reveal: { title: 'Reveal: who was right', players: 3, view: (ctx) => reveal(ctx) },
  winner: {
    title: 'Reveal with a winner',
    players: 5,
    view: (ctx) => reveal(ctx, true),
  },
};
