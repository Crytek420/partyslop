// The read-only TV view (/tv/<CODE>): any device that entered the lobby code sees what the TV sees,
// but can't control anything.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, openHost, newDevice, req, Client, type TestServer } from './helpers.ts';

let srv: TestServer;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv?.stop();
});

const tv = (cookie: string | undefined, code: string) =>
  new Client(`ws://127.0.0.1:${srv.PP}/ws/tv?room=${code}`, cookie);

test('TV view: gets the TV messages, everything it sends is ignored', async () => {
  const host = await openHost(srv);
  const room = await host.wait((m) => m.t === 'room');
  assert.equal(
    (await req('GET', `${srv.P}/tv/${room.code}`)).status,
    200,
    'the page is the TV page',
  );

  const cookie = await newDevice(srv, room.code);
  const view = tv(cookie, room.code);
  await view.opened;
  const r = await view.wait((m) => m.t === 'room');
  assert.equal(r.code, room.code);
  await view.wait((m) => m.t === 'view');

  // no control: these would close the lobby, add bots, start a game …
  for (const msg of [{ t: 'addBot' }, { t: 'newCode' }, { t: 'start' }, { t: 'closeLobby' }])
    view.send(msg);
  await new Promise((res) => setTimeout(res, 300));
  host.send({ t: 'settings', gameId: room.selectedGame });
  await host.wait((m) => m.t === 'settings');
  const now = await req('GET', `${srv.P}/api/me`, { cookie });
  assert.equal(now.json.room, room.code, 'the lobby is still open with the same code');

  // broadcasts reach the view too
  host.send({ t: 'addBot' });
  await view.wait((m) => m.t === 'room' && m.players.some((p: { bot: boolean }) => p.bot));

  // songs, karaoke and the QR code: for devices in an open lobby as well
  assert.equal((await req('GET', `${srv.P}/api/host/qr.svg?url=x`, { cookie })).status, 200);
  assert.equal((await req('GET', `${srv.P}/api/host/qr.svg?url=x`)).status, 401);

  // the lobby closes: the view is closed like the TV
  host.send({ t: 'closeLobby' });
  assert.equal(await view.closed, 4004);
});

test('TV view: only for devices that entered this lobby', async () => {
  const host = await openHost(srv);
  const room = await host.wait((m) => m.t === 'room');
  const nobody = tv(undefined, room.code);
  assert.equal(await nobody.closed, 4002);

  const other = await openHost(srv);
  const room2 = await other.wait((m) => m.t === 'room');
  const elsewhere = await newDevice(srv, room2.code);
  assert.equal(await tv(elsewhere, room.code).closed, 4002, 'a device of another lobby');
  assert.equal(await tv(elsewhere, 'ZZZZZ').closed, 4004, 'no such lobby');
  host.close();
  other.close();
});
