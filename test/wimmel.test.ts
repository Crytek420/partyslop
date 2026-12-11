import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, setupTable, schemaOf } from './helpers.ts';
import { generateScene, hitsWanted, MAP_IDS, SCENE_W, SCENE_H } from '../shared/wimmel/scene.ts';
import { personSprite, signature, FOOT_X, FOOT_Y } from '../shared/wimmel/people.ts';
import {
  findPoints,
  MAX_POINTS,
  MIN_POINTS,
  FIRST_BONUS,
  MAX_MISSES,
  FREEZE_MS,
  HIT_MARGIN,
} from '../shared/games/wimmel.ts';
import wimmel from '../server/games/wimmel/index.ts';

test('wimmel scenes: deterministic, one wanted person, never covered', () => {
  for (const map of MAP_IDS) {
    for (const difficulty of ['easy', 'hard'] as const) {
      const a = generateScene(map, 1234, difficulty);
      const b = generateScene(map, 1234, difficulty);
      assert.deepEqual(a.wanted, b.wanted, `${map}: same seed, same wanted person`);
      assert.ok(
        Buffer.from(a.raster.data).equals(Buffer.from(b.raster.data)),
        `${map}: same seed, same picture`,
      );
      assert.ok(
        a.people > (difficulty === 'easy' ? 60 : 150),
        `${map} ${difficulty}: crowded (${a.people})`,
      );
      const w = a.wanted;
      assert.ok(
        w.box.x >= 0 &&
          w.box.y >= 0 &&
          w.box.x + w.box.w <= SCENE_W &&
          w.box.y + w.box.h <= SCENE_H,
        `${map}: inside the picture`,
      );
      // the standing/plain poses are drawn untouched: every opaque sprite pixel is in the picture
      if (
        [
          'stand',
          'walk',
          'wave',
          'cheer',
          'dance',
          'disco',
          'hips',
          'point',
          'phone',
          'jump',
        ].includes(w.pose)
      ) {
        const s = personSprite(w.look, w.pose);
        let checked = 0;
        for (let y = 0; y < s.h - 1; y++)
          for (let x = 0; x < s.w; x++) {
            const i = (y * s.w + x) * 4;
            if (s.data[i + 3] < 255) continue;
            const sx = w.flip ? s.w - 1 - x : x;
            const px = w.x - FOOT_X + sx;
            const py = w.y - FOOT_Y + y;
            const j = (py * SCENE_W + px) * 4;
            assert.deepEqual(
              [...a.raster.data.subarray(j, j + 3)],
              [...s.data.subarray(i, i + 3)],
              `${map}: wanted pixel (${x},${y}) covered`,
            );
            checked++;
          }
        assert.ok(checked > 40);
      }
    }
  }
  // different seeds → different places and people
  const s1 = generateScene('village', 1);
  const s2 = generateScene('village', 2);
  assert.notDeepEqual(
    [s1.wanted.x, s1.wanted.y, signature(s1.wanted.look, 'stand')],
    [s2.wanted.x, s2.wanted.y, signature(s2.wanted.look, 'stand')],
  );
});

test('wimmel: hit test and points', () => {
  const w = { box: { x: 100, y: 200, w: 9, h: 20 } };
  assert.ok(hitsWanted(w, 104, 210));
  assert.ok(hitsWanted(w, 100 - HIT_MARGIN, 200 - HIT_MARGIN), 'a thumb may be a little off');
  assert.ok(!hitsWanted(w, 100 - HIT_MARGIN - 1, 210));
  assert.ok(!hitsWanted(w, 104, 221 + HIT_MARGIN));
  assert.equal(findPoints(0, 60_000), MAX_POINTS);
  assert.equal(findPoints(60_000, 60_000), MIN_POINTS);
  assert.equal(findPoints(99_000, 60_000), MIN_POINTS);
  assert.ok(findPoints(10_000, 60_000) > findPoints(20_000, 60_000));
});

function fakeGame(pids: string[]) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wimmel-'));
  const log = {
    host: [] as any[],
    players: new Map<string, any>(),
    events: [] as any[],
    unlocked: [] as [string, string][],
    finished: null as any,
  };
  const ctx: any = {
    gameId: 'wimmel',
    t: (k: string) => k,
    config: { dataDir },
    disposed: false,
    participants: () => pids,
    isOnline: () => true,
    onlineParticipants: () => pids,
    profile: () => null,
    host: (d: any) => log.host.push(d),
    player: (pid: string, d: any) => log.players.set(pid, d),
    allPlayers: (fn: (pid: string) => any) => pids.forEach((p) => log.players.set(p, fn(p))),
    hostEvent: (d: any) => log.events.push(d),
    playerEvent() {},
    broadcastEvent() {},
    audienceMembers: () => [],
    isAudience: () => false,
    audience() {},
    teams: () => [],
    teamOf: () => null,
    timer: () => () => {}, // recorded, never run: the test drives the game
    unlock: (pid: string, id: string) => log.unlocked.push([pid, id]),
    stat() {},
    getStat: () => 0,
    data: () => ({}),
    content: () => ({}),
    save() {},
    moderate() {},
    canSpeak: () => false,
    speak: async () => null,
    finish: (r: any) => (log.finished = r),
    dispose() {},
  };
  const g: any = wimmel.create(ctx, {
    rounds: 2,
    searchTime: 60,
    difficulty: 'easy',
    maps: ['farm'],
    hints: true,
  } as any);
  return { g, log, dataDir };
}

test('wimmel rules: lock in, misses freeze, out after three, first bonus', async () => {
  const { g, log, dataDir } = fakeGame(['A', 'B', 'C']);
  try {
    g.start();
    await g.wanted();
    assert.equal(log.host.at(-1).screen, 'wanted');
    const png = path.join(dataDir, 'cache', 'wimmel', path.basename(g.info.url));
    assert.ok(fs.existsSync(png), 'picture written');
    g.search();
    const b = g.scene.wanted.box;
    const hit = { a: 'lock', x: (b.x + b.w / 2) / SCENE_W, y: (b.y + b.h / 2) / SCENE_H };
    const miss = { a: 'lock', x: ((b.x + 200) / SCENE_W) % 1, y: 0.02 };

    g.onPlayer('B', miss);
    let vb = log.players.get('B');
    assert.equal(vb.misses.length, 1);
    assert.ok(vb.frozenUntil >= Date.now() + FREEZE_MS[0] - 100, 'frozen after a miss');
    g.onPlayer('B', hit); // ignored while frozen
    assert.equal(log.players.get('B').found, null);

    g.onPlayer('A', { a: 'lock', x: 3, y: 0.5 }); // invalid: ignored
    assert.equal(log.players.get('A').misses.length, 0);
    g.onPlayer('A', hit);
    const fa = log.players.get('A').found;
    assert.ok(fa && fa.place === 1 && fa.points > MAX_POINTS, 'first finder gets the bonus');
    assert.ok(fa.points <= MAX_POINTS + FIRST_BONUS);
    g.onPlayer('A', hit); // once found, done
    assert.equal(g.found.length, 1);

    // C misses three times (the freeze is skipped by hand) → out
    for (let i = 0; i < MAX_MISSES; i++) {
      g.searchers.get('C').frozenUntil = 0;
      g.onPlayer('C', miss);
    }
    assert.equal(log.players.get('C').out, true);
    assert.deepEqual(log.host.at(-1).out, ['C']);

    g.searchers.get('B').frozenUntil = 0;
    g.onPlayer('B', hit);
    const fb = log.players.get('B').found;
    assert.ok(fb.place === 2 && fb.points <= MAX_POINTS, 'no bonus for the second');
    assert.deepEqual(
      log.events.filter((e) => e.e === 'found').map((e) => e.pid),
      ['A', 'B'],
    );

    g.giveHint(g.round, 0.2);
    // everybody done → reveal comes by timer; call it
    g.reveal();
    const rv = log.host.at(-1);
    assert.equal(rv.screen, 'reveal');
    assert.deepEqual(
      rv.results.map((r: any) => r.pid),
      ['A', 'B', 'C'],
    );
    assert.equal(rv.results[2].points, 0);
    assert.ok(log.unlocked.some(([p, id]) => p === 'C' && id === 'blind'));
    assert.ok(log.unlocked.some(([p, id]) => p === 'A' && id === 'eagle'));
    assert.ok(g.hint, 'hint given');
    const hx = g.hint.x,
      hy = g.hint.y;
    const aspect = SCENE_W / SCENE_H;
    assert.ok(
      Math.hypot(hx - (b.x + b.w / 2) / SCENE_W, (hy - (b.y + b.h / 2) / SCENE_H) / aspect) <=
        g.hint.r,
      'the person is inside the hint circle',
    );
  } finally {
    g.dispose?.();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

let srv: any;
before(async () => {
  srv = await startServer();
});
after(() => srv?.stop());

test('wimmel: game over the wire, picture served as PNG', { timeout: 30_000 }, async () => {
  const { host, phones } = await setupTable(srv, ['Wa', 'Wb']);
  const schema = await schemaOf(host, 'wimmel');
  assert.ok(schema.find((f: any) => f.key === 'maps').options.length >= 8);
  host.send({
    t: 'start',
    gameId: 'wimmel',
    settings: { rounds: 1, searchTime: 20, difficulty: 'easy', maps: ['beach'], hints: false },
  });
  await host.game('intro');
  host.send({ t: 'next' });
  const w = await host.game('wanted', () => true, 10_000);
  assert.ok(w.look && w.map === 'beach');
  host.send({ t: 'next' });
  const s = await host.game('search', () => true, 10_000);
  assert.equal(JSON.stringify(s).includes('"box"'), false, 'the target never reaches the clients');
  const img = await fetch(`${srv.P}${s.scene.url}`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  const buf = Buffer.from(await img.arrayBuffer());
  assert.equal(buf.readUInt32BE(16), SCENE_W);
  assert.equal(buf.readUInt32BE(20), SCENE_H);
  // both lock in somewhere wrong three times is slow (freezes) – one wrong, then the reveal by "next"
  phones[0].ws.send({ t: 'game', a: 'lock', x: 0.01, y: 0.01 });
  host.send({ t: 'next' });
  const rv = await host.game('reveal', () => true, 5000);
  assert.ok(rv.target.w > 0 && rv.target.h > 0);
  assert.equal(rv.results.length, 2);
  host.send({ t: 'abort' });
  for (const ph of phones) ph.ws.close();
  host.close();
});
