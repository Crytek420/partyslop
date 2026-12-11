// Guest profiles (only for one lobby), the VIP's lock on new profiles, Discord opt-in per lobby.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startServer,
  openHost,
  newDevice,
  req,
  adminReq,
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

test('guest profiles: only in their lobby, never saved, gone when the lobby closes', async () => {
  const host = await openHost(srv);
  const room = await host.wait((m) => m.t === 'room');
  assert.equal(room.newProfiles, true, 'the test servers allow new profiles (NEW_PROFILES=1)');

  const cookie = await newDevice(srv, room.code);
  const g = await req('POST', `${srv.P}/api/profiles`, {
    cookie,
    body: { name: 'Gasti', color: '#ffd23f', guest: true },
  });
  assert.equal(g.status, 200, g.text);
  assert.equal(g.json.profile.guest, true);
  const gid = g.json.profile.id;

  // a second guest with the same name in this lobby is refused
  const other = await newDevice(srv, room.code);
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profiles`, {
        cookie: other,
        body: { name: 'gasti', guest: true },
      })
    ).status,
    409,
  );

  const me = await req('GET', `${srv.P}/api/me`, { cookie });
  assert.equal(me.json.profile.id, gid);
  assert.equal(me.json.newProfiles, true);

  const ws = new Client(`ws://127.0.0.1:${srv.PP}/ws`, cookie);
  await ws.opened;
  const r = await host.wait(
    (m) => m.t === 'room' && m.players.some((p: Msg) => p.id === gid && p.online),
  );
  assert.equal(r.players.find((p: Msg) => p.id === gid).guest, true);

  // not in the admin list (never saved)
  const admin = await adminReq(srv, 'GET', '/api/admin/overview');
  assert.ok(!admin.json.profiles.some((p: Msg) => p.id === gid), 'guest is not a saved profile');

  // the guest switches away: it can be taken back in this lobby only
  await req('POST', `${srv.P}/api/profile/release`, { cookie });
  await ws.closed;
  await host.wait((m) => m.t === 'room' && !m.players.some((p: Msg) => p.id === gid && p.online));
  const free = await req('GET', `${srv.P}/api/profiles/free`, { cookie: other });
  assert.ok(free.json.profiles.some((p: Msg) => p.id === gid && p.guest));
  const host2 = await openHost(srv);
  const room2 = await host2.wait((m) => m.t === 'room');
  const elsewhere = await newDevice(srv, room2.code);
  assert.ok(
    !(await req('GET', `${srv.P}/api/profiles/free`, { cookie: elsewhere })).json.profiles.some(
      (p: Msg) => p.id === gid,
    ),
  );
  assert.equal(
    (await req('POST', `${srv.P}/api/profile/claim`, { cookie: elsewhere, body: { id: gid } }))
      .status,
    404,
  );
  assert.equal(
    (await req('POST', `${srv.P}/api/profile/claim`, { cookie, body: { id: gid } })).status,
    200,
  );

  // joining another lobby leaves the guest behind
  const sw = await req('POST', `${srv.P}/api/auth`, { cookie, body: { code: room2.code } });
  assert.equal(sw.status, 200);
  assert.equal((await req('GET', `${srv.P}/api/me`, { cookie })).json.profile, null);
  await req('POST', `${srv.P}/api/auth`, { cookie, body: { code: room.code } });
  await req('POST', `${srv.P}/api/profile/claim`, { cookie, body: { id: gid } });

  // the lobby closes: the guest is gone
  host.send({ t: 'closeLobby' });
  await host.closed;
  const after = await req('POST', `${srv.P}/api/auth`, { cookie, body: { code: room2.code } });
  assert.equal(after.status, 200);
  assert.equal((await req('GET', `${srv.P}/api/me`, { cookie })).json.profile, null);
  assert.equal(
    (await req('POST', `${srv.P}/api/profile/claim`, { cookie, body: { id: gid } })).status,
    404,
  );
  host2.close();
});

test('the VIP can lock new profiles for a lobby (guests and existing profiles still work)', async () => {
  const host = await openHost(srv);
  const room = await host.wait((m) => m.t === 'room');
  const first = await newDevice(srv, room.code);
  const saved = await req('POST', `${srv.P}/api/profiles`, {
    cookie: first,
    body: { name: 'Stammgast' },
  });
  assert.equal(saved.status, 200);
  await req('POST', `${srv.P}/api/profile/release`, { cookie: first });

  host.send({ t: 'newProfiles', on: false });
  await host.wait((m) => m.t === 'room' && m.newProfiles === false);

  const cookie = await newDevice(srv, room.code);
  assert.equal((await req('GET', `${srv.P}/api/me`, { cookie })).json.newProfiles, false);
  const free = await req('GET', `${srv.P}/api/profiles/free`, { cookie });
  assert.equal(free.json.newProfiles, false);
  const blocked = await req('POST', `${srv.P}/api/profiles`, { cookie, body: { name: 'Neuling' } });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.error, 'new_profiles_off');
  assert.equal(
    (await req('POST', `${srv.P}/api/profiles`, { cookie, body: { name: 'Neuling', guest: true } }))
      .status,
    200,
  );
  const other = await newDevice(srv, room.code);
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/claim`, {
        cookie: other,
        body: { id: saved.json.profile.id },
      })
    ).status,
    200,
  );

  host.send({ t: 'newProfiles', on: true });
  await host.wait((m) => m.t === 'room' && m.newProfiles === true);
  const third = await newDevice(srv, room.code);
  assert.equal(
    (await req('POST', `${srv.P}/api/profiles`, { cookie: third, body: { name: 'Spaeter' } }))
      .status,
    200,
  );
  host.close();
});

test('Discord: a new lobby is not advertised until the VIP opts in', async () => {
  const { Room } = await import('../server/room.ts');
  const deps = { games: new Map([['quiz', {}]]) } as never;
  const room = new Room(deps, 'ABCDE', null);
  assert.equal(
    room.newProfiles,
    false,
    'without NEW_PROFILES a lobby only takes existing profiles and guests',
  );
  assert.equal(
    new Room(
      { games: new Map([['quiz', {}]]), config: { newProfiles: true } } as never,
      'ABCDF',
      null,
    ).newProfiles,
    true,
  );
  assert.equal(room.discordHidden, true);
});
