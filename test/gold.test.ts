// Gold (prize pool by place), achievement items and the retroactive grant of achievements.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { payouts, GOLD_PER_PLAYER } from '../server/gold.ts';
import {
  startServer,
  setupTable,
  Client,
  req,
  newDevice,
  schemaOf,
  openHost,
  type TestServer,
} from './helpers.ts';

const servers: TestServer[] = [];
after(() => Promise.all(servers.map((s) => s.stop())));

test('prize pool: grows with the players, split by place, the last one gets something too', () => {
  assert.equal(payouts([{ id: 'a', rank: 1 }]).size, 0, 'no gold alone');
  const four = payouts([1, 2, 3, 4].map((rank) => ({ id: `p${rank}`, rank })));
  assert.deepEqual([...four.values()], [36, 29, 21, 14]);
  const two = payouts([
    { id: 'a', rank: 1 },
    { id: 'b', rank: 2 },
  ]);
  assert.deepEqual([...two.values()], [30, 20]);
  // more players → bigger pool, winner gets more
  const eight = payouts([1, 2, 3, 4, 5, 6, 7, 8].map((rank) => ({ id: `p${rank}`, rank })));
  assert.ok([...eight.values()].reduce((a, b) => a + b, 0) >= 8 * GOLD_PER_PLAYER - 4);
  assert.ok(eight.get('p1')! > four.get('p1')!);
  assert.ok(eight.get('p8')! > 0);
  // ties share a place
  const tie = payouts([
    { id: 'a', rank: 1 },
    { id: 'b', rank: 1 },
    { id: 'c', rank: 3 },
  ]);
  assert.equal(tie.get('a'), tie.get('b'));
  assert.ok(tie.get('c')! < tie.get('a')!);
});

test('a finished game pays out gold (from 2 players)', { timeout: 60_000 }, async () => {
  const srv = await startServer();
  servers.push(srv);
  const { host, phones } = await setupTable(srv, ['Gina', 'Gerd']);
  const sets = (await schemaOf(host, 'quiz'))
    .find((f) => f.key === 'sets')
    .options.filter((o) => !o.custom)
    .map((o) => o.value);
  host.send({ t: 'start', gameId: 'quiz', settings: { rounds: 1, answerTime: 10, sets } });
  await host.game('intro');
  host.send({ t: 'next' });
  const q = await phones[0].ws.game('question');
  phones[0].ws.send({ t: 'game', a: 'answer', value: 1 });
  phones[1].ws.send({ t: 'game', a: 'answer', value: 2 });
  // both answers are in (the reveal comes by itself once everybody answered) – only then skip on
  await host.game('reveal', (d) => d.guesses.length === 2, 8000, 'reveal with both answers');
  for (let i = 0; i < 4 && !host.msgs.some((m) => m.view?.screen === 'podium'); i++) {
    host.send({ t: 'next' });
    await new Promise((r) => setTimeout(r, 400));
  }
  const res = await phones[0].ws.wait(
    (m) => m.t === 'view' && m.view?.screen === 'result',
    10000,
    'result',
  );
  assert.ok([20, 30].includes(res.view.gold), `gold ${res.view.gold} (question ${q.text})`);
  const shop = (await req('GET', `${srv.P}/api/shop`, { cookie: phones[0].cookie })).json;
  assert.equal(shop.gold, 100 + res.view.gold, 'START_GOLD + prize');
  // the first game unlocks the propeller hat (an achievement reward, no longer a secret)
  const prop = shop.items.find((it) => it.id === 'hat-propeller');
  assert.equal(prop.hidden, false);
  assert.equal(prop.lock, null);
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/equip`, {
        cookie: phones[0].cookie,
        body: { slot: 'hat', id: 'hat-propeller' },
      })
    ).status,
    200,
  );
  host.close();
  for (const p of phones) p.ws.close();
});

test('achievements earned by stats are granted on login (with their items); worn items stay after the gold update', async () => {
  const srv = await startServer({
    prepare(tmp) {
      // an old save (db version 1): a veteran without the first-game achievement, wearing an item
      const db = {
        version: 1,
        profiles: {
          vet: {
            id: 'vet',
            name: 'Veteran',
            color: '#ff4f9a',
            image: 0,
            createdAt: 1,
            equip: { boots: 'boots-clown' },
            stats: { gamesPlayed: 12, gamesWon: 0, games: {} },
            achievements: {},
          },
        },
        devices: {},
        gameData: {},
      };
      fs.writeFileSync(path.join(tmp, 'data', 'db.json'), JSON.stringify(db));
    },
  });
  servers.push(srv);
  const host = await openHost(srv);
  await host.opened;
  const room = await host.wait((m) => m.t === 'room');
  const cookie = await newDevice(srv, room.code);
  assert.equal(
    (await req('POST', `${srv.P}/api/profile/claim`, { cookie, body: { id: 'vet' } })).status,
    200,
  );
  const shop0 = (await req('GET', `${srv.P}/api/shop`, { cookie })).json;
  assert.equal(
    shop0.items.find((it) => it.id === 'boots-clown').owned,
    true,
    'worn before the update → owned',
  );
  assert.equal(shop0.equip.boots, 'boots-clown');
  const phone = new Client(`ws://127.0.0.1:${srv.PP}/ws`, cookie);
  await phone.opened;
  const first = await phone.wait(
    (m) => m.t === 'achievement' && m.ach.key === 'core:first_game',
    3000,
    'retroactive',
  );
  assert.deepEqual(first.ach.items, ['Propellermütze']);
  await phone.wait(
    (m) => m.t === 'achievement' && m.ach.key === 'core:games_10',
    3000,
    '10 games too',
  );
  const shop = (await req('GET', `${srv.P}/api/shop`, { cookie })).json;
  assert.equal(shop.items.find((it) => it.id === 'hat-propeller').hidden, false);
  phone.close();
  host.close();
});
