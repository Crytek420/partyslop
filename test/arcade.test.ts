// Arcade minigames: best scores per profile, hidden achievements, profile details.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, setupTable, req, type TestServer } from './helpers.ts';

let srv: TestServer;
before(async () => {
  srv = await startServer();
});
after(() => srv?.stop());

test('arcade: best scores, hidden achievements, profile', async () => {
  const { host, phones } = await setupTable(srv, ['Ari']);
  const { cookie } = phones[0];
  const score = (game: string, n: unknown) =>
    req('POST', `${srv.P}/api/arcade/score`, { cookie, body: { game, score: n } });

  assert.deepEqual((await req('GET', `${srv.P}/api/arcade`, { cookie })).json.best, {
    hoops: 0,
    jump: 0,
    chickens: 0,
  });

  // the hidden achievements show as "???" until they are unlocked
  let det = (await req('GET', `${srv.P}/api/profile/details`, { cookie })).json;
  const hidden = det.achievements.find((a: { key: string }) => a.key === 'arcade:hoops_20');
  assert.equal(hidden.name, '???');
  assert.equal(hidden.secret, true);
  assert.equal(hidden.unlocked, false);

  // bad input
  assert.equal((await score('pong', 3)).status, 404);
  assert.equal((await score('hoops', -1)).status, 400);
  assert.equal((await score('hoops', 2.5)).status, 400);
  assert.equal((await score('hoops', 'viel')).status, 400);
  assert.equal((await score('hoops', 1e9)).status, 400);

  let r = (await score('hoops', 7)).json;
  assert.deepEqual(r, { best: 7, record: true });
  r = (await score('hoops', 3)).json;
  assert.deepEqual(r, { best: 7, record: false }, 'a worse run keeps the record');

  r = (await score('hoops', 20)).json;
  assert.equal(r.record, true);
  assert.equal(r.ach.key, 'arcade:hoops_20');
  assert.equal(r.ach.first, true);
  assert.equal((await score('hoops', 21)).json.ach, undefined, 'only once');

  r = (await score('jump', 1234)).json;
  assert.equal(r.ach.key, 'arcade:jump_1000');
  assert.equal((await score('chickens', 50_000)).status, 400, 'more than a 60-second run can give');
  r = (await score('chickens', 800)).json;
  assert.equal(r.ach.key, 'arcade:chickens_750');
  assert.deepEqual((await req('GET', `${srv.P}/api/arcade`, { cookie })).json.best, {
    hoops: 21,
    jump: 1234,
    chickens: 800,
  });

  // the records are part of the profile, the achievements are revealed
  det = (await req('GET', `${srv.P}/api/profile/details`, { cookie })).json;
  const lines = det.stats.filter((l: { game?: string }) => l.game === 'Arcade');
  assert.deepEqual(
    lines.map((l: { value: number }) => l.value),
    [21, 1234, 800],
  );
  assert.match(lines[0].label, /Korbwurf/);
  const ach = det.achievements.find((a: { key: string }) => a.key === 'arcade:hoops_20');
  assert.equal(ach.unlocked, true);
  assert.equal(ach.name, 'Korbjäger');
  assert.equal(ach.game, 'Arcade');

  host.close();
  for (const p of phones) p.ws.close();
});
