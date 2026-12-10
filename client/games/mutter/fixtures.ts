/** Sample TV screens for /preview.html?game=mutter (see client/js/preview/fixture.ts). */
import type { Fixtures, PreviewCtx } from '/js/preview/fixture.js';
import type {
  Fighter,
  MatchView,
  MutterHostView,
  MutterTypes,
  Roast,
  Turn,
} from '/shared/games/mutter.js';

type Battle = Extract<MutterHostView, { screen: 'battle' }>;

const JOKE = 'Deine Mutter ist so alt, ihr erstes Handy war eine Brieftaube mit Klingelton.';

const fighter = (pid: string, o: Partial<Fighter> = {}): Fighter => ({
  pid,
  rounds: 0,
  streak: 0,
  score: 0,
  left: 5,
  ...o,
});

function match(ctx: PreviewCtx, turn: Partial<Turn> | null, o: Partial<MatchView> = {}): Battle {
  const [a, b] = ctx.players;
  return {
    screen: 'battle',
    key: 'm1',
    mode: 'tournament',
    stage: { kind: 'semi', match: 1, matches: 2 },
    a: fighter(a.id, { rounds: 2, streak: 2, score: 14 }),
    b: fighter(b.id, { score: 6, left: 3 }),
    round: 3,
    bestOf: 5,
    suddenDeath: false,
    turn: turn
      ? {
          n: 3,
          pid: a.id,
          target: b.id,
          state: 'deliver',
          endsAt: ctx.now + 600_000,
          text: JOKE,
          freestyle: false,
          deliverAt: ctx.now - 60_000,
          readMs: 4000,
          fire: 0,
          boo: 0,
          roast: null,
          judged: false,
          ...turn,
        }
      : null,
    ...o,
  };
}

const roast = (r: Roast, fire: number, boo: number) => (ctx: PreviewCtx) =>
  match(ctx, { state: 'done', roast: r, fire, boo, endsAt: 0 });

export const fixtures: Fixtures<MutterTypes> = {
  write: {
    title: 'Witze schreiben',
    players: 6,
    view: (ctx) => ({
      screen: 'write',
      key: 'w',
      mode: 'tournament',
      topUp: false,
      endsAt: ctx.now + 120_000,
      players: ctx.players.map((p) => p.id),
      counts: Object.fromEntries(ctx.players.map((p, i) => [p.id, i * 2])),
    }),
  },
  matchup: {
    title: 'Ansage: Halbfinale',
    min: 2,
    view: (ctx) => ({ ...match(ctx, null), screen: 'matchup', endsAt: ctx.now + 6000 }),
  },
  pick: {
    title: 'Battle: Spieler wählt einen Witz',
    min: 2,
    view: (ctx) => match(ctx, { state: 'pick', text: null, endsAt: ctx.now + 20_000 }),
  },
  deliver: {
    title: 'Battle: Witz wird vorgetragen (Wörter ploppen auf)',
    min: 2,
    view: (ctx) => match(ctx, { state: 'deliver', deliverAt: ctx.now - 3000, readMs: 6000 }),
  },
  vote: {
    title: 'Battle: Abstimmung mit Feuer und Tomaten',
    min: 2,
    view: (ctx) => match(ctx, { state: 'vote', endsAt: ctx.now + 4000, fire: 5, boo: 1 }),
    events: () => [
      { e: 'react', kind: 'fire', n: 3 },
      { e: 'react', kind: 'fire', n: 3 },
      { e: 'react', kind: 'boo', n: 3 },
    ],
  },
  roast1: { title: 'Leichter Roast: wütend / cool', min: 2, view: roast(1, 3, 0) },
  roast2: { title: 'Mittlerer Roast: stirbt / cool mit Feuer', min: 2, view: roast(2, 6, 0) },
  roast3: { title: 'Voller Roast: Explosion, Skelett / Super-Aura', min: 2, view: roast(3, 9, 0) },
  flop: { title: 'Flop: mehr Tomaten als Feuer', min: 2, view: roast(-1, 1, 3) },
  freestyle: {
    title: 'Freestyle mit Live-Transkript',
    min: 2,
    view: (ctx) =>
      match(ctx, {
        state: 'freestyle',
        freestyle: true,
        text: 'Deine Mutter ist so langsam, die Schnecke',
        endsAt: ctx.now + 20_000,
      }),
  },
  countdown: {
    title: 'Keine Witze mehr: Freestyle-Countdown',
    min: 2,
    view: (ctx) =>
      match(ctx, { state: 'countdown', text: null, endsAt: ctx.now + 3000 }, { suddenDeath: true }),
  },
  result: {
    title: 'Battle gewonnen',
    min: 2,
    view: (ctx) => {
      const [a, b] = ctx.players;
      return {
        screen: 'matchResult',
        key: 'r',
        mode: 'tournament',
        winner: a.id,
        loser: b.id,
        a: fighter(a.id, { rounds: 2, score: 24 }),
        b: fighter(b.id, { rounds: 1, score: 9 }),
        stage: { kind: 'final', match: 1, matches: 1 },
      };
    },
  },
  bracket: {
    title: 'Turnierbaum (8 Spieler)',
    players: 8,
    min: 8,
    view: (ctx) => {
      const id = (i: number) => ctx.players[i].id;
      return {
        screen: 'bracket',
        key: 'b',
        mode: 'tournament',
        stages: [
          {
            kind: 'quarter',
            matches: [
              { a: id(0), b: id(7), winner: id(0) },
              { a: id(3), b: id(4), winner: id(4) },
              { a: id(2), b: id(5), winner: id(2) },
              { a: id(1), b: id(6), winner: id(1) },
            ],
          },
          {
            kind: 'semi',
            matches: [
              { a: id(0), b: id(4), winner: null },
              { a: id(2), b: id(1), winner: null },
            ],
          },
          { kind: 'final', matches: [{ a: null, b: null, winner: null }] },
        ],
      };
    },
  },
  standings: {
    title: 'Tabelle nach der Qualifikation',
    players: 5,
    view: (ctx) => ({
      screen: 'standings',
      key: 's',
      mode: 'tournament',
      title: 'qualifier',
      last: true,
      standings: ctx.players.map((p, i) => ({ pid: p.id, score: 30 - i * 5, rank: i + 1 })),
    }),
  },
  summary: {
    title: 'Bester und schlimmster Witz',
    min: 2,
    view: (ctx) => ({
      screen: 'summary',
      key: 'x',
      mode: 'quick',
      best: {
        pid: ctx.players[0].id,
        target: ctx.players[1].id,
        text: JOKE,
        freestyle: false,
        net: 11,
      },
      worst: {
        pid: ctx.players[1].id,
        target: ctx.players[0].id,
        text: 'Deine Mutter ist so … äh … nett.',
        freestyle: true,
        net: -3,
      },
    }),
  },
};
