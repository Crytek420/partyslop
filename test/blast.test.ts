// Bombenstimmung: the arena (map, movement, bombs, flames, items, ghosts, sudden death), the
// game around it (one or two arenas, ladder) and a game over the network with bots.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArena,
  cross,
  decodeTiles,
  encodeTiles,
  isPillarSpot,
  itemCode,
  rng,
  spawns,
  spiral,
  BASIC_KIT,
  BTN_A,
  BTN_B,
  CRATE,
  FLAME_MS,
  FLOOR,
  FUSE_MS,
  LAYOUTS,
  PILLAR,
  SUDDEN_FILL_MS,
  TICK_MS,
  type Kit,
  type Layout,
} from '../shared/games/blast.ts';
import { Arena, type ArenaEvent } from '../server/games/blast/arena.ts';
import { botPad, type BotState } from '../server/games/blast/bot.ts';
import { createBotBrain, type BotMsg } from '../server/botbrain.ts';
import { startServer, setupTable, sleep, type Msg, type TestServer } from './helpers.ts';

const DT = TICK_MS / 1000;

/** An arena without crates (only pillars), players on the given tiles. */
function arena(
  at: [number, number][],
  {
    layout = 'small' as Layout,
    kit = {} as Partial<Kit>,
    items = [] as string[],
    ghosts = true,
    teams = null as (number | null)[] | null,
    endsAt = 1e15,
    suddenAt = 1e15,
  } = {},
) {
  const pids = at.map((_, i) => `p${i}`);
  const a = new Arena({
    id: 0,
    layout,
    seed: 1,
    pids,
    kit: { ...BASIC_KIT, ...kit },
    items: items as never,
    ghosts,
    endsAt,
    suddenAt,
    teamOf: teams ? (pid) => teams[pids.indexOf(pid)] : undefined,
  });
  for (let i = 0; i < a.tiles.length; i++) if (a.tiles[i] === CRATE) a.tiles[i] = FLOOR;
  at.forEach(([x, y], i) => {
    a.players[i].x = x;
    a.players[i].y = y;
  });
  return a;
}

/** Runs the arena for `ms` (from `t0`), collecting the events. */
function run(a: Arena, t0: number, ms: number): { now: number; ev: ArenaEvent[] } {
  const ev: ArenaEvent[] = [];
  let now = t0;
  for (let t = 0; t < ms; t += TICK_MS) {
    now += TICK_MS;
    ev.push(...a.step(DT, now));
  }
  return { now, ev };
}

// ------------------------------------------------------------------ the map

test('blast: arenas are the same for the same seed, pillars where they belong, spawns free', () => {
  for (const layout of Object.keys(LAYOUTS) as Layout[]) {
    const m1 = buildArena(42, layout);
    const m2 = buildArena(42, layout);
    assert.deepEqual(m1.tiles, m2.tiles, `${layout} deterministic`);
    assert.notDeepEqual(buildArena(43, layout).tiles, m1.tiles);
    const { w, h } = LAYOUTS[layout];
    assert.equal(m1.tiles.length, w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        assert.equal(
          m1.tiles[y * w + x] === PILLAR,
          isPillarSpot(x, y, w, h),
          `${layout} ${x},${y}`,
        );
    const crates = m1.tiles.filter((t) => t === CRATE).length;
    assert.ok(crates > w * h * 0.25, `${layout}: plenty of crates (${crates})`);
    for (const [x, y] of spawns(layout)) {
      assert.equal(m1.tiles[y * w + x], FLOOR, `${layout}: spawn ${x},${y} free`);
      // at least one free neighbour to get away from the first bomb
      const free = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].filter(([dx, dy]) => m1.tiles[(y + dy) * w + x + dx] === FLOOR);
      assert.ok(free.length >= 1, `${layout}: room next to ${x},${y}`);
    }
    assert.equal(
      new Set(spawns(layout).map(([x, y]) => `${x},${y}`)).size,
      8,
      'eight different spawns',
    );
  }
  const t = buildArena(7, 'wide').tiles;
  assert.deepEqual(decodeTiles(encodeTiles(t)), t);
});

test('blast: the walls of sudden death cover every free tile once, from the outside in', () => {
  for (const layout of Object.keys(LAYOUTS) as Layout[]) {
    const { w, h } = LAYOUTS[layout];
    const s = spiral(w, h);
    assert.equal(new Set(s).size, s.length, 'no tile twice');
    let free = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!isPillarSpot(x, y, w, h)) free++;
    assert.equal(s.length, free);
    // the first wall is in the corner, the last one in the middle
    assert.equal(s[0], w + 1);
    const last = s[s.length - 1];
    const lx = last % w,
      ly = Math.floor(last / w);
    assert.ok(
      Math.abs(ly - (h - 1) / 2) < 1.5 && lx > 2 && lx < w - 3,
      `${layout}: ends on the middle row (${lx},${ly})`,
    );
  }
});

test('blast: a flame cross stops at pillars, burns the first crate (or all with the drill)', () => {
  const w = 7,
    h = 7;
  const tiles = new Uint8Array(w * h);
  tiles[3 * w + 5] = CRATE;
  tiles[3 * w + 6] = CRATE;
  tiles[1 * w + 3] = PILLAR;
  const stop = (pierce: boolean) => (i: number) =>
    (tiles[i] === PILLAR ? 'stop' : tiles[i] === CRATE ? (pierce ? 'pass' : 'hit') : 'pass') as
      | 'stop'
      | 'hit'
      | 'pass';
  const set = (pierce: boolean) => new Set(cross(w, h, 3, 3, 3, stop(pierce)).map(([i]) => i));
  const c = set(false);
  assert.ok(c.has(3 * w + 3) && c.has(3 * w + 4) && c.has(3 * w + 5));
  assert.ok(!c.has(3 * w + 6), 'stopped by the first crate');
  assert.ok(
    c.has(2 * w + 3) && !c.has(1 * w + 3) && !c.has(0 * w + 3),
    'stopped before the pillar',
  );
  assert.ok(c.has(6 * w + 3), 'down to range 3');
  assert.ok(set(true).has(3 * w + 6), 'the drill goes on');
});

// ------------------------------------------------------------------ moving

test('blast: tile by tile – a nudge walks one tile, turning back, holding goes on, walls stop', () => {
  const a = arena([[1, 1]]);
  const p = a.players[0];
  // a flick shorter than a tick: still one whole tile
  a.pad('p0', 1, 0, 0);
  a.pad('p0', 0, 0, 0);
  run(a, 0, 1000);
  assert.equal(p.x, 2, `one tile (${p.x})`);
  assert.equal(p.y, 1);
  // a nudge right, then left while still more on the old tile: back to x = 2
  a.pad('p0', 1, 0, 0);
  let { now } = run(a, 0, TICK_MS);
  assert.ok(p.x > 2 && p.x < 2.5, `on the way (${p.x})`);
  a.pad('p0', -1, 0, 0);
  a.pad('p0', 0, 0, 0);
  ({ now } = run(a, now, 1000));
  assert.equal(p.x, 2, 'turned back');
  // past the middle, the other way is ignored: it arrives at x = 3 first
  a.pad('p0', 1, 0, 0);
  ({ now } = run(a, now, 200));
  assert.ok(p.x > 2.5 && p.x < 3, `past the middle (${p.x})`);
  a.pad('p0', -1, 0, 0);
  a.pad('p0', 0, 0, 0);
  ({ now } = run(a, now, 1000));
  assert.equal(p.x, 3, 'went on to the next tile');
  // holding: several tiles, always ending in a middle; up is the border
  a.pad('p0', 1, 0, 0);
  ({ now } = run(a, now, 700));
  a.pad('p0', 0, 0, 0);
  ({ now } = run(a, now, 1000));
  assert.ok(p.x >= 5 && Number.isInteger(p.x), `walked on (${p.x})`);
  a.pad('p0', 0, -1, 0);
  ({ now } = run(a, now, 400));
  assert.equal(p.y, 1, 'the border');
  // a diagonal stick in a corridor: right is a pillar, so it goes down the column
  p.x = 1;
  p.y = 2;
  a.pad('p0', 0.8, 0.6, 0);
  ({ now } = run(a, now, 200));
  assert.equal(p.x, 1, 'right is a pillar');
  assert.ok(p.y > 2.3, `went down the column instead (${p.y})`);
});

test('blast: bombs – walk off the own bomb, never back on, it goes off in a cross', () => {
  // r stands two tiles below the bomb, q four tiles to the right
  const a = arena(
    [
      [1, 1],
      [5, 1],
      [1, 3],
    ],
    { kit: { range: 2 } },
  );
  const [p, q, r] = a.players;
  const all: ArenaEvent[] = [];
  let now = 0;
  const go = (ms: number) => {
    const res = run(a, now, ms);
    now = res.now;
    all.push(...res.ev);
  };
  a.pad('p0', 0, 0, BTN_A);
  go(TICK_MS);
  assert.equal(a.bombs.length, 1);
  // a second press with one bomb only: nothing
  a.pad('p0', 0, 0, 0);
  a.pad('p0', 0, 0, BTN_A);
  go(TICK_MS);
  assert.equal(a.bombs.length, 1);
  a.pad('p0', 1, 0, 0);
  go(600);
  assert.ok(p.x > 2.5, 'walked off the bomb');
  a.pad('p0', -1, 0, 0);
  go(600);
  assert.ok(p.x >= 2 && p.x < 2.2, `can't walk back onto it (${p.x})`);
  // out of range: right to x = 5, then down the column
  a.pad('p0', 1, 0, 0);
  go(800);
  a.pad('p0', 0, 1, 0);
  go(600);
  a.pad('p0', 0, 0, 0);
  go(FUSE_MS);
  assert.ok(all.some((e) => e.e === 'boom'));
  assert.ok(p.alive, `p is safe (${p.x},${p.y})`);
  assert.ok(q.alive, 'q at distance 4 is safe');
  assert.ok(!r.alive && r.by === 'p0' && r.how === 'flame', 'r was in the cross');
  assert.equal(p.kills, 1);
  assert.equal(a.flames.size, 0, 'the flames are out again');
});

test('blast: crates burn, leave floor or an item; chains set off each other at once', () => {
  const a = arena(
    [
      [1, 1],
      [9, 9],
    ],
    { kit: { range: 3, bombs: 3 }, items: ['bomb'] },
  );
  a.rnd = () => 0; // every crate drops (the first item)
  const w = a.w;
  a.tiles[1 * w + 4] = CRATE;
  a.bombs.push(
    {
      id: 1,
      owner: 'p1',
      x: 5,
      y: 3,
      range: 2,
      pierce: false,
      explodeAt: 1e12,
      inside: new Set(),
      slide: -1,
    },
    {
      id: 2,
      owner: 'p1',
      x: 5,
      y: 5,
      range: 2,
      pierce: false,
      explodeAt: 1e12,
      inside: new Set(),
      slide: -1,
    },
    {
      id: 3,
      owner: 'p0',
      x: 3,
      y: 3,
      range: 3,
      pierce: false,
      explodeAt: 100,
      inside: new Set(),
      slide: -1,
    },
  );
  const { ev } = run(a, 0, 200);
  assert.equal(a.bombs.length, 0, 'all three went off');
  const chain = ev.find((e) => e.e === 'chain');
  assert.ok(chain && chain.e === 'chain' && chain.pid === 'p0' && chain.n === 3);
  // the crate at (4,1) is not in the cross of (3,3) – it stands
  assert.equal(a.tiles[1 * w + 4], CRATE);
  a.tiles[3 * w + 1] = CRATE;
  a.bombs.push({
    id: 4,
    owner: 'p0',
    x: 3,
    y: 3,
    range: 3,
    pierce: false,
    explodeAt: 300,
    inside: new Set(),
    slide: -1,
  });
  run(a, 200, 150);
  assert.equal(a.tiles[3 * w + 1], CRATE, 'still a crate while it burns');
  run(a, 350, FLAME_MS + 100);
  assert.equal(a.tiles[3 * w + 1], itemCode('bomb'), 'an item where the crate was');
});

test('blast: items – pick up, bubble saves once, boots kick bombs, detonator', () => {
  const a = arena(
    [
      [1, 1],
      [9, 1],
    ],
    { kit: { bombs: 2 } },
  );
  const [p, q] = a.players;
  const w = a.w;
  a.tiles[1 * w + 2] = itemCode('range');
  a.tiles[1 * w + 3] = itemCode('bubble');
  a.tiles[1 * w + 4] = itemCode('boots');
  a.tiles[1 * w + 5] = itemCode('fuse');
  a.pad('p0', 1, 0, 0);
  let { now, ev } = run(a, 0, 1500);
  assert.equal(p.kit.range, 3);
  assert.ok(p.kit.bubble && p.kit.boots && p.kit.fuse);
  assert.equal(ev.filter((e) => e.e === 'pickup').length, 4);
  // the bubble: a bomb next to p pops it, p lives
  a.pad('p0', 0, 0, 0);
  const tx = Math.round(p.x);
  p.x = tx;
  a.bombs.push({
    id: 9,
    owner: 'p1',
    x: tx + 1,
    y: 1,
    range: 1,
    pierce: false,
    explodeAt: now + 10,
    inside: new Set(),
    slide: -1,
  });
  ({ now, ev } = run(a, now, 100));
  assert.ok(p.alive && !p.kit.bubble && p.popped);
  assert.ok(ev.some((e) => e.e === 'pop'));
  ({ now } = run(a, now, FLAME_MS + 100));
  // boots: walk against a bomb → it slides until the next obstacle (q at x = 9)
  q.x = 11;
  a.bombs.push({
    id: 10,
    owner: 'p1',
    x: tx + 1,
    y: 1,
    range: 1,
    pierce: false,
    explodeAt: now + 5000,
    inside: new Set(),
    slide: -1,
  });
  a.pad('p0', 1, 0, 0);
  ({ now } = run(a, now, 800));
  const b = a.bombs.find((x) => x.id === 10)!;
  assert.equal(b.slide, -1);
  assert.equal(b.x, 10, `stopped in front of q (${b.x})`);
  // the detonator: B sets off the own bomb at once
  a.pad('p0', 0, 0, 0);
  p.x = 1;
  p.y = 3;
  a.pad('p0', 0, 0, BTN_A);
  ({ now } = run(a, now, TICK_MS));
  a.pad('p0', 0, 0, 0);
  ({ now } = run(a, now, TICK_MS));
  assert.equal(a.bombs.filter((x) => x.owner === 'p0').length, 1);
  a.pad('p0', 0, 0, BTN_B);
  ({ now, ev } = run(a, now, TICK_MS * 2));
  assert.equal(a.bombs.filter((x) => x.owner === 'p0').length, 0, 'detonated');
  assert.ok(!p.alive, '… on the own head');
  assert.equal(p.by, null);
});

test('blast: ghosts float over everything and drop one gift; the last one standing wins', () => {
  const a = arena(
    [
      [1, 1],
      [9, 1],
      [1, 9],
    ],
    { items: ['range'] },
  );
  const [p, q, r] = a.players;
  const ev: ArenaEvent[] = [];
  a.out(q, 'p0', 'flame', ev);
  assert.ok(q.ghost && !q.alive);
  q.x = 9;
  q.y = 1;
  a.pad('p1', 0, 1, 0);
  run(a, 0, 500);
  assert.ok(q.y > 2.5, 'floats through the pillars');
  a.pad('p1', 0, 0, 0);
  q.x = 9;
  q.y = 3;
  a.pad('p1', 0, 0, BTN_A);
  let { now, ev: ev2 } = run(a, 1000, TICK_MS);
  assert.ok(ev2.some((e) => e.e === 'gift'));
  assert.equal(a.tiles[3 * a.w + 9], itemCode('range'));
  assert.equal(q.gift, false);
  a.out(r, null, 'wall', ev);
  ({ now, ev: ev2 } = run(a, now, TICK_MS));
  assert.ok(a.over);
  assert.deepEqual(a.winners, ['p0']);
  assert.equal(a.places.get('p0'), 1);
  assert.equal(a.places.get('p2'), 2, 'out later → better place');
  assert.equal(a.places.get('p1'), 3);
  assert.ok(p.alive);
});

test('blast: teams win together; time up → the survivors share the win', () => {
  const a = arena(
    [
      [1, 1],
      [9, 1],
      [1, 9],
      [9, 9],
    ],
    { teams: [0, 1, 0, 1] },
  );
  const ev: ArenaEvent[] = [];
  a.out(a.players[1], 'p0', 'flame', ev);
  a.out(a.players[2], 'p0', 'flame', ev);
  assert.equal(a.players[0].kills, 1, 'no point for a teammate');
  run(a, 0, TICK_MS);
  assert.ok(!a.over, 'both teams still in');
  a.out(a.players[3], 'p0', 'flame', ev);
  run(a, 0, TICK_MS);
  assert.ok(a.over);
  assert.deepEqual([...a.winners].sort(), ['p0', 'p2'], 'the whole team wins');

  const b = arena(
    [
      [1, 1],
      [9, 1],
      [1, 9],
    ],
    { endsAt: 1000 },
  );
  b.out(b.players[2], null, 'sleep', []);
  run(b, 900, 200);
  assert.ok(b.over);
  assert.deepEqual(b.winners, ['p0', 'p1']);
  assert.equal(b.places.get('p2'), 3);
});

test('blast: sudden death walls close in and crush whoever stands there', () => {
  const a = arena(
    [
      [1, 1],
      [9, 5],
    ],
    { suddenAt: 0 },
  );
  const { ev } = run(a, 0, 400);
  assert.ok(ev.some((e) => e.e === 'sudden'));
  assert.equal(a.tiles[a.w + 1], PILLAR, 'the first wall is in the corner');
  assert.ok(!a.players[0].alive && a.players[0].how === 'wall');
  assert.ok(a.over && a.winners[0] === 'p1');
  // the whole arena fills in time
  const b = arena([[1, 1]], { suddenAt: 0 });
  b.sudden(SUDDEN_FILL_MS - 1000, []);
  assert.ok(b.wallIdx < b.wall.length);
  b.sudden(SUDDEN_FILL_MS + 1, []);
  assert.equal(b.wallIdx, b.wall.length);
});

test('blast: the bot runs from its own bomb', () => {
  const a = arena([
    [1, 1],
    [9, 9],
  ]);
  const w = a.w;
  a.tiles[1 * w + 4] = CRATE;
  const state = (): BotState => ({
    w: a.w,
    h: a.h,
    tiles: a.tiles,
    order: a.order,
    rows: a.rows(0),
    bombs: a.bombRows(0),
    flames: a.flameRows(),
  });
  let now = 0;
  let bombs = 0;
  const rnd = rng(5);
  for (let i = 0; i < 200 && a.players[0].alive; i++) {
    const pad = botPad(state(), 0, rnd);
    a.pad('p0', pad.x, pad.y, pad.b);
    const r = run(a, now, 99);
    now = r.now;
    bombs += r.ev.filter((e) => e.e === 'boom' && e.owner === 'p0').length;
  }
  assert.ok(bombs >= 2, `the bot laid bombs (${bombs})`);
  assert.ok(a.players[0].alive, 'and survived them');
});

// ------------------------------------------------------------------ over the network

describe('blast over the network', () => {
  let srv: TestServer;
  before(async () => {
    srv = await startServer();
  });
  after(async () => {
    await srv?.stop();
  });

  test('blast: one arena – views, ticks, pads, a bomb', { timeout: 30_000 }, async () => {
    const { host, room, phones } = await setupTable(srv, ['Ada', 'Bo']);
    host.send({
      t: 'start',
      gameId: 'blast',
      settings: {
        rounds: 1,
        roundTime: 90,
        arenas: 'auto',
        mix: 'ladder',
        final: false,
        items: ['bomb'],
        startKit: 'basic',
        ghosts: true,
      },
    });
    const intro = await host.game('intro');
    assert.equal(intro.arenas, 1);
    host.send({ t: 'next' });
    const play = await host.game('play');
    assert.equal(play.arenas.length, 1);
    assert.equal(play.arenas[0].layout, 'small');
    assert.equal(play.arenas[0].tiles.length, play.arenas[0].w * play.arenas[0].h);
    const me = phones[0];
    const pv = await me.ws.game('play');
    assert.equal(pv.me, me.pid);
    assert.equal(pv.arenaName, 'A');
    const tick = await host.event((e: Msg) => e.e === 'tick', 3000, 'ticks on the TV');
    assert.equal(tick.t[0].p.length, 2);
    await me.ws.event((e: Msg) => e.e === 'tick', 3000, 'ticks on the phone');
    // after the countdown: drop a bomb
    await sleep(Math.max(0, pv.goAt - Date.now()) + 100);
    me.ws.send({ t: 'game', a: 'pad', x: 'nonsense', b: 1 });
    me.ws.send({ t: 'game', a: 'pad', x: 0, y: 0, p: 0, b: 0 });
    const withBomb = await host.event(
      (e: Msg) => e.e === 'tick' && e.t[0].b.length === 1,
      3000,
      'a bomb',
    );
    assert.equal(withBomb.t[0].b[0][3], 2, 'range 2');
    // the ping meter: every ping is answered at once
    me.ws.send({ t: 'ping', n: 7 });
    const pong = await me.ws.wait((m: Msg) => m.t === 'pong', 2000, 'pong');
    assert.equal(pong.n, 7);
    // emotes over the heads: one every 5 s per player – the second one right after is dropped
    const emote = room.emotes[0];
    assert.ok(emote, 'the test server has emotes');
    me.ws.send({ t: 'emote', id: emote.id });
    me.ws.send({ t: 'emote', id: emote.id });
    let emotes = 0;
    const count = (raw: Buffer) => {
      if (JSON.parse(String(raw)).t === 'emote') emotes++;
    };
    host.ws.on('message', count);
    await sleep(600);
    host.ws.off('message', count);
    assert.ok(emotes <= 1, `at most one emote got through (${emotes})`);
    host.close();
    for (const p of phones) p.ws.close();
  });

  test(
    'blast: 10 bots play a round in two arenas, the ladder moves them',
    { timeout: 150_000 },
    async () => {
      const names = Array.from({ length: 10 }, (_, i) => `Bot${i}`);
      const { host, phones } = await setupTable(srv, names);
      const brains = phones.map((p) =>
        createBotBrain({ send: (m: BotMsg) => p.ws.send({ t: 'game', ...m }), speed: 0.3 }),
      );
      phones.forEach((p, i) =>
        p.ws.ws.on('message', (d) => brains[i].onMessage(JSON.parse(String(d)))),
      );
      // what happens on the TV (counted on the side: `wait` consumes messages)
      const seen = { boom: 0, out: 0, pickup: 0 };
      host.ws.on('message', (d) => {
        const m = JSON.parse(String(d));
        if (m.t === 'gameEvent' && m.data.e in seen) seen[m.data.e as keyof typeof seen]++;
      });
      host.send({
        t: 'start',
        gameId: 'blast',
        settings: {
          rounds: 2,
          roundTime: 90,
          arenas: 'auto',
          mix: 'ladder',
          final: false,
          items: ['bomb', 'range', 'mystery'],
          startKit: 'loaded',
          ghosts: true,
        },
      });
      const intro = await host.game('intro');
      assert.equal(intro.arenas, 2);
      host.send({ t: 'next' });
      const play = await host.game('play');
      assert.equal(play.arenas.length, 2);
      assert.deepEqual(
        play.arenas.map((a: Msg) => a.order.length),
        [5, 5],
      );
      assert.ok(play.arenas.every((a: Msg) => a.layout === 'square'));
      const brk = await host.game('break', () => true, 110_000);
      assert.equal(brk.results.length, 10);
      assert.ok(seen.boom >= 10, `the bots dropped bombs (${seen.boom} explosions)`);
      assert.ok(seen.out >= 2, `and blew each other up (${seen.out} out)`);
      // every arena has its winner(s) on place 1
      for (const a of [0, 1])
        assert.ok(brk.results.some((r: Msg) => r.arena === a && r.place === 1));
      assert.equal(brk.up.length, 2);
      assert.equal(brk.down.length, 2);
      host.send({ t: 'next' });
      const play2 = await host.game('play', () => true, 10_000);
      assert.equal(play2.round, 2);
      for (const pid of brk.up) assert.ok(play2.arenas[0].order.includes(pid), 'moved up to A');
      for (const pid of brk.down) assert.ok(play2.arenas[1].order.includes(pid), 'moved down to B');
      host.send({ t: 'abort' });
      await sleep(300);
      for (const b of brains) b.stop();
      host.close();
      for (const p of phones) p.ws.close();
    },
  );
});
