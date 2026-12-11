// Schnappschuss Spektakel: the generic controller (pad messages, tilt maths), the forest (map,
// movement, line of sight, photos), the bots and a game over the network.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanPad,
  packPad,
  padChanged,
  leanOf,
  tiltPitch,
  wrapDeg,
  TILT_MAX,
} from '../shared/controller.ts';
import {
  buildMap,
  collide,
  aimLevel,
  distLevel,
  lens,
  PICKUP_SPOTS,
  STATUS_MS,
  GRENADE_FUSE,
  heightAt,
  lineOfSight,
  photo,
  sight,
  step,
  wrap180,
  BODY,
  EYE,
  FOV_V,
  MANSION,
  MAP_H,
  MAP_W,
  PLAYER_R,
  POINTS,
  SHACKS,
  type Mover,
} from '../shared/games/snapshot.ts';
import snapshotGame from '../server/games/snapshot/index.ts';
import { fly, launch } from '../server/games/snapshot/grenade.ts';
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
  assert.deepEqual(packPad({ x: 0.12345, y: -0.5555, p: 10.3, b: 2 }), {
    x: 0.12,
    y: -0.56,
    p: 10.5,
    b: 2,
  });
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
  const lean = (deg: number, s: number) =>
    leanOf(0, s * g * Math.cos((deg * Math.PI) / 180), s * g * Math.sin((deg * Math.PI) / 180), 0);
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
  const strip = (m: ReturnType<typeof buildMap>) =>
    JSON.stringify({ r: m.rects, c: m.circles, p: m.patches });
  assert.equal(strip(a), strip(b));
  assert.notEqual(strip(a), strip(buildMap(4243)), 'another seed, another forest');
  assert.ok(a.circles.filter((c) => c.kind === 'tree').length > 200, 'a real forest');
  assert.equal(a.rects.filter((r) => r.kind === 'shack').length, SHACKS.length);
  assert.ok(a.rects.some((r) => r.kind === 'mansion' && r.x0 < MANSION.x && r.x1 > MANSION.x));
  assert.ok(a.rects.filter((r) => r.kind === 'hedge').length >= 8);
  assert.ok(a.patches.some((p) => p.kind === 'flowers') && a.patches.some((p) => p.kind === 'veg'));
});

test('snapshot map: the terrain has hills, the mansion stands on a flat plateau', () => {
  let lo = Infinity,
    hi = -Infinity;
  for (let y = 0; y <= MAP_H; y += 2)
    for (let x = 0; x <= MAP_W; x += 2) {
      const h = heightAt(x, y, 7);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  assert.ok(hi - lo > 8, `height range ${lo}…${hi}`);
  const around = [
    [50, 31],
    [70, 31],
    [60, 48],
    [46, 40],
  ].map(([x, y]) => heightAt(x, y, 7));
  assert.ok(Math.max(...around) - Math.min(...around) < 0.05, `plateau ${around}`);
});

test('snapshot map: every spawn is free and every spawn can reach every other', () => {
  for (const seed of [1, 99, 31337]) {
    const m = buildMap(seed);
    const S = 0.5,
      gw = MAP_W / S,
      gh = MAP_H / S;
    const free = (x: number, y: number) => {
      const p = { x, y };
      collide(m, p);
      return Math.hypot(p.x - x, p.y - y) < 1e-6;
    };
    const ok = new Uint8Array(gw * gh);
    for (let y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++) ok[y * gw + x] = free(x * S + S / 2, y * S + S / 2) ? 1 : 0;
    const idx = ([x, y]: [number, number]) => Math.floor(y / S) * gw + Math.floor(x / S);
    const seen = new Uint8Array(gw * gh);
    const st = [idx(m.spawns[0])];
    seen[st[0]] = 1;
    while (st.length) {
      const i = st.pop()!;
      const x = i % gw,
        y = (i / gw) | 0;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx,
          ny = y + dy;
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

const mover = (x: number, y: number, yaw: number, pitch = 0): Mover => ({
  x,
  y,
  yaw,
  pitch,
  moving: false,
});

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

test('snapshot: photos – in the frame, blocked by the mansion, levels for distance and aim, the album', () => {
  const m = buildMap(5);
  const me = mover(52, 31, 0);
  const other = { ...mover(68, 31, 180), pid: 'B' };
  const { caught, kept } = photo(m, me, [other], new Set());
  assert.equal(caught.length, 1);
  assert.ok(kept);
  const c = caught[0];
  assert.equal(c.front, true);
  assert.equal(c.counted, true);
  assert.ok(c.dist >= 1 && c.dist <= 5 && c.aim >= 1 && c.aim <= 5);
  assert.equal(c.pts, POINTS.base + POINTS.level * (c.dist + c.aim));
  // already in the album: on the photo, but it does not count and the photo is discarded
  const again = photo(m, me, [other], new Set(['B']));
  assert.equal(again.caught.length, 1);
  assert.equal(again.caught[0].counted, false);
  assert.equal(again.caught[0].pts, 0);
  assert.equal(again.kept, false);
  // … unless somebody new is on it as well
  const third = { ...mover(66, 31.5, 180), pid: 'C' };
  const group = photo(m, me, [other, third], new Set(['B']));
  assert.ok(group.kept);
  assert.deepEqual(group.caught.map((x) => [x.pid, x.counted]).sort(), [
    ['B', false],
    ['C', true],
  ]);
  // the camera points elsewhere / the target is outside the frame
  assert.equal(photo(m, { ...me, yaw: 90 }, [other], new Set()).caught.length, 0);
  assert.equal(
    photo(m, { ...me, pitch: 30 }, [other], new Set()).caught.length,
    0,
    'camera tilted to the sky',
  );
  // the mansion is in between
  const north = mover(60, 31, 90);
  const south = { ...mover(60, 49, 270), pid: 'C' };
  assert.equal(photo(m, north, [south], new Set()).caught.length, 0);
  // too far without zoom – the zoom reaches further
  const far = { ...mover(2 + 30, 2, 0), pid: 'D' };
  assert.equal(sight(m, mover(2, 2, 0), far), null);
  assert.ok(lens(3).range > 30 && lens(3).fovH < lens(1).fovH);
});

test('snapshot: rating levels – closer and more central is better, zoom brings closer, tiny looks further', () => {
  assert.equal(distLevel(4), 5);
  assert.equal(distLevel(16), 2);
  assert.equal(distLevel(30), 1);
  assert.equal(distLevel(16, 3), 4, 'zoomed in');
  assert.ok(distLevel(8, 1, 0.5) < distLevel(8), 'a tiny player is harder');
  assert.equal(aimLevel(0, 0), 5);
  assert.equal(aimLevel(0.4, 0), 3);
  assert.equal(aimLevel(0.9, 0.5), 1);
  for (let d = 1; d < 40; d++) assert.ok(distLevel(d) >= distLevel(d + 1));
});

test('snapshot: on the slopes the camera must be tilted to get the shot', () => {
  const m = buildMap(11);
  // search for two spots with a free view and a steep angle between them
  let found: { a: Mover; b: Mover & { pid: string }; vert: number } | null = null;
  for (let ay = 2; ay < MAP_H - 2 && !found; ay += 1.5) {
    for (let ax = 2; ax < MAP_W - 2 && !found; ax += 1.5) {
      for (const [dx, dy] of [
        [8, 0],
        [0, 8],
        [-8, 0],
        [0, -8],
        [6, 6],
        [-6, 6],
      ]) {
        const bx = ax + dx,
          by = ay + dy;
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
  assert.equal(
    photo(m, a, [b], new Set()).caught.length,
    0,
    `level camera misses (target at ${vert.toFixed(1)}°)`,
  );
  assert.equal(
    photo(m, { ...a, pitch: vert }, [b], new Set()).caught.length,
    1,
    'tilted camera gets the shot',
  );
  // the viewfinder tells which way to tilt
  const s = sight(m, a, b)!;
  assert.equal(Math.sign(s.vy), Math.sign(vert));
});

test('snapshot bots: they walk, and shoot when somebody is in the middle of the viewfinder', async () => {
  const sent: BotMsg[] = [];
  const brain = createBotBrain({ send: (m) => sent.push(m), speed: 0.1 });
  const view = (data: Msg) =>
    ({ t: 'view', view: { screen: 'game', game: 'snapshot', data } }) as Msg;
  const base = {
    me: 'B0',
    seed: 5,
    order: ['B0', 'X'],
    kept: 0,
    score: 0,
    readyAt: 0,
    cooldown: 5,
    album: [],
    others: ['X'],
    item: 'banana',
    status: null,
    statusUntil: 0,
    pickups: [],
    hazards: [],
  };
  brain.onMessage(
    view({ screen: 'play', key: 'play', endsAt: Date.now() + 60_000, ...base, done: false }),
  );
  await sleep(120);
  assert.ok(
    sent.some((m) => m.a === 'pad'),
    'walks',
  );
  for (let i = 0; i < 20 && !sent.some((m) => m.a === 'shoot'); i++) {
    // X stands right in front of the bot (the bot works out its viewfinder from the positions)
    brain.onMessage({
      t: 'gameEvent',
      game: 'snapshot',
      data: {
        e: 'tick',
        s: [
          [52, 31, 0, 0, 0, 1, 10, 0, 0, 0],
          [60, 31, 180, 0, 0, 1, 10, 0, 0, 0],
        ],
        g: [],
      },
    } as Msg);
    await sleep(30);
  }
  assert.ok(
    sent.some((m) => m.a === 'shoot'),
    'takes the photo',
  );
  brain.onMessage(
    view({
      screen: 'play',
      key: 'done',
      endsAt: Date.now(),
      ...base,
      kept: 1,
      album: ['X'],
      item: null,
      done: true,
    }),
  );
  await sleep(60);
  const n = sent.length;
  await sleep(80);
  assert.equal(sent.length, n, 'stops after the round');
  brain.stop();
});

// ------------------------------------------------------------------ the game rules (fake context, no network)

/* eslint-disable @typescript-eslint/no-explicit-any */
function fakeGame(pids: string[], settings: Record<string, unknown> = {}) {
  const log = {
    host: [] as any[],
    players: new Map<string, any>(),
    hostEvents: [] as any[],
    playerEvents: [] as [string, any][],
    unlocked: [] as [string, string][],
    finished: null as any,
  };
  const ctx: any = {
    gameId: 'snapshot',
    t: (k: string) => k,
    config: {},
    disposed: false,
    participants: () => pids,
    isOnline: () => true,
    onlineParticipants: () => pids,
    profile: () => null,
    host: (d: any) => log.host.push(d),
    player: (pid: string, d: any) => log.players.set(pid, d),
    allPlayers: (fn: (pid: string) => any) => pids.forEach((p) => log.players.set(p, fn(p))),
    hostEvent: (d: any) => log.hostEvents.push(d),
    playerEvent: (pid: string, d: any) => log.playerEvents.push([pid, d]),
    broadcastEvent() {},
    audienceMembers: () => [],
    isAudience: () => false,
    audience() {},
    teams: () => [],
    teamOf: () => null,
    // timers are recorded, never run: the tests drive the game by hand
    timer: () => () => {},
    unlock: (pid: string, id: string) => log.unlocked.push([pid, id]),
    stat() {},
    getStat: () => 0,
    data: () => ({}),
    content: () => ({}),
    save() {},
    saveDrawing: async () => '',
    moderate() {},
    canSpeak: () => false,
    speak: async () => null,
    finish: (r: any) => (log.finished = r),
    dispose() {},
  };
  const g: any = snapshotGame.create(ctx, {
    duration: 60,
    cooldown: 2,
    items: true,
    pickups: ['speed', 'cloak', 'tiny', 'grenade', 'banana', 'claymore'],
    respawn: 30,
    ...settings,
  } as any);
  g.start();
  g.skip(); // intro → play
  const r = (pid: string) => g.runners.get(pid);
  const place = (pid: string, x: number, y: number, yaw = 0) =>
    Object.assign(r(pid), { x, y, yaw, pitch: 0, zoom: 1 });
  return { g, log, r, place };
}

test('snapshot rules: boosts and items – one item in the hand, one status at a time, pickups come back', () => {
  const { g, r, place } = fakeGame(['A', 'B', 'C']);
  assert.equal(g.phase, 'play');
  g.spots.forEach((s: any) => (s.kind = null));
  const at = (i: number) => PICKUP_SPOTS[i];
  g.spots[0].kind = 'speed';
  g.spots[1].kind = 'cloak';
  g.spots[2].kind = 'banana';
  g.spots[3].kind = 'grenade';
  for (const pid of ['B', 'C']) place(pid, 5 + pid.charCodeAt(0), 75);

  place('A', ...at(0));
  g.tick(0.05);
  assert.equal(r('A').status, 'speed');
  assert.equal(g.spots[0].kind, null);
  assert.ok(g.spots[0].respawnAt > Date.now() + 25_000, 'back after the respawn time');
  // a second boost stays on the map while a status is active
  place('A', ...at(1));
  g.tick(0.05);
  assert.equal(r('A').status, 'speed');
  assert.equal(g.spots[1].kind, 'cloak');
  // one item in the hand
  place('A', ...at(2));
  g.tick(0.05);
  assert.equal(r('A').item, 'banana');
  place('A', ...at(3));
  g.tick(0.05);
  assert.equal(r('A').item, 'banana');
  assert.equal(g.spots[3].kind, 'grenade');
  // the status runs out; the pickup comes back
  r('A').statusUntil = Date.now() - 1;
  g.spots[0].respawnAt = 0;
  place('A', 30, 70);
  g.tick(0.05);
  assert.equal(r('A').status, null);
  assert.notEqual(g.spots[0].kind, null);
  // the cloak: invisible for cameras, gone with the own photo
  r('C').status = 'cloak';
  r('C').statusUntil = Date.now() + STATUS_MS.cloak;
  assert.ok(!g.visibleTo(r('A')).some((t: any) => t.pid === 'C'));
  g.shoot('C');
  assert.equal(r('C').status, null, 'taking a photo gives the cloak away');
  // the mushroom makes small
  r('B').status = 'tiny';
  assert.equal(g.visibleTo(r('A')).find((t: any) => t.pid === 'B').scale, 0.5);
  // pickups can be switched off
  const off = fakeGame(['A', 'B'], { items: false });
  assert.ok(off.g.spots.every((s: any) => s.kind === null));
  const some = fakeGame(['A', 'B'], { pickups: ['tiny'] });
  assert.ok(some.g.spots.every((s: any) => s.kind === 'tiny'));
});

test('snapshot rules: bananas make you slip, claymores trap you – no photo while stunned', () => {
  const { g, r, place, log } = fakeGame(['A', 'B']);
  g.spots.forEach((s: any) => (s.kind = null));
  place('A', 20, 70, 0);
  place('B', 100, 10);
  r('A').item = 'banana';
  g.onPlayer('A', { a: 'use' });
  assert.equal(r('A').item, null);
  assert.equal(g.hazards.length, 1);
  const ban = g.hazards[0];
  assert.ok(ban.x < 20, 'dropped behind');
  assert.equal(ban.armed, false);
  g.hazardAt.set(ban.id, 0);
  g.tick(0.05);
  assert.equal(ban.armed, true);
  place('B', ban.x, ban.y);
  g.tick(0.05);
  assert.equal(r('B').status, 'slip');
  assert.equal(g.hazards.length, 0);
  assert.ok(log.hostEvents.some((e) => e.e === 'trip' && e.pid === 'B' && e.kind === 'banana'));
  const n = g.photos.length;
  g.onPlayer('B', { a: 'shoot' });
  assert.equal(g.photos.length, n, 'no photo while lying on the back');
  // a claymore: not for its owner, not for somebody with a status – then 5 s trapped
  r('A').item = 'claymore';
  g.onPlayer('A', { a: 'use' });
  const cl = g.hazards[0];
  g.hazardAt.set(cl.id, 0);
  g.tick(0.05);
  assert.equal(r('A').status, null, 'the owner is safe');
  place('B', cl.x, cl.y);
  g.tick(0.05);
  assert.equal(r('B').status, 'slip', 'still slipping – one status at a time');
  assert.equal(g.hazards.length, 1);
  r('B').status = null;
  g.tick(0.05);
  assert.equal(r('B').status, 'trap');
  assert.ok(r('B').statusUntil - Date.now() > STATUS_MS.trap - 200);
  const x = r('B').x;
  r('B').pad = { x: 1, y: 0, p: 0, b: 0 };
  g.tick(0.05);
  assert.equal(r('B').x, x, 'trapped players do not move');
  r('B').readyAt = 0;
  g.onPlayer('B', { a: 'shoot' });
  assert.equal(g.photos.length, n, 'no photo in the trap');
});

test('snapshot rules: grenades fly, bounce off walls, roofs and the ground, and blow players back to a spawn', () => {
  const m = buildMap(5);
  const house = m.rects
    .filter((b) => b.kind === 'mansion')
    .sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))[0];
  const cy = (house.y0 + house.y1) / 2;
  const cx = (house.x0 + house.x1) / 2;
  // thrown flat against the south wall: bounces back
  const wall: any = {
    id: 1,
    owner: 'A',
    x: cx,
    y: house.y1 + 2,
    z: heightAt(cx, house.y1 + 2, 5) + 1,
    vx: 0,
    vy: -10,
    vz: 0,
    at: 0,
    bounces: 0,
  };
  for (let i = 0; i < 6; i++) fly(m, wall, 0.05);
  assert.ok(wall.vy > 0, `bounced off the wall (vy ${wall.vy})`);
  assert.ok(wall.y > house.y1, 'stayed outside');
  // dropped on the roof: lands on top of it
  const roof: any = {
    id: 2,
    owner: 'A',
    x: cx,
    y: cy,
    z: heightAt(cx, cy, 5) + house.h + 4,
    vx: 0,
    vy: 0,
    vz: 0,
    at: 0,
    bounces: 0,
  };
  for (let i = 0; i < 60; i++) fly(m, roof, 0.05);
  assert.ok(roof.z >= heightAt(cx, cy, 5) + house.h - 0.01, 'rests on the roof');
  assert.ok(roof.bounces > 0);
  // on the ground: bounces, loses energy and comes to rest
  const [sx, sy] = m.spawns[0];
  const ball: any = {
    id: 3,
    owner: 'A',
    x: sx,
    y: sy,
    z: heightAt(sx, sy, 5) + 5,
    vx: 0,
    vy: 0,
    vz: 0,
    at: 0,
    bounces: 0,
  };
  let up = false;
  for (let i = 0; i < 80; i++) {
    fly(m, ball, 0.05);
    if (ball.vz > 0.5) up = true;
  }
  assert.ok(up, 'bounced up');
  assert.ok(Math.abs(ball.z - heightAt(ball.x, ball.y, 5)) < 0.5, 'lies on the ground');
  // a harder throw is faster; tilting up throws higher
  const soft = launch(m, 4, 'A', sx, sy, 0, 0, 0, 0);
  const hard = launch(m, 5, 'A', sx, sy, 0, 0, 1, 0);
  const lob = launch(m, 6, 'A', sx, sy, 0, 30, 1, 0);
  assert.ok(Math.hypot(hard.vx, hard.vy, hard.vz) > Math.hypot(soft.vx, soft.vy, soft.vz));
  assert.ok(lob.vz > hard.vz);
  assert.equal(hard.at, GRENADE_FUSE);

  // in the game: the blast sends everybody near back to a spawn
  const { g, r, place, log } = fakeGame(['A', 'B', 'C']);
  place('A', 20, 70, 0);
  place('B', 40, 52);
  place('C', 41, 52.5);
  r('B').status = 'tiny';
  r('A').item = 'grenade';
  g.onPlayer('A', { a: 'use', power: 0.5 });
  assert.equal(g.grenades.length, 1);
  assert.equal(r('A').item, null);
  const gr = g.grenades[0];
  Object.assign(gr, {
    x: 40.5,
    y: 52.2,
    z: heightAt(40.5, 52.2, g.seed) + 0.2,
    vx: 0,
    vy: 0,
    vz: 0,
    at: Date.now() - 1,
  });
  g.grenadesStep(0.01, Date.now());
  assert.equal(g.grenades.length, 0);
  const boom = log.hostEvents.find((e) => e.e === 'boom');
  assert.deepEqual([...boom.hits].sort(), ['B', 'C']);
  for (const pid of ['B', 'C'])
    assert.ok(
      g.map.spawns.some(([x, y]: number[]) => x === r(pid).x && y === r(pid).y),
      `${pid} respawned at a spawn`,
    );
  assert.equal(r('B').status, null, 'the blast also ends the status');
  assert.ok(log.playerEvents.some(([pid, e]) => pid === 'B' && e.e === 'hit' && e.by === 'A'));
  assert.ok(log.unlocked.some(([pid, id]) => pid === 'A' && id === 'bombardier'));
  assert.equal(r('A').x, 20, 'the thrower was far away');
});

test('snapshot rules: live points, the flash dazzles, discarded repeats, and the slideshow with stop', () => {
  const { g, r, place, log } = fakeGame(['A', 'B', 'C']);
  place('A', 52, 31, 0);
  place('B', 68, 31, 180);
  place('C', 5, 75);
  g.shoot('A');
  const first = g.photos[0];
  assert.ok(first.kept);
  assert.ok(first.pts > 0);
  assert.equal(g.scores.get('A'), first.pts);
  const ev = log.hostEvents.find((e) => e.e === 'photo');
  assert.equal(ev.pts, first.pts, 'the TV shows the points right away');
  assert.equal(log.host.at(-1).scores.A, first.pts);
  // B was photographed: dazzled for 3 s – no walking, no photo
  assert.ok(r('B').dazzledUntil > Date.now() + 2500);
  r('B').readyAt = 0;
  const nPhotos = g.photos.length;
  g.shoot('B');
  assert.equal(g.photos.length, nPhotos, 'no photo while dazzled');
  const bx = r('B').x;
  r('B').pad = { x: -1, y: 0, p: 0, b: 0 };
  g.tick(0.05);
  assert.equal(r('B').x, bx, 'no walking while dazzled');
  assert.equal(g.rows()[g.order.indexOf('B')][9], 1, 'the tick says so');
  r('B').dazzledUntil = Date.now() - 1;
  r('B').pad = { x: 0, y: 0, p: 0, b: 0 };
  g.tick(0.05);
  assert.equal(r('B').dazzledUntil, 0);
  assert.deepEqual(ev.scene.map((s: any) => s[0]).sort(), ['B', 'C']);
  // the same player again: discarded, no points
  r('A').readyAt = 0;
  g.shoot('A');
  assert.equal(g.photos[1].kept, false);
  assert.equal(g.scores.get('A'), first.pts);
  // a miss
  r('C').readyAt = 0;
  g.shoot('C');
  assert.equal(g.photos[2].kept, false);

  // the end: only kept photos, the points count up, "stop" holds the picture
  g.timeUp();
  assert.equal(g.show.length, 1);
  g.skip();
  let tv = log.host.at(-1);
  assert.equal(tv.screen, 'show');
  assert.equal(tv.stage, 'rate');
  assert.equal(tv.totals.A, 0);
  g.onPlayer('B', { a: 'stop' });
  tv = log.host.at(-1);
  assert.equal(tv.paused, 'B');
  assert.equal(g.pending, null, 'the show waits');
  assert.equal(log.players.get('C').paused, 'B');
  g.onPlayer('C', { a: 'stop' });
  tv = log.host.at(-1);
  assert.equal(tv.paused, null);
  assert.equal(tv.stage, 'hold');
  assert.equal(tv.totals.A, first.pts);
  assert.equal(log.players.get('A').pts, first.pts);
  g.skip();
  tv = log.host.at(-1);
  assert.equal(tv.final, true);
  g.skip();
  assert.equal(log.finished.find((x: any) => x.id === 'A').score, first.pts);
  assert.equal(log.finished.find((x: any) => x.id === 'B').score, 0);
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

  test(
    'snapshot: ticks, pads move players, the shutter flashes with a cooldown',
    { timeout: 30_000 },
    async () => {
      const { host, phones } = await setupTable(srv, ['Fee', 'Gus']);
      host.send({
        t: 'start',
        gameId: 'snapshot',
        settings: { duration: 45, cooldown: 2, items: true, pickups: ['banana'], respawn: 30 },
      });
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
      const play = await me.ws.game('play');
      assert.equal(play.me, me.pid);
      assert.equal(play.seed, field.seed);
      const first = await me.ws.event((e) => e.e === 'tick', 3000, 'ticks on the phone');
      const start = first.s[i];
      assert.equal(start.length, 10);
      assert.deepEqual(play.others, [phones[1].pid]);
      assert.equal(play.readyAt, 0);

      // garbage does not break anything; then walk towards the middle with the camera tilted up
      me.ws.send({ t: 'game', a: 'pad', x: 'left', p: 1e9 });
      me.ws.send({ t: 'game', a: 'nonsense' });
      const dx = Math.sign(MAP_W / 2 - start[0]) || 1;
      me.ws.send({ t: 'game', a: 'pad', x: dx, y: 0, p: 12, b: 0 });
      const moved = await me.ws.event(
        (e) => e.e === 'tick' && e.s[i][3] === 12 && Math.abs(e.s[i][0] - start[0]) > 1,
        4000,
        'moved',
      );
      assert.equal(moved.s[i][4], 1, 'walking');
      assert.ok(
        !host.msgs.some((m) => m.t === 'gameEvent' && m.data.e === 'tick'),
        'the TV gets no positions',
      );

      // the shutter: a photo event on the TV, the result on the phone, the flash charges
      me.ws.send({ t: 'game', a: 'shoot' });
      const ph = await host.event((e) => e.e === 'photo', 3000, 'photo');
      assert.equal(ph.pid, me.pid);
      assert.equal(ph.pitch, 12);
      assert.ok(Array.isArray(ph.caught));
      assert.equal(typeof ph.pts, 'number');
      assert.equal(typeof ph.kept, 'boolean');
      assert.ok(Array.isArray(ph.scene));
      await me.ws.event((e) => e.e === 'shot', 3000, 'shot result');
      assert.ok(
        field.pickups.length > 0 &&
          field.pickups.every((p: { kind: string }) => p.kind === 'banana'),
        'only the chosen pickups',
      );
      const charging = await me.ws.game('play', (d) => d.readyAt > Date.now());
      assert.ok(charging.readyAt - Date.now() <= 2000);
      // pressing again while charging does nothing
      me.ws.send({ t: 'game', a: 'shoot' });
      await sleep(500);
      assert.ok(
        !host.msgs.some((m) => m.t === 'gameEvent' && m.data.e === 'photo'),
        'no second photo while charging',
      );
      await sleep(1700);
      me.ws.send({ t: 'game', a: 'shoot' });
      const again = await host.event((e) => e.e === 'photo', 3000, 'second photo');
      assert.equal(again.id, ph.id + 1);

      // "Weiter" does not end the round
      host.send({ t: 'next' });
      await sleep(300);
      const still = await me.ws.event((e) => e.e === 'tick', 2000, 'still ticking');
      assert.ok(still);
      host.send({ t: 'abort' });
      host.close();
      for (const p of phones) p.ws.close();
    },
  );
});
