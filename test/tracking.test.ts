// Per-VIP content tracking: unused content first, new cycle once everything was used, admin view + reset.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Store } from '../server/store.ts';
import { ContentTrack } from '../server/tracking.ts';
import { pickFresh, freshFirst } from '../server/content.ts';
import {
  startServer,
  setupTable,
  schemaOf,
  adminReq,
  hostCookie,
  type TestServer,
} from './helpers.ts';

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ w: `w${i}` }));
const sets = (n: number) => [{ title: 'S', icon: 'x', items: items(n) }];

test('tracker: unused content first, a new cycle once everything was used', () => {
  const store = new Store(null);
  const play = (count: number) => {
    const tr = new ContentTrack(store, 'vip', 'g');
    const picked = pickFresh<{ w: string }>(sets(5), count, tr);
    tr.markUsed(picked.map((p) => p.key));
    return { tr, keys: picked.map((p) => p.key) };
  };
  const a = play(2);
  const b = play(2);
  assert.equal(new Set([...a.keys, ...b.keys]).size, 4, 'no repeats while unused content is left');
  assert.equal(b.tr.resets, 0);
  assert.equal(store.contentTrack('vip', 'g').total, 5);
  // only one unused left: it comes first, then the pool is used up → new cycle
  const c = play(2);
  assert.ok(
    !a.keys.includes(c.keys[0]) && !b.keys.includes(c.keys[0]),
    'the last unused one comes first',
  );
  const d = store.contentTrack('vip', 'g');
  assert.equal(d.resets, 1);
  assert.deepEqual(
    new Set(d.used),
    new Set(c.keys),
    'the just used ones stay blocked in the new cycle',
  );
  const e = play(3);
  assert.ok(
    e.keys.every((k) => !c.keys.includes(k)),
    'the new cycle starts with what the last game did not use',
  );
  // other VIPs and other namespaces are separate
  assert.equal(new ContentTrack(store, 'other', 'g').usedCount, 0);
  assert.equal(new ContentTrack(store, 'vip', 'h').usedCount, 0);
});

test('tracker: a pool smaller than a game still cycles, admin reset while a game runs', () => {
  const store = new Store(null);
  const tr = new ContentTrack(store, 'vip', 'g');
  const picked = pickFresh<{ w: string }>(sets(3), 10, tr);
  assert.equal(picked.length, 3);
  tr.markUsed(picked.map((p) => p.key));
  assert.equal(store.contentTrack('vip', 'g').resets, 1);
  assert.equal(
    store.contentTrack('vip', 'g').used.length,
    0,
    'everything free again – nothing could be kept blocked',
  );

  const tr2 = new ContentTrack(store, 'vip', 'g');
  const p2 = pickFresh<{ w: string }>(sets(3), 1, tr2);
  store.resetTracking('vip');
  tr2.markUsed(p2.map((p) => p.key));
  assert.equal(store.contentTrack('vip', 'g').used.length, 1, 'written into the fresh record');
  assert.equal(store.vipTracking('vip').adminResets, 1);

  // freshFirst (songs, karaoke): unused ones first
  const tr3 = new ContentTrack(store, 'vip', 'songs');
  tr3.markUsed(['a', 'b']);
  const order = freshFirst([{ key: 'a' }, { key: 'b' }, { key: 'c' }], tr3);
  assert.equal(order[0].key, 'c');
});

// ---------------------------------------------------------------- end to end

let srv: TestServer;
before(async () => {
  srv = await startServer({
    prepare(tmp) {
      const c = path.join(tmp, 'content', 'preisfieber');
      fs.mkdirSync(c, { recursive: true });
      fs.writeFileSync(
        path.join(c, 't.txt'),
        '@titel: Track-Preise\nProdukt A | 10 | €\nProdukt B | 20 | €\nProdukt C | 30 | €\n',
      );
    },
  });
});
after(() => srv?.stop());

async function playPrice(rounds: number): Promise<string[]> {
  const { host, phones } = await setupTable(srv, [`P${Math.random().toString(36).slice(2, 7)}`]);
  const schema = await schemaOf(host, 'price');
  const set = schema
    .find((f: any) => f.key === 'sets')
    .options.find((o: any) => o.label === 'Track-Preise').value;
  host.send({ t: 'start', gameId: 'price', settings: { rounds, answerTime: 30, sets: [set] } });
  await host.game('intro');
  host.send({ t: 'next' });
  const asked: string[] = [];
  for (let r = 0; r < rounds; r++) {
    const q = await host.game('question', () => true, 5000);
    asked.push(q.text);
    phones[0].ws.send({ t: 'game', a: 'answer', value: 5 });
    await host.game('reveal', () => true, 5000);
    host.send({ t: 'next' });
    if (r < rounds - 1) {
      await host.game('scores', () => true, 5000);
      host.send({ t: 'next' });
    }
  }
  for (let i = 0; i < 3; i++) {
    const m = await host.wait(
      (x) => x.t === 'view' && (x.view.screen === 'podium' || x.view.data?.screen === 'scores'),
      5000,
      'end',
    );
    if (m.view.screen === 'podium') break;
    host.send({ t: 'next' });
  }
  host.send({ t: 'lobby' });
  for (const ph of phones) ph.ws.close();
  host.close();
  return asked;
}

test(
  'e2e: the lobbies of a VIP do not repeat content, admin sees and resets it',
  { timeout: 60_000 },
  async () => {
    const vip = await hostCookie(srv);
    const first = await playPrice(2);
    let prof = (await adminReq(srv, 'GET', '/api/admin/overview')).json.profiles.find(
      (p: any) => p.id === vip.id,
    );
    assert.deepEqual(prof.content.games, [
      { ns: 'price', used: 2, total: 3, cycles: 0, updatedAt: prof.content.games[0].updatedAt },
    ]);

    const second = await playPrice(2);
    assert.ok(!first.includes(second[0]), 'the unused product comes first');
    prof = (await adminReq(srv, 'GET', '/api/admin/overview')).json.profiles.find(
      (p: any) => p.id === vip.id,
    );
    assert.equal(prof.content.games[0].cycles, 1, 'everything used → new cycle');
    assert.equal(prof.content.games[0].used, 2);

    assert.equal(
      (await adminReq(srv, 'POST', '/api/admin/tracking/reset', { id: vip.id, ns: 'price' }))
        .status,
      200,
    );
    assert.equal(
      (await adminReq(srv, 'POST', '/api/admin/tracking/reset', { id: 'nope' })).status,
      404,
    );
    prof = (await adminReq(srv, 'GET', '/api/admin/overview')).json.profiles.find(
      (p: any) => p.id === vip.id,
    );
    assert.equal(prof.content.adminResets, 1);
    assert.deepEqual(prof.content.games, []);
  },
);
