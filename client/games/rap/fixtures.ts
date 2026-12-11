/** Sample TV screens for /preview.html?game=rap (see client/js/preview/fixture.ts). */
import type { Fixtures, PreviewCtx } from '/js/preview/fixture.js';
import { BAR_MS, type Bar, type RapHostView, type RapTypes } from '/shared/games/rap.js';

type Battle = Extract<RapHostView, { screen: 'battle' }>;
type Result = Extract<RapHostView, { screen: 'result' }>;

const TOPIC = 'Battle im Baumarkt';
const VERSES: [string, string, string][][] = [
  [
    [
      'Ich bin hier der Chef, ich hab den größten ',
      'Hammer',
      'Du stehst nur rum, das ist ein Jammer',
    ],
    ['Und du stehst da rum wie eine kaputte ', 'Feile', 'Ich bin der Boss, du hast nur Langeweile'],
  ],
  [
    [
      'Ich bin hier der Chef, ich hab den größten ',
      'Akkuschrauber',
      'Mein Flow ist sauber, deiner ist ein Zauber… äh',
    ],
    [
      'Und du stehst da rum wie eine kaputte ',
      'Wasserwaage',
      'Du bist so schief, das ist doch keine Frage',
    ],
  ],
  [
    [
      'Ich bin hier der Chef, ich hab den größten ',
      'Dübel',
      'Und wenn ich rappe, wird euch allen übel',
    ],
    [
      'Und du stehst da rum wie eine kaputte ',
      'Orange',
      'Mit der Zeile hab ich mir wohl selbst geschadet, lange',
    ],
  ],
];

function bars(ctx: PreviewCtx, r: number, k: number): Bar[] {
  const n = ctx.players.length;
  return VERSES[r % VERSES.length].map(([pre, word, punch], j) => ({
    pre,
    word,
    post: '',
    wordBy: ctx.players[(r + 1) % Math.min(n, k)].id,
    punch: r === 2 && j === 1 ? null : punch,
    rhymes: !(r === 1 && j === 0) && !(r === 2 && j === 1),
  }));
}

function battleView(ctx: PreviewCtx, k: number, active: number, linesIn = 2.4): Battle {
  const rappers = ctx.players.slice(0, k).map((p) => p.id);
  const lineMs = BAR_MS;
  const at = ctx.now - linesIn * lineMs;
  return {
    screen: 'battle',
    key: `f-${k}-${active}`,
    round: 1,
    rounds: 2,
    battle: 1,
    battles: Math.max(1, Math.floor(ctx.players.length / 2)),
    topic: TOPIC,
    rappers,
    verses: rappers.map((pid, r) => ({ pid, bars: bars(ctx, r, k) })),
    timing: rappers.map((_, r) => ({ at: r === active ? at : ctx.now + 60_000, lineMs, lines: 4 })),
    active,
    fire: rappers.map((_, r) => 3 + r * 4),
    boo: rappers.map((_, r) => r),
  };
}

function result(ctx: PreviewCtx, k: number, sweep: boolean): Result {
  const rappers = ctx.players.slice(0, k).map((p) => p.id);
  const voters = ctx.players.slice(k).map((p) => p.id);
  return {
    screen: 'result',
    key: `r-${k}`,
    round: 1,
    rounds: 2,
    battle: 1,
    battles: 2,
    topic: TOPIC,
    options: rappers.map((pid, id) => {
      const mine = sweep ? (id === 0 ? voters : []) : voters.filter((_, i) => i % k === id);
      const b = bars(ctx, id, k);
      const rh = b.filter((x) => x.rhymes).length;
      return {
        id,
        pid,
        bars: b,
        censored: false,
        voters: mine,
        audience: id ? 0 : 3,
        points: mine.length * 100 + rh * 50 + (id === 0 ? 100 + (sweep ? 200 : 0) : 0),
        rhymes: rh,
        fire: 7 - id * 3,
        boo: id * 2,
      };
    }),
    winner: rappers[0],
    sweep: sweep ? rappers[0] : null,
    forfeit: false,
  };
}

export const fixtures: Fixtures<RapTypes> = {
  intro: {
    title: 'Intro mit Regeln',
    view: (ctx) => ({
      screen: 'intro',
      key: 'intro',
      rounds: 2,
      points: { vote: 100, win: 100, sweep: 200, rhyme: 50 },
      voice: true,
      words: 'self',
      endsAt: ctx.now + 60_000,
    }),
  },
  words: {
    title: 'Reimwörter werden gesucht',
    players: 6,
    view: (ctx) => ({
      screen: 'words',
      key: 'w1',
      round: 1,
      rounds: 2,
      endsAt: ctx.now + 30_000,
      players: ctx.players.map((p) => p.id),
      done: ctx.players.slice(0, 2).map((p) => p.id),
      words: 'self',
    }),
  },
  prep: {
    title: 'Mikrofon-Check (Stimmen werden erzeugt)',
    view: () => ({ screen: 'prep', key: 'p1', round: 1, rounds: 2 }),
  },
  battleIntro: {
    title: 'Battle-Intro: A vs B',
    view: (ctx) => battleView(ctx, 2, -1),
  },
  verse: {
    title: 'Strophe läuft (3. Zeile)',
    view: (ctx) => battleView(ctx, 2, 0),
    events: () => [
      { e: 'react', kind: 'fire', to: 0 },
      { e: 'react', kind: 'fire', to: 0 },
      { e: 'react', kind: 'boo', to: 0 },
    ],
  },
  verseDone: {
    title: 'Strophe komplett (mit Reim-Markern)',
    view: (ctx) => battleView(ctx, 2, 1, 5),
  },
  battle3: {
    title: 'Battle zu dritt, dritte Strophe mit Stottern',
    players: 5,
    min: 3,
    view: (ctx) => battleView(ctx, 3, 2, 5),
  },
  vote: {
    title: 'Abstimmung',
    players: 6,
    view: (ctx) => {
      const k = 2;
      const voters = ctx.players.slice(k).map((p) => p.id);
      return {
        screen: 'vote',
        key: 'v1',
        round: 1,
        rounds: 2,
        battle: 1,
        battles: 3,
        topic: TOPIC,
        endsAt: ctx.now + 20_000,
        options: ctx.players
          .slice(0, k)
          .map((p, id) => ({ id, pid: p.id, bars: bars(ctx, id, k), censored: false })),
        voters,
        done: voters.slice(0, 2),
        audience: 2,
      };
    },
  },
  vote3: {
    title: 'Abstimmung zu dritt',
    players: 3,
    min: 3,
    view: (ctx) => ({
      screen: 'vote',
      key: 'v1',
      round: 1,
      rounds: 2,
      battle: 1,
      battles: 1,
      topic: TOPIC,
      endsAt: ctx.now + 20_000,
      options: ctx.players
        .slice(0, 3)
        .map((p, id) => ({ id, pid: p.id, bars: bars(ctx, id, 3), censored: id === 1 })),
      voters: ctx.players.slice(0, 3).map((p) => p.id),
      done: [],
      audience: 0,
    }),
  },
  result: {
    title: 'Ergebnis',
    players: 6,
    view: (ctx) => result(ctx, 2, false),
  },
  micdrop: {
    title: 'Ergebnis mit MIC DROP',
    players: 6,
    view: (ctx) => result(ctx, 2, true),
  },
  result3: {
    title: 'Ergebnis zu dritt',
    players: 5,
    min: 3,
    view: (ctx) => result(ctx, 3, false),
  },
};
