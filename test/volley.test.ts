// Krabbenvolley: the ball physics (walls, net, shells), the world (walking, jumping, the net in
// the way, touches, serves), the crab brain playing whole sets, and a game over the network with
// uneven teams and with bots.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  hitShell,
  moveBall,
  predictBall,
  sideRange,
  BALL_R,
  BOUNCE_MIN,
  CRAB_GRAV,
  CRAB_R,
  GROUND,
  JUMP_V,
  NET_HALF,
  NET_TOP,
  NET_X,
  SERVE_HOLD_MS,
  TICK_MS,
  TOUCH_MAX,
  W,
  type Ball,
} from '../shared/games/volley.ts';
import { World, formation, type WorldEvent } from '../server/games/volley/world.ts';
import { aiInput, newMem } from '../server/games/volley/ai.ts';
import { createBotBrain, type BotMsg } from '../server/botbrain.ts';
import { startServer, setupTable, sleep, type Msg, type TestServer } from './helpers.ts';

const DT = TICK_MS / 1000;

function run(w: World, ms: number, each?: (w: World) => void): WorldEvent[] {
  const ev: WorldEvent[] = [];
  for (let t = 0; t < ms; t += TICK_MS) {
    each?.(w);
    ev.push(...w.step(DT));
  }
  return ev;
}

/** A world with one crab on each side (or the given sides), no serve pending. */
function world(sides = [0, 1], touchRule = true) {
  const w = new World({ pids: sides.map((_, i) => `p${i}`), sides, touchRule });
  w.serve(0);
  return w;
}

describe('volley: the ball', () => {
  test('the side walls bounce it back', () => {
    const b: Ball = { x: 20, y: 60, vx: -400, vy: 0 };
    for (let k = 0; k < 20; k++) moveBall(b, 1 / 120);
    assert.ok(b.vx > 0, 'flies right again');
    assert.ok(b.x >= BALL_R);
  });

  test('the net stops a low ball, a high one flies over', () => {
    const low: Ball = { x: NET_X - 40, y: GROUND - 30, vx: 300, vy: -60 };
    let hit = false;
    for (let k = 0; k < 60; k++) if (moveBall(low, 1 / 120) === 'net') hit = true;
    assert.ok(hit, 'bounced off the net');
    assert.ok(low.x < NET_X - NET_HALF, `stays on its side (${low.x})`);
    const high: Ball = { x: NET_X - 40, y: NET_TOP - 40, vx: 300, vy: 0 };
    for (let k = 0; k < 60; k++) moveBall(high, 1 / 120);
    assert.ok(high.x > NET_X + 40, `over the net (${high.x})`);
  });

  test('a shell sends a falling ball back up, fast enough', () => {
    const b: Ball = { x: 100, y: GROUND - CRAB_R - BALL_R + 2, vx: 0, vy: 200 };
    const p = hitShell(b, 100, GROUND, 0, 0, true);
    assert.ok(p >= BOUNCE_MIN * 0.9, `power ${p}`);
    assert.ok(b.vy < -BOUNCE_MIN * 0.7, `up (${b.vy})`);
    // a ball touching the shell off-centre goes to that side
    const s: Ball = { x: 110, y: GROUND - CRAB_R - 2, vx: 0, vy: 200 };
    hitShell(s, 100, GROUND, 0, 0, true);
    assert.ok(s.vx > 50, `sideways (${s.vx})`);
    // no contact: nothing happens
    const far: Ball = { x: 200, y: 50, vx: 1, vy: 1 };
    assert.equal(hitShell(far, 100, GROUND, 0, 0, true), 0);
    assert.deepEqual(far, { x: 200, y: 50, vx: 1, vy: 1 });
  });

  test('predictBall finds where it comes down', () => {
    const b: Ball = { x: 100, y: 100, vx: 50, vy: 0 };
    const at = predictBall(b, GROUND - BALL_R);
    assert.ok(at && at.x > 100 && at.x < 200, JSON.stringify(at));
    assert.equal(b.x, 100, 'the ball itself did not move');
  });
});

describe('volley: the world', () => {
  test('walking, and the net is in the way', () => {
    const w = world();
    const c = w.crabs[0];
    c.x = 100;
    w.input(0, 1, false);
    run(w, 500);
    assert.ok(c.x > 170, `walked (${c.x})`);
    run(w, 2000);
    assert.equal(c.x, sideRange(0)[1], 'stops at the net');
    assert.ok(c.x + CRAB_R <= NET_X - NET_HALF + 0.01);
    w.input(0, -1, false);
    run(w, 3000);
    assert.equal(c.x, sideRange(0)[0], 'and at the wall');
  });

  test('jumping: as high as the physics say, less when let go early, a press just before landing counts', () => {
    const w = world();
    const c = w.crabs[0];
    let top = GROUND;
    const ev = run(w, 50, () => w.input(0, 0, true));
    assert.ok(ev.some((e) => e.e === 'jump'));
    run(w, 900, () => (top = Math.min(top, c.y)));
    const full = GROUND - top;
    const expect = (JUMP_V * JUMP_V) / (2 * CRAB_GRAV);
    assert.ok(Math.abs(full - expect) < 8, `full jump ${full} ≈ ${expect}`);
    assert.ok(c.grounded);
    // a short tap
    w.input(0, 0, false);
    run(w, 100);
    top = GROUND;
    run(w, 60, () => w.input(0, 0, true));
    run(w, 900, () => {
      w.input(0, 0, false);
      top = Math.min(top, c.y);
    });
    assert.ok(GROUND - top < full * 0.75, `short jump ${GROUND - top} < ${full}`);
  });

  test('the serve: the ball waits over the server, then falls and lands', () => {
    const w = world();
    assert.ok(w.held);
    const x = w.ball.x;
    run(w, SERVE_HOLD_MS - 100);
    assert.ok(w.held, 'still waiting');
    assert.equal(w.ball.x, x);
    // the server walks away: the ball falls into the sand on its side
    w.crabs[0].x = 200;
    const ev = run(w, 2000);
    const sand = ev.find((e) => e.e === 'sand');
    assert.ok(sand && sand.e === 'sand' && sand.side === 0, 'landed left');
    assert.ok(w.dead);
    assert.equal(
      ev.filter((e) => e.e === 'sand').length,
      1,
      'a dead ball rolling out does not score again',
    );
  });

  test('touches: four of one team is a fault – the same crab bouncing it counts once per touch', () => {
    const w = world([0, 0, 1]);
    w.held = false;
    const ev: WorldEvent[] = [];
    const bump = (i: number) => {
      const c = w.crabs[i];
      w.ball = { x: c.x + 2, y: c.y - CRAB_R - BALL_R + 3, vx: 0, vy: 100 };
      ev.push(...w.step(DT));
      w.clock += 500; // the next touch is a new one
    };
    bump(0);
    bump(1);
    bump(0);
    assert.equal(w.touches, 3);
    assert.equal(w.touchSide, 0);
    assert.ok(!ev.some((e) => e.e === 'fault'));
    bump(1);
    assert.ok(
      ev.some((e) => e.e === 'fault' && e.side === 0),
      'the fourth touch',
    );
    // without the rule: no fault
    const free = world([0, 1], false);
    free.held = false;
    const ev2: WorldEvent[] = [];
    for (let k = 0; k < 5; k++) {
      const c = free.crabs[0];
      free.ball = { x: c.x + 2, y: c.y - CRAB_R - BALL_R + 3, vx: 0, vy: 100 };
      ev2.push(...free.step(DT));
      free.clock += 500;
    }
    assert.ok(!ev2.some((e) => e.e === 'fault'));
    assert.equal(TOUCH_MAX, 3);
  });

  test('over the net, the other team has the ball', () => {
    const w = world();
    w.held = false;
    w.touchSide = 0;
    w.touches = 2;
    w.ball = { x: NET_X - 20, y: NET_TOP - 40, vx: 300, vy: 0 };
    run(w, 300);
    assert.equal(w.touchSide, -1);
    assert.equal(w.touches, 0);
    assert.equal(w.crossings, 1);
  });

  test('formation: everybody on their side, the server at the back', () => {
    for (const n of [1, 2, 3, 4])
      for (const side of [0, 1])
        for (const serving of [false, true]) {
          const xs = formation(side, n, serving);
          const [lo, hi] = sideRange(side);
          for (const x of xs) assert.ok(x >= lo && x <= hi, `${n} ${side} ${serving}: ${x}`);
        }
    const [server] = formation(0, 3, true);
    assert.ok(server < 80);
    assert.ok(formation(1, 3, true)[0] > W - 80);
  });
});

describe('volley: the crab brain', () => {
  for (const [nl, nr] of [
    [1, 1],
    [2, 1],
    [3, 3],
  ])
    test(`${nl} against ${nr}: real rallies, everything stays on the court`, () => {
      const sides = [...Array(nl).fill(0), ...Array(nr).fill(1)];
      const w = world(sides);
      const mems = sides.map(() => newMem());
      let seed = 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const crossings: number[] = [];
      const wins = [0, 0];
      let server = 0;
      let lastSide = 0;
      for (let point = 0; point < 40; point++) {
        w.serve(server);
        lastSide = w.ball.x < NET_X ? 0 : 1;
        let done = false;
        for (let t = 0; t < 40_000 && !done; t += TICK_MS) {
          const st = {
            crabs: w.crabs,
            ball: w.ball,
            held: w.held,
            dead: w.dead,
            touchSide: w.touchSide,
            touches: w.touches,
            touchRule: true,
            server: w.held ? w.server : -1,
          };
          w.crabs.forEach((_, i) => {
            const inp = aiInput(st, i, 0.7, mems[i], w.clock, rnd);
            w.input(i, inp.x, !!inp.j);
          });
          for (const e of w.step(DT)) {
            if (e.e !== 'sand' && e.e !== 'fault') continue;
            const winner = 1 - e.side;
            wins[winner]++;
            crossings.push(w.crossings);
            done = true;
            const team = w.team(winner);
            if (w.crabs[server].side !== winner) server = team[point % team.length];
          }
          assert.ok(Number.isFinite(w.ball.x) && Number.isFinite(w.ball.y), 'no NaN');
          assert.ok(w.ball.x >= BALL_R - 0.01 && w.ball.x <= W - BALL_R + 0.01, 'inside the walls');
          const side = w.ball.x < NET_X ? 0 : 1;
          if (side !== lastSide && w.ball.y > NET_TOP)
            assert.fail(`under the net (${w.ball.x}, ${w.ball.y})`);
          lastSide = side;
          for (const c of w.crabs) {
            const [lo, hi] = sideRange(c.side);
            assert.ok(c.x >= lo - 0.01 && c.x <= hi + 0.01, 'crab on its side');
            assert.ok(c.y <= GROUND + 0.01);
          }
        }
        w.kill();
      }
      const avg = crossings.reduce((a, b) => a + b, 0) / Math.max(1, crossings.length);
      assert.ok(crossings.length >= 30, `points were decided (${crossings.length})`);
      assert.ok(avg >= 2, `the ball goes back and forth (${avg.toFixed(1)} times per point)`);
      assert.ok(wins[0] > 0 && wins[1] > 0, `both sides score (${wins})`);
    });
});

describe('volley over the network', () => {
  let srv: TestServer;
  before(async () => {
    srv = await startServer();
  });
  after(async () => {
    await srv?.stop();
  });

  test(
    'volley: 2 against 1, views, ticks, the stick walks, the button jumps',
    { timeout: 30_000 },
    async () => {
      const { host, phones } = await setupTable(srv, ['Ada', 'Bo', 'Cy']);
      host.send({
        t: 'start',
        gameId: 'volley',
        settings: { points: 5, touches: true, pace: 'normal' },
      });
      const intro = await host.game('intro');
      assert.equal(intro.points, 5);
      assert.deepEqual(intro.sides.map((s: Msg) => s.members.length).sort(), [1, 2]);
      host.send({ t: 'next' });
      const play = await host.game('play');
      assert.equal(play.order.length, 3);
      const left = play.sideOf.filter((s: number) => s === 0).length;
      assert.deepEqual([left, 3 - left].sort(), [1, 2], 'two against one');
      const me = phones[0];
      const pv = await me.ws.game('play');
      assert.equal(pv.me, me.pid);
      assert.equal(pv.points, 5);
      const i = play.order.indexOf(me.pid);
      const t0 = await host.event((e: Msg) => e.e === 'tick', 3000, 'ticks on the TV');
      const x0 = t0.c[i][0];
      // after the countdown: walk towards the net and jump
      await sleep(Math.max(0, pv.phaseEndsAt - Date.now()) + 150);
      const dir = play.sideOf[i] === 0 ? 1 : -1;
      me.ws.send({ t: 'game', a: 'in', x: 'nonsense', j: 0 });
      me.ws.send({ t: 'game', a: 'in', x: dir, j: 1 });
      await host.event((e: Msg) => e.e === 'jump' && e.i === i, 3000, 'a jump');
      const moved = await host.event(
        (e: Msg) => e.e === 'tick' && (e.c[i][0] - x0) * dir > 200,
        3000,
        'walked 20 px',
      );
      assert.ok(moved);
      await me.ws.event(
        (e: Msg) => e.e === 'tick' && Array.isArray(e.c),
        3000,
        'ticks on the phone',
      );
      me.ws.send({ t: 'game', a: 'in', x: 0, j: 0 });
      host.send({ t: 'abort' });
      await sleep(200);
      host.close();
      for (const p of phones) p.ws.close();
    },
  );

  test(
    'volley: four bots play, points are scored and the serve goes on',
    { timeout: 90_000 },
    async () => {
      const { host, phones } = await setupTable(srv, ['Bot0', 'Bot1', 'Bot2', 'Bot3']);
      const brains = phones.map((p) =>
        createBotBrain({ send: (m: BotMsg) => p.ws.send({ t: 'game', ...m }), speed: 0.3 }),
      );
      phones.forEach((p, i) =>
        p.ws.ws.on('message', (d) => brains[i].onMessage(JSON.parse(String(d)))),
      );
      const seen = { touch: 0, point: 0, serve: 0 };
      host.ws.on('message', (d) => {
        const m = JSON.parse(String(d));
        if (m.t === 'gameEvent' && m.data.e in seen) seen[m.data.e as keyof typeof seen]++;
      });
      host.send({
        t: 'start',
        gameId: 'volley',
        settings: { points: 3, touches: true, pace: 'turbo' },
      });
      await host.game('intro');
      host.send({ t: 'next' });
      await host.game('play', (d: Msg) => d.sides.some((s: Msg) => s.score >= 2), 80_000);
      assert.ok(seen.touch > 4, `the bots hit the ball (${seen.touch})`);
      assert.ok(seen.point >= 2, `points (${seen.point})`);
      assert.ok(seen.serve >= 2, `serves (${seen.serve})`);
      host.send({ t: 'abort' });
      await sleep(300);
      for (const b of brains) b.stop();
      host.close();
      for (const p of phones) p.ws.close();
    },
  );
});
