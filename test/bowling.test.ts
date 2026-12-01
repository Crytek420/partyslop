// Bowling: the swing model (tested with recorded phone data), scoring, the lane physics and a
// game over the network.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadSamples, THROWS } from './fixtures/bowling-imu.ts';
import { SwingTracker, timingClass, motionOk, type ImuSample, type SwingThrow } from '../shared/bowling-swing.ts';
import { scoreCard, scoreNow, splitFrames, isSplit, aimAtPins, clampPos, spinOf, PINS, HEAD_PIN, LANE_HALF, POS_MAX } from '../shared/games/bowling.ts';
import { launchOf, simulate, randomThrow } from '../server/games/bowling/sim.ts';
import { startServer, setupTable } from './helpers.ts';

// ------------------------------------------------------------------ swing model (recorded data)

const SAMPLES = loadSamples();

/** The moment of the fastest forward swing (the bottom of the pendulum) of a recorded throw. */
function bottomOf(th: (typeof THROWS)[number]): number {
  const tr = track(th, th.end);
  let best = tr.hist[0];
  for (const h of tr.hist) if (h.sw > best.sw) best = h;
  return best.t;
}

function track(th: (typeof THROWS)[number], until: number): SwingTracker {
  const tr = new SwingTracker(SAMPLES.filter((s) => s.t <= th.press && s.t > th.press - 200));
  for (const s of SAMPLES) if (s.t > th.press && s.t <= until) tr.push(s);
  return tr;
}

/** Plays a recorded throw: touch at `press`, finger lifted `offset` ms after the bottom of the swing. */
function throwAt(th: (typeof THROWS)[number], offset: number): SwingThrow {
  const rel = bottomOf(th) + offset;
  const tr = track(th, rel);
  tr.release();
  for (const s of SAMPLES) {
    if (s.t <= rel || tr.complete) continue;
    tr.push(s);
  }
  assert.ok(tr.complete, 'recorded the follow-through');
  return tr.result();
}

test('bowling swing: the fixture has gyro and acceleration at ~60 Hz', () => {
  assert.ok(SAMPLES.length > 1000);
  const dt = (SAMPLES[SAMPLES.length - 1].t - SAMPLES[0].t) / (SAMPLES.length - 1);
  assert.ok(dt > 10 && dt < 25, `${dt} ms`);
  assert.ok(motionOk({ samples: 60, interval: dt, gyro: true, accel: true }));
  assert.ok(!motionOk({ samples: 60, interval: dt, gyro: false, accel: true }), 'no gyroscope');
  assert.ok(!motionOk({ samples: 2, interval: dt, gyro: true, accel: true }), 'no data');
  assert.ok(!motionOk({ samples: 60, interval: 200, gyro: true, accel: true }), 'too slow');
});

test('bowling swing: the bottom of every recorded swing is found', () => {
  // seconds_elapsed of the fastest forward swing, read from the raw gyro data
  const expected = [6.70, 11.48, 15.0, 17.77];
  THROWS.forEach((th, i) => assert.ok(Math.abs(bottomOf(th) / 1000 - expected[i]) < 0.06, `${th.name}: ${bottomOf(th)}`));
});

test('bowling swing: the stages while swinging', () => {
  const th = THROWS[0];
  assert.equal(track(th, th.press + 50).stage, 'ready');
  assert.equal(track(th, 6200).stage, 'back');
  assert.equal(track(th, 6600).stage, 'forward');
});

test('bowling swing: a release at the bottom is perfect and strong', () => {
  for (const th of THROWS) {
    const t = throwAt(th, 0);
    assert.equal(timingClass(t.timing), 'perfect', `${th.name}: ${t.timing}`);
    assert.ok(t.backswing > 60, `${th.name}: backswing ${t.backswing}°`);
    assert.ok(t.speed > 3.5 && t.speed <= 9, `${th.name}: ${t.speed} m/s`);
    assert.equal(t.loft, false);
  }
});

test('bowling swing: too early or too late costs power, late lofts the ball', () => {
  for (const th of THROWS) {
    const ok = throwAt(th, 0);
    const early = throwAt(th, -120);
    const late = throwAt(th, 120);
    assert.ok(early.timing < -25, `${th.name} early: ${early.timing}`);
    assert.ok(late.timing > 25, `${th.name} late: ${late.timing}`);
    assert.ok(early.speed < ok.speed * 0.8, `${th.name}: early ${early.speed} vs ${ok.speed}`);
    assert.ok(late.speed < ok.speed * 0.8, `${th.name}: late ${late.speed} vs ${ok.speed}`);
    assert.ok(late.loft, `${th.name}: lofted`);
    assert.ok(['early', 'wayEarly'].includes(timingClass(early.timing)));
  }
});

test('bowling swing: the twist of the wrist becomes spin, straight throws have none', () => {
  const [s1, s2, left, right] = THROWS.map((th) => throwAt(th, 0));
  for (const s of [s1, s2]) assert.ok(Math.abs(s.spin) < 2.5, `straight: ${s.spin}`);
  assert.ok(left.spin < -5, `left: ${left.spin}`);
  assert.ok(right.spin > 5, `right: ${right.spin}`);
});

test('bowling swing: on the lane the twisted throws curve to their side', () => {
  const all = Array(10).fill(true);
  const seeded = () => {
    let s = 7;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
  };
  const xAt = (t: SwingThrow, y: number) => {
    const { sim } = simulate(launchOf(t), all, seeded());
    return sim.frames.find((f) => f[1] >= y)?.[0] ?? NaN;
  };
  const [s1, s2, left, right] = THROWS.map((th) => throwAt(th, 0));
  // the straight ones hit the pins
  for (const s of [s1, s2]) assert.ok(Math.abs(xAt(s, HEAD_PIN - 0.3)) < 0.25, `straight at the pins: ${xAt(s, HEAD_PIN - 0.3)}`);
  // the twisted ones bend: further left / right at the pins than on the way
  assert.ok(xAt(left, HEAD_PIN - 0.3) < xAt(left, 10) - 0.15, 'left hook');
  assert.ok(xAt(right, HEAD_PIN - 0.3) > xAt(right, 10) + 0.15, 'right hook');
  assert.ok(xAt(left, HEAD_PIN - 0.3) < xAt(right, HEAD_PIN - 0.3), 'left ends left of right');
});

test('bowling swing: an upside-down acceleration sign (some browsers) is corrected', () => {
  const th = THROWS[1];
  const flip = (s: ImuSample): ImuSample => ({ ...s, ax: -s.ax, ay: -s.ay, az: -s.az });
  const a = new SwingTracker(SAMPLES.filter((s) => s.t <= th.press && s.t > th.press - 200));
  const b = new SwingTracker(SAMPLES.filter((s) => s.t <= th.press && s.t > th.press - 200).map(flip));
  assert.deepEqual(a.up.map((v) => v.toFixed(3)), b.up.map((v) => v.toFixed(3)));
});

// ------------------------------------------------------------------ scoring

test('bowling scoring: strikes, spares, open frames and the last frame', () => {
  const total = (rolls: number[], frames = 10) => scoreNow(rolls, frames);
  assert.equal(total(Array(12).fill(10)), 300, 'perfect game');
  assert.equal(total(Array(21).fill(5)), 150, 'all spares');
  assert.equal(total(Array(20).fill(0)), 0, 'gutter game');
  assert.equal(total([10, 3, 4]), 24, 'strike then 7');
  assert.equal(total([7, 3, 4, 2]), 20, 'spare then 6');
  assert.equal(total([10, 10, 10], 3), 30, 'three frames, last frame strikes');
  assert.equal(total([9, 0, 9, 1, 10, 10, 10], 3), 9 + 20 + 30);

  const card = scoreCard([10, 7, 3, 9, 0, 0, 10, 10, 2, 8], 5);
  assert.deepEqual(card.map((f) => f.marks), [['X'], ['7', '/'], ['9', '-'], ['-', '/'], ['X', '2', '/']]);
  assert.deepEqual(card.map((f) => f.total), [20, 39, 48, 68, 88]);
  // undecided frames: a strike waits for two more rolls
  const open = scoreCard([10, 4], 10);
  assert.equal(open[0].total, null);
  assert.deepEqual(splitFrames([10, 4, 6, 3], 10), [[10], [4, 6], [3]]);
  assert.deepEqual(splitFrames([3, 7, 10, 10], 2), [[3, 7], [10, 10]]);
});

test('bowling: split detection', () => {
  const standing = (...nums: number[]) => PINS.map((_, i) => nums.includes(i + 1));
  assert.ok(isSplit(standing(7, 10)), '7-10');
  assert.ok(isSplit(standing(4, 6)), '4-6');
  assert.ok(!isSplit(standing(1, 7, 10)), 'head pin standing');
  assert.ok(!isSplit(standing(2, 4)), 'neighbours');
  assert.ok(!isSplit(standing(10)), 'single pin');
});

// ------------------------------------------------------------------ physics

test('bowling physics: a ball into the pocket knocks over most pins, a gutter ball none', () => {
  const all = Array(10).fill(true);
  let pins = 0;
  for (let i = 0; i < 20; i++) pins += simulate({ x: 0.06, speed: 7, angle: 0, hook: 0, loft: false }, all).after.filter((s) => !s).length;
  assert.ok(pins / 20 > 8, `pocket: ${pins / 20}`);
  const g = simulate({ x: 0.4, speed: 6, angle: 2, hook: 0, loft: false }, all);
  assert.ok(g.gutter);
  assert.deepEqual(g.after, all);
  assert.ok(g.sim.gutterAt > 0 && g.sim.hitAt === -1);
  // the ball stays in the gutter
  assert.ok(g.sim.frames.every((f) => f[1] < 1 || Math.abs(f[0]) <= LANE_HALF + 0.3));
});

test('bowling physics: knocked pins stay down, the frames can be replayed', () => {
  const r = simulate({ x: 0, speed: 8, angle: 0, hook: 0, loft: false }, Array(10).fill(true));
  assert.ok(r.hit);
  assert.equal(r.sim.frames[0].length, 2 + 10 * 4);
  const last = r.sim.frames[r.sim.frames.length - 1];
  r.after.forEach((up, i) => {
    if (up) assert.equal(last[2 + i * 4 + 2], 0, `pin ${i + 1} stands`);
  });
  // a second roll with only some pins: knocked pins are not on the deck
  const second = simulate({ x: -0.5, speed: 5, angle: 0, hook: 0, loft: false }, r.after);
  r.after.forEach((up, i) => { if (!up) assert.equal(second.after[i], false); });
  // a few seconds, not a minute of data
  assert.ok(r.sim.frames.length < 25 * 10, `${r.sim.frames.length} frames`);
});

test('bowling: start position (◀ ▶), aiming line and the visual spin', () => {
  assert.equal(clampPos(0.12), 0.1);
  assert.equal(clampPos(9), POS_MAX);
  assert.equal(clampPos(-9), -POS_MAX);
  const straight: SwingThrow = { speed: 5, angle: 0, offset: 0, spin: 0, timing: 0, backswing: 80, loft: false };
  // the start position moves the ball on the foul line, it stays on the lane
  assert.equal(launchOf(straight, 0.3).x, 0.3);
  assert.ok(launchOf(straight, 0.4).x <= LANE_HALF - 0.1);
  // the aiming line: straight = parallel to the lane, a skewed swing points to one side
  assert.deepEqual(aimAtPins(0, 0, 0.2), { x0: 0.2, x1: 0.2 });
  assert.ok(aimAtPins(15, 0).x1 > 0.2, 'right');
  assert.ok(aimAtPins(-15, 0).x1 < -0.2, 'left');
  // no twist → the ball only rolls forward
  assert.equal(spinOf(1.5), 0);
  assert.ok(spinOf(8) > 0 && spinOf(-8) < 0);
});

test('bowling swing: the live direction while swinging (aiming line on the TV)', () => {
  for (const th of THROWS) {
    // during the backswing and the forward swing: a direction within range, every sample
    for (const until of [bottomOf(th) - 400, bottomOf(th) - 150, bottomOf(th)]) {
      const a = track(th, until).liveAim();
      assert.ok(Number.isFinite(a.angle) && Math.abs(a.angle) <= 20, `${th.name}: ${a.angle}`);
      assert.ok(Math.abs(a.offset) <= 0.4);
    }
  }
  // right before the release it agrees with the measured throw
  const th = THROWS[1];
  const live = track(th, bottomOf(th) - 60).liveAim();
  assert.ok(Math.abs(live.angle - throwAt(th, 0).angle) < 8, `${live.angle} vs ${throwAt(th, 0).angle}`);
});

test('bowling physics: bots knock over pins, better bots more', () => {
  const avg = (skill: number) => {
    let s = 0;
    for (let i = 0; i < 120; i++) s += simulate(launchOf(randomThrow(skill)), Array(10).fill(true)).after.filter((x) => !x).length;
    return s / 120;
  };
  const weak = avg(0.1);
  const good = avg(0.9);
  assert.ok(weak > 4, `weak: ${weak}`);
  assert.ok(good > weak, `good ${good} > weak ${weak}`);
});

// ------------------------------------------------------------------ e2e

describe('bowling over the network', () => {
  let srv;
  before(async () => { srv = await startServer(); });
  after(() => srv?.stop());

  test('bowling: PixiJS is served for the TV, nothing else from node_modules', async () => {
    const r = await fetch(`${srv.P}/vendor/pixi.mjs`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') || '', /javascript/);
    assert.ok((await r.text()).length > 100_000);
    assert.equal((await fetch(`${srv.P}/vendor/qrcode.js`)).status, 404);
    assert.equal((await fetch(`${srv.P}/vendor/../package.json`)).status, 404);
  });

  test('bowling: phones report their sensors, the lobby knows what the game needs', async () => {
    const { host, phones } = await setupTable(srv, ['Ada', 'Ben']);
    host.send({ t: 'select', gameId: 'quiz' });
    const room = await host.wait((m) => m.t === 'room');
    assert.deepEqual(room.games.find((g) => g.id === 'bowling').needs, ['motion']);
    assert.deepEqual(room.games.find((g) => g.id === 'quiz').needs, []);
    assert.ok(room.players.every((p) => p.motion === 'unknown'));
    phones[0].ws.send({ t: 'caps', motion: 'ok' });
    phones[1].ws.send({ t: 'caps', motion: 'hacked' });
    phones[1].ws.send({ t: 'caps', motion: 'none' });
    const r2 = await host.wait((m) => m.t === 'room' && m.players.some((p) => p.motion === 'none') && m.players.some((p) => p.motion === 'ok'));
    assert.equal(r2.players.find((p) => p.id === phones[1].pid).motion, 'none');
    host.send({ t: 'select', gameId: 'bowling' });
    const pr = await phones[1].ws.wait((m) => m.t === 'room' && m.selectedGame === 'bowling');
    assert.deepEqual(pr.selectedNeeds, ['motion']);
    for (const ph of phones) ph.ws.close();
    host.close();
  });

  test('bowling: turns, frames, a throw out of turn is ignored, podium with points', { timeout: 60_000 }, async () => {
    const { host, phones, by } = await setupTable(srv, ['Cem', 'Dua']);
    host.send({ t: 'start', gameId: 'bowling', settings: { frames: 2, throwTime: 30 } });
    const intro = await host.game('intro');
    assert.equal(intro.frames, 2);
    assert.equal(intro.order.length, 2);
    host.send({ t: 'next' });
    const lane = await host.game('lane', (d) => !!d.turn);
    const first = by(lane.turn.pid);
    const second = phones.find((p) => p !== first)!;
    assert.equal(lane.turn.frame, 0);
    assert.deepEqual(lane.turn.standing, Array(10).fill(true));
    const aim = await first.ws.game('aim');
    assert.equal(aim.roll, 0);
    await second.ws.game('wait');

    // out of turn and garbage: nothing happens
    second.ws.send({ t: 'game', a: 'throw', swing: randomThrow(1) });
    first.ws.send({ t: 'game', a: 'throw', swing: { speed: 'fast' } });
    // the swing is shown live on the TV
    first.ws.send({ t: 'game', a: 'hold' });
    await host.event((e) => e.e === 'hold' && e.pid === first.pid);
    first.ws.send({ t: 'game', a: 'arm', ang: -42.4, dir: 7.5, off: 0.1 });
    const arm = await host.event((e) => e.e === 'arm');
    assert.equal(arm.ang, -42);
    assert.equal(arm.dir, 7.5);
    assert.equal(arm.off, 0.1);
    // no stepping aside while swinging
    first.ws.send({ t: 'game', a: 'pos', x: 0.3 });
    first.ws.send({ t: 'game', a: 'cancel' });
    await host.event((e) => e.e === 'cancel');
    assert.equal(host.msgs.filter((m) => m.t === 'view' && m.view?.data?.turn?.pos).length, 0);
    // ◀ ▶: the position goes to the TV and the phone, clamped to the approach
    first.ws.send({ t: 'game', a: 'pos', x: 0.3 });
    const moved = await host.game('lane', (d) => d.turn?.pos === 0.3);
    assert.equal(moved.turn.pid, first.pid);
    assert.equal((await first.ws.game('aim', (d) => d.pos === 0.3)).pos, 0.3);
    first.ws.send({ t: 'game', a: 'pos', x: 5 });
    await host.game('lane', (d) => d.turn?.pos === POS_MAX);
    first.ws.send({ t: 'game', a: 'pos', x: 0.25 });
    await host.game('lane', (d) => d.turn?.pos === 0.25);

    // a recorded throw from the fixture
    const t = throwAt(THROWS[1], 0);
    first.ws.send({ t: 'game', a: 'throw', swing: t });
    const rolled = await host.game('lane', (d) => !!d.last);
    assert.equal(rolled.last.pid, first.pid);
    assert.ok(rolled.last.sim.frames.length > 20);
    // the ball starts at the chosen position
    assert.ok(rolled.last.sim.frames[0][0] > 0.2, `start x ${rolled.last.sim.frames[0][0]}`);
    assert.ok(rolled.last.knocked >= 0 && rolled.last.knocked <= 10);
    assert.equal(rolled.cards.find((c) => c.pid === first.pid).rolls.length, 1);
    assert.ok(!rolled.cards.find((c) => c.pid === second.pid).rolls.length, 'the out-of-turn throw was ignored');
    const res = await first.ws.game('rolled');
    assert.equal(res.result.knocked, rolled.last.knocked);
    assert.equal(res.result.sim, undefined, 'phones get no frames');

    // everybody throws whenever it's their turn; the host skips the replays
    for (const ph of phones) {
      ph.ws.ws.on('message', (raw) => {
        const m = JSON.parse(String(raw));
        if (m.t === 'view' && m.view?.data?.screen === 'aim') ph.ws.send({ t: 'game', a: 'throw', swing: randomThrow(0.7) });
      });
    }
    const skipper = setInterval(() => host.send({ t: 'next' }), 150);
    const done = await host.game('lane', (d) => d.done, 40_000, 'game over');
    for (const c of done.cards) {
      assert.ok(c.rolls.length >= 2 && c.rolls.length <= 5, `rolls: ${c.rolls}`);
      assert.equal(c.total, scoreNow(c.rolls, 2));
      assert.ok(c.frames.every((f) => f.total !== null));
    }
    const podium = await host.view('podium', 15_000);
    clearInterval(skipper);
    assert.equal(podium.view.ranking.length, 2);
    assert.ok(podium.view.ranking.every((r) => /Punkte/.test(r.label)));
    host.send({ t: 'lobby' });
    for (const ph of phones) ph.ws.close();
    host.close();
  });

  test('bowling: a player who goes offline gets the ball thrown for them', { timeout: 30_000 }, async () => {
    const { host, phones } = await setupTable(srv, ['Eli']);
    host.send({ t: 'start', gameId: 'bowling', settings: { frames: 1, throwTime: 15 } });
    await host.game('intro');
    host.send({ t: 'next' });
    await host.game('lane', (d) => !!d.turn);
    phones[0].ws.close();
    const rolled = await host.game('lane', (d) => !!d.last, 10_000, 'auto throw');
    assert.equal(rolled.last.info.auto, true);
    host.send({ t: 'abort' });
    host.close();
  });
});
