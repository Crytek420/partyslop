// Favorite games: a VIP marks games with ♥ (TV: the lobby owner, remote: the VIP's own) – they come
// first in the game selection, sorted by name, and are stored on the VIP's profile.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startServer,
  openHost,
  newHost,
  newDevice,
  req,
  setVip,
  Client,
  type TestServer,
  type Msg,
} from './helpers.ts';

let srv: TestServer;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv?.stop();
});

const ids = (games: Msg[]) => games.map((g: Msg) => g.id);
const byName = (a: Msg, b: Msg) => new Intl.Collator('de').compare(a.name, b.name);

test('favorites: listed first and sorted by name, per VIP, stored on the profile', async () => {
  const owner = await newHost(srv, 'FavHost');
  const host = await openHost(srv, null, owner.cookie);
  const room = await host.wait((m) => m.t === 'room');
  const usual = ids(room.games);
  assert.ok(
    room.games.every((g: Msg) => g.favorite === false),
    'no favorites yet',
  );

  // the TV marks two games for the lobby owner: they come first, by name, the rest keep their order
  const [x, y] = [room.games[usual.length - 1], room.games[1]];
  host.send({ t: 'favorite', gameId: x.id, on: true });
  host.send({ t: 'favorite', gameId: y.id, on: true });
  const r = await host.wait(
    (m) => m.t === 'room' && m.games.filter((g: Msg) => g.favorite).length === 2,
    3000,
    'two favorites',
  );
  const favs = [x, y].sort(byName).map((g) => g.id);
  assert.deepEqual(ids(r.games).slice(0, 2), favs);
  assert.deepEqual(
    ids(r.games).slice(2),
    usual.filter((id: string) => !favs.includes(id)),
  );

  // unknown games are ignored
  host.send({ t: 'favorite', gameId: 'nope', on: true });

  // a VIP phone sees and changes its own favorites, not the owner's
  const cookie = await newDevice(srv, room.code);
  const prof = (await req('POST', `${srv.P}/api/profiles`, { cookie, body: { name: 'Vivi' } })).json
    .profile;
  assert.equal((await setVip(srv, prof.id, '2468')).status, 200);
  const phone = new Client(`ws://127.0.0.1:${srv.PP}/ws`, cookie);
  await phone.opened;
  let pm = await phone.wait((m) => m.t === 'room' && m.vip, 3000, 'vip remote');
  assert.deepEqual(ids(pm.vip.games), usual, 'the phone VIP has no favorites');
  const z = room.games[2];
  phone.send({ t: 'vip', cmd: { t: 'favorite', gameId: z.id, on: true } });
  pm = await phone.wait(
    (m) => m.t === 'room' && m.vip?.games[0].id === z.id,
    3000,
    'phone favorite',
  );
  assert.equal(pm.vip.games.filter((g: Msg) => g.favorite).length, 1);
  // the TV still shows the owner's favorites
  const tv = await host.wait((m) => m.t === 'room', 3000, 'tv');
  assert.deepEqual(ids(tv.games).slice(0, 2), favs);

  // stored on the profile: a new lobby of the same VIP shows them too
  phone.close();
  host.send({ t: 'closeLobby' });
  const host2 = await openHost(srv, null, owner.cookie);
  const r2 = await host2.wait((m) => m.t === 'room', 3000, 'new lobby');
  assert.deepEqual(ids(r2.games).slice(0, 2), favs);

  // unmarking: back to the usual order
  host2.send({ t: 'favorite', gameId: x.id, on: false });
  host2.send({ t: 'favorite', gameId: y.id, on: false });
  const back = await host2.wait(
    (m) => m.t === 'room' && !m.games.some((g: Msg) => g.favorite),
    3000,
    'unmarked',
  );
  assert.deepEqual(ids(back.games), usual);
  host2.send({ t: 'closeLobby' });
});

test('favorites: players without VIP status cannot mark games', async () => {
  const host = await openHost(srv);
  const room = await host.wait((m) => m.t === 'room');
  const cookie = await newDevice(srv, room.code);
  await req('POST', `${srv.P}/api/profiles`, { cookie, body: { name: 'Nono' } });
  const phone = new Client(`ws://127.0.0.1:${srv.PP}/ws`, cookie);
  await phone.opened;
  await host.wait(
    (m) => m.t === 'room' && m.players.some((p: Msg) => p.name === 'Nono' && p.online),
    3000,
    'online',
  );
  phone.send({ t: 'vip', cmd: { t: 'favorite', gameId: room.games[3].id, on: true } });
  await new Promise((r) => setTimeout(r, 300));
  host.send({ t: 'select', gameId: room.games[0].id });
  const r = await host.wait((m) => m.t === 'room', 3000, 'room');
  assert.ok(!r.games.some((g: Msg) => g.favorite));
  host.send({ t: 'closeLobby' });
});
