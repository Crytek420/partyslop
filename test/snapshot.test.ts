// Schnappschuss Spektakel: the generic controller (pad messages, tilt maths), the forest (map,
// movement, line of sight, photos), the bots and a game over the network.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPad, packPad, padChanged, leanOf, tiltPitch, wrapDeg, TILT_MAX } from '../shared/controller.ts';
import { buildMap, collide, heightAt, lineOfSight, photo, sight, step, wrap180, BODY, EYE, FOV_V, MANSION, MAP_H, MAP_W, PLAYER_R, POINTS, SHACKS, type Mover } from '../shared/games/snapshot.ts';
import { createBotBrain, type BotMsg } from '../server/botbrain.ts';
import { startServer, setupTable, sleep, type Msg, type TestServer } from './helpers.ts';

// ------------------------------------------------------------------ controller

test('controller: pad messages are clamped, rounded and compared', () => {
  assert.equal(cleanPad(null), null);
  assert.equal(cleanPad('x'), null);
  assert.deepEqual(cleanPad({ x: 'a', y: undefined, p: 'z', b: -3 }), { x: 0, y: 0, p: 0, b: 0 });
  // a stick longer than 1 is shortened, the tilt clamped
  const p = cleanPad({ x: 1, y: 1, p: 500, b: 1 })!;
  assert.ok(Math.abs(Math.hypot(p.x, p.y) - 1) < 1e-9);
  assert.equal(p.p, TILT_MAX);
  assert.equal(p.b, 1);
  assert.deepEqual(packPad({ x: 0.12345, y: -0.5555, p: 10.3, b: 2 }), { x: 0.12, y: -0.56, p: 10.5, b: 2 });
  const a = { x: 0, y: 0, p: 0, b: 0 };
  assert.ok(!padChanged(a, { ...a, x: 0.02, p: 0.5 }), 'jitter is not worth a message');
  assert.ok(padChanged(a, { ...a, x: 0.1 }));
  assert.ok(padChanged(a, { ...a, p: 2 }));
  assert.ok(padChanged(a, { ...a, b: 1 }));
});

test('controller: the lean of the phone from gravity, in portrait and landscape', () => {
  const g = 9.81;
  // portrait, upright (gravity along +y), lying flat (along +z)
  assert.ok(Math.abs(leanOf(0, g, 0, 0)) < 1e-9);
  assert.ok(Math.abs(leanOf(0, 0, g, 0) - 90) < 1e-9);
  // landscape (turned left: the right edge of the phone points up)
  assert.ok(Math.abs(leanOf(g, 0, 0, 90)) < 1e-9);
  assert.ok(Math.abs(leanOf(-g, 0, 0, 270)) < 1e-9);
  // leaning back by 30° in landscape
  const r = (30 * Math.PI) / 180;
  assert.ok(Math.abs(leanOf(g * Math.cos(r), 0, g * Math.sin(r), 90) - 30) < 1e-9);
});

test('controller: the pitch is relative to the neutral lean, also with flipped gravity (old iOS)', () => {
  // held at 40°, leaning the top away by 15° → the camera points 15° down
  assert.equal(tiltPitch(55, 40), -15);
  assert.equal(tiltPitch(25, 40), 15);
  assert.equal(tiltPitch(130, 40), -TILT_MAX);
  // the same movement with the sign of gravity flipped: the lean is off by 180°, the pitch is not
  const g = 9.81;
  const lean = (deg: number, s: number) => leanOf(0, s * g * Math.cos((deg * Math.PI) / 180), s * g * Math.sin((deg * Math.PI) / 180), 0);
  for (const s of [1, -1]) {
    const p = tiltPitch(lean(20, s), lean(40, s));
    assert.ok(Math.abs(p - 20) < 1e-9, `sign ${s}: ${p}`);
  }
  assert.equal(wrapDeg(190), -170);
  assert.equal(wrapDeg(-190), 170);
});

// ------------------------------------------------------------------ the forest

test('snapshot map: the same seed builds the same forest, with mansion, shacks and gardens', () => {
  const a = buildMap(4242);
  const b = buildMap(4242);
  const strip = (m: ReturnType<typeof buildMap>) => JSON.stringify({ r: m.rects, c: m.circles, p: m.patches });
  assert.equal(strip(a), strip(b));
  assert.notEqual(strip(a), strip(buildMap(4243)), 'another seed, another forest');
  assert.ok(a.circles.filter((c) => c.kind === 'tree').length > 200, 'a real forest');
  assert.equal(a.rects.filter((r) => r.kind === 'shack').length, SHACKS.length);
  assert.ok(a.rects.some((r) => r.kind === 'mansion' && r.x0 < MANSION.x && r.x1 > MANSION.x));
  assert.ok(a.rects.filter((r) => r.kind === 'hedge').length >= 8);
  assert.ok(a.patches.some((p) => p.kind === 'flowers') && a.patches.some((p) => p.kind === 'veg'));
});

test('snapshot map: the terrain has hills, the mansion stands on a flat plateau', () => {
  let lo = Infinity, hi = -Infinity;
  for (let y = 0; y <= MAP_H; y += 2) for (let x = 0; x <= MAP_W; x += 2) {
    const h = heightAt(x, y, 7);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  assert.ok(hi - lo > 8, `height range ${lo}…${hi}`);
  const around = [[50, 31], [70, 31], [60, 48], [46, 40]].map(([x, y]) => heightAt(x, y, 7));
  assert.ok(Math.max(...around) - Math.min(...around) < 0.05, `plateau ${around}`);
});

test('snapshot map: every spawn is free and every spawn can reach every other', () => {
  for (const seed of [1, 99, 31337]) {
    const m = buildMap(seed);
    const S = 0.5, gw = MAP_W / S, gh = MAP_H / S;
    const free = (x: number, y: number) => {
      const p = { x, y };
      collide(m, p);
      return Math.hypot(p.x - x, p.y - y) < 1e-6;
    };
    const ok = new Uint8Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) ok[y * gw + x] = free(x * S + S / 2, y * S + S / 2) ? 1 : 0;
    const idx = ([x, y]: [number, number]) => Math.floor(y / S) * gw + Math.floor(x / S);
    const seen = new Uint8Array(gw * gh);
    const st = [idx(m.spawns[0])];
    seen[st[0]] = 1;
    while (st.length) {
      const i = st.pop()!;
      const x = i % gw, y = (i / gw) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        const j = ny * gw + nx;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh || seen[j] || !ok[j]) continue;
        seen[j] = 1;
        st.push(j);
      }
    }
    for (const s of m.spawns) {
      assert.ok(free(s[0], s[1]), `seed ${seed}: spawn ${s} is free`);
      assert.ok(seen[idx(s)], `seed ${seed}: spawn ${s} is reachable`);
    }
  }
});

const mover = (x: number, y: number, yaw: number, pitch = 0): Mover => ({ x, y, yaw, pitch, moving: false });

test('snapshot: walking, turning on the spot, walls stop you', () => {
  const m = buildMap(5);
  // north of the mansion on the plateau: walk east for a second
  const a = mover(52, 31, 0);
  for (let i = 0; i < 20; i++) step(m, a, { x: 1, y: 0, p: 5 }, 0.05);
  assert.ok(a.x > 55 && a.x < 58, `walked ${a.x}`);
  assert.equal(a.pitch, 5);
  assert.ok(a.moving);
  // a light push only turns the camera
  const b = mover(52, 31, 0);
  for (let i = 0; i < 20; i++) step(m, b, { x: 0, y: 0.25, p: 0 }, 0.05);
  assert.equal(b.x, 52);
  assert.equal(b.y, 31);
  assert.ok(Math.abs(b.yaw - 90) < 1, `turned to ${b.yaw}`);
  // straight into the mansion: stopped at its wall
  const c = mover(60, 31, 90);
  for (let i = 0; i < 60; i++) step(m, c, { x: 0, y: 1, p: 0 }, 0.05);
  const wall = MANSION.y - MANSION.h / 2;
  assert.ok(Math.abs(c.y - (wall - PLAYER_R)) < 0.01, `stands at ${c.y}`);
  assert.equal(wrap180(370), 10);
});

test('snapshot: photos – in the frame, from the front, blocked by the mansion, the album bonus', () => {
  const m = buildMap(5);
  const me = mover(52, 31, 0);
  const other = { ...mover(68, 31, 180), pid: 'B' };
  const caught = photo(m, me, [other], new Set());
  assert.equal(caught.length, 1);
  assert.equal(caught[0].front, true);
  assert.equal(caught[0].fresh, true);
  assert.equal(caught[0].pts, POINTS.hit + POINTS.front + POINTS.fresh);
  // already in the album, seen from behind
  const away = { ...other, yaw: 0 };
  assert.deepEqual(photo(m, me, [away], new Set(['B'])).map((c) => c.pts), [POINTS.hit]);
  // the camera points elsewhere / the target is outside the frame
  assert.equal(photo(m, { ...me, yaw: 90 }, [other], new Set()).length, 0);
  assert.equal(photo(m, { ...me, pitch: 30 }, [other], new Set()).length, 0, 'camera tilted to the sky');
  // the mansion is in between
  const north = mover(60, 31, 90);
  const south = { ...mover(60, 49, 270), pid: 'C' };
  assert.equal(photo(m, north, [south], new Set()).length, 0);
  // too far
  assert.equal(sight(m, mover(2, 2, 0), { ...mover(2 + 30, 2, 0), pid: 'D' }), null);
});

test('snapshot: on the slopes the camera must be tilted to get the shot', () => {
  const m = buildMap(11);
  // search for two spots with a free view and a steep angle between them
  let found: { a: Mover; b: Mover & { pid: string }; vert: number } | null = null;
  for (let ay = 2; ay < MAP_H - 2 && !found; ay += 1.5) {
    for (let ax = 2; ax < MAP_W - 2 && !found; ax += 1.5) {
      for (const [dx, dy] of [[8, 0], [0, 8], [-8, 0], [0, -8], [6, 6], [-6, 6]]) {
        const bx = ax + dx, by = ay + dy;
        if (bx < 1 || by < 1 || bx > MAP_W - 1 || by > MAP_H - 1) continue;
        const za = heightAt(ax, ay, m.seed) + EYE;
        const zb = heightAt(bx, by, m.seed) + BODY;
        const vert = (Math.atan2(zb - za, Math.hypot(dx, dy)) * 180) / Math.PI;
        if (Math.abs(vert) < FOV_V / 2 + 6 || !lineOfSight(m, ax, ay, za, bx, by, zb)) continue;
        const yaw = (Math.atan2(dy, dx) * 180) / Math.PI;
        found = { a: mover(ax, ay, yaw), b: { ...mover(bx, by, yaw + 180), pid: 'H' }, vert };
        break;
      }
    }
  }
  assert.ok(found, 'the forest has steep views');
  const { a, b, vert } = found;
  assert.equal(photo(m, a, [b], new Set()).length, 0, `level camera misses (target at ${vert.toFixed(1)}°)`);
  assert.equal(photo(m, { ...a, pitch: vert }, [b], new Set()).length, 1, 'tilted camera gets the shot');
  // the viewfinder tells which way to tilt
  const s = sight(m, a, b)!;
  assert.equal(Math.sign(s.vy), Math.sign(vert));
});

test('snapshot bots: they walk, and shoot when somebody is in the middle of the viewfinder', async () => {
  const sent: BotMsg[] = [];
  const brain = createBotBrain({ send: (m) => sent.push(m), speed: 0.1 });
  const view = (data: Msg) => ({ t: 'view', view: { screen: 'game', game: 'snapshot', data } }) as Msg;
  brain.onMessage(view({ screen: 'play', key: 'play', endsAt: Date.now() + 60_000, score: 0, readyAt: 0, cooldown: 5, album: [], others: ['X'], viewfinder: true, done: false, rank: 1 }));
  await sleep(120);
  assert.ok(sent.some((m) => m.a === 'pad'), 'walks');
  for (let i = 0; i < 20 && !sent.some((m) => m.a === 'shoot'); i++) {
    brain.onMessage({ t: 'gameEvent', game: 'snapshot', data: { e: 'vf', v: [['X', 0.05, 0.1, 8, 1]], pitch: 0 } } as Msg);
    await sleep(30);
  }
  assert.ok(sent.some((m) => m.a === 'shoot'), 'takes the photo');
  brain.onMessage(view({ screen: 'play', key: 'done', endsAt: Date.now(), score: 3, readyAt: 0, cooldown: 5, album: ['X'], others: ['X'], viewfinder: true, done: true, rank: 1 }));
  await sleep(60);
  const n = sent.length;
  await sleep(80);
  assert.equal(sent.length, n, 'stops after the round');
  brain.stop();
});

// ------------------------------------------------------------------ over the network

describe('snapshot over the network', () => {
  let srv: TestServer;
  before(async () => {
    srv = await startServer();
  });
  after(async () => {
    await srv?.stop();
  });

  test('snapshot: ticks, pads move players, the shutter flashes with a cooldown', { timeout: 30_000 }, async () => {
    const { host, phones } = await setupTable(srv, ['Fee', 'Gus']);
    host.send({ t: 'start', gameId: 'snapshot', settings: { duration: 45, cooldown: 2, viewfinder: true } });
    const intro = await host.game('intro');
    assert.equal(intro.cooldown, 2);
    await phones[0].ws.game('intro');
    host.send({ t: 'next' });
    const field = await host.game('field');
    assert.equal(field.order.length, 2);
    assert.equal(typeof field.seed, 'number');
    assert.equal(field.done, false);
    const me = phones[0];
    const i = field.order.indexOf(me.pid);
    const start = field.tick[i];
    const play = await me.ws.game('play');
    assert.deepEqual(play.others, [phones[1].pid]);
    assert.equal(play.readyAt, 0);

    // garbage does not break anything; then walk towards the middle with the camera tilted up
    me.ws.send({ t: 'game', a: 'pad', x: 'left', p: 1e9 });
    me.ws.send({ t: 'game', a: 'nonsense' });
    const dx = Math.sign(MAP_W / 2 - start[0]) || 1;
    me.ws.send({ t: 'game', a: 'pad', x: dx, y: 0, p: 12, b: 0 });
    const moved = await host.event((e) => e.e === 'tick' && e.s[i][3] === 12 && Math.abs(e.s[i][0] - start[0]) > 1, 4000, 'moved');
    assert.equal(moved.s[i][4], 1, 'walking');
    await me.ws.event((e) => e.e === 'vf' && e.pitch === 12, 3000, 'viewfinder');

    // the shutter: a photo event on the TV, the result on the phone, the flash charges
    me.ws.send({ t: 'game', a: 'shoot' });
    const ph = await host.event((e) => e.e === 'photo', 3000, 'photo');
    assert.equal(ph.pid, me.pid);
    assert.equal(ph.pitch, 12);
    assert.ok(Array.isArray(ph.caught));
    const shot = await me.ws.event((e) => e.e === 'shot', 3000, 'shot result');
    assert.equal(shot.pts, ph.pts);
    const charging = await me.ws.game('play', (d) => d.readyAt > Date.now());
    assert.ok(charging.readyAt - Date.now() <= 2000);
    // pressing again while charging does nothing
    me.ws.send({ t: 'game', a: 'shoot' });
    await sleep(500);
    assert.ok(!host.msgs.some((m) => m.t === 'gameEvent' && m.data.e === 'photo'), 'no second photo while charging');
    await sleep(1700);
    me.ws.send({ t: 'game', a: 'shoot' });
    const again = await host.event((e) => e.e === 'photo', 3000, 'second photo');
    assert.equal(again.id, ph.id + 1);

    // "Weiter" does not end the round
    host.send({ t: 'next' });
    await sleep(300);
    const still = await host.event((e) => e.e === 'tick', 2000, 'still ticking');
    assert.ok(still);
    host.send({ t: 'abort' });
    host.close();
    for (const p of phones) p.ws.close();
  });
});
