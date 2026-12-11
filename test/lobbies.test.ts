// Several lobbies in parallel, lobby addresses, closing lobbies, idle detection, hosting as VIP,
// the admin page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startServer,
  Client,
  req,
  newDevice,
  schemaOf,
  openHost,
  newHost,
  adminReq,
  setVip,
} from './helpers.ts';

let srv;
let idleSrv;
before(async () => {
  srv = await startServer();
  // a second server with short idle timeouts
  idleSrv = await startServer({ env: { IDLE_TIMEOUT: '2', AWAY_TIMEOUT: '3' } });
});
after(async () => {
  await srv?.stop();
  await idleSrv?.stop();
});

const hostWs = (s, code = null) => openHost(s, code);
const phoneWs = (s, cookie, code = null) =>
  new Client(`ws://127.0.0.1:${s.PP}/ws${code ? `?room=${code}` : ''}`, cookie);

async function player(s, code, name) {
  const cookie = await newDevice(s, code);
  const prof = (await req('POST', `${s.P}/api/profiles`, { cookie, body: { name } })).json.profile;
  return { cookie, prof };
}

test('every TV gets its own lobby, its code is the address', async () => {
  const h1 = await hostWs(srv);
  const h2 = await hostWs(srv);
  await Promise.all([h1.opened, h2.opened]);
  const r1 = await h1.wait((m) => m.t === 'room');
  const r2 = await h2.wait((m) => m.t === 'room');
  assert.notEqual(r1.code, r2.code);
  // the host screen lives at /host/<code>, phones join at /join/<code> (old /<code> links redirect)
  assert.match((await req('GET', `${srv.P}/host/${r1.code}`)).text, /js\/host\/main\.js/);
  assert.match((await req('GET', `${srv.P}/join/${r1.code}`)).text, /js\/player\/main\.js/);
  const old = await fetch(`${srv.P}/${r1.code.toLowerCase()}`, { redirect: 'manual' });
  assert.equal(old.status, 302);
  assert.equal(old.headers.get('location'), `/join/${r1.code}`);

  // a player in lobby 1 only shows up there
  const a = await player(srv, r1.code, 'Lobby1Anna');
  const pa = phoneWs(srv, a.cookie);
  await pa.opened;
  await h1.wait(
    (m) => m.t === 'room' && m.players.some((p) => p.id === a.prof.id && p.online),
    3000,
    'anna in lobby 1',
  );
  const me = (await req('GET', `${srv.P}/api/me`, { cookie: a.cookie })).json;
  assert.equal(me.room, r1.code);
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(!h2.msgs.some((m) => m.t === 'room' && m.players.length), 'lobby 2 stays empty');

  // the TV reloads /<code>: same lobby, same players
  h1.close();
  const h1b = await hostWs(srv, r1.code);
  await h1b.opened;
  const again = await h1b.wait((m) => m.t === 'room');
  assert.equal(again.code, r1.code);
  assert.ok(again.players.some((p) => p.id === a.prof.id));

  // a phone can only be in one lobby: joining lobby 2 throws it out of lobby 1
  assert.equal(
    (await req('POST', `${srv.P}/api/auth`, { cookie: a.cookie, body: { code: r2.code } })).status,
    200,
  );
  assert.equal(await pa.closed, 4002);
  const pb = phoneWs(srv, a.cookie);
  await pb.opened;
  await h2.wait(
    (m) => m.t === 'room' && m.players.some((p) => p.id === a.prof.id && p.online),
    3000,
    'anna in lobby 2',
  );
  // a device can't connect to a lobby it didn't enter the code for
  assert.equal(await phoneWs(srv, a.cookie, r1.code).closed, 4002);
  pb.close();
  h1b.close();
  h2.close();
});

test('a new code keeps the phones, closing the lobby sends everybody home', async () => {
  const host = await hostWs(srv);
  await host.opened;
  const room = await host.wait((m) => m.t === 'room');
  const b = await player(srv, room.code, 'Schliesser');
  const ws = phoneWs(srv, b.cookie);
  await ws.opened;
  await host.wait((m) => m.t === 'room' && m.players.some((p) => p.online), 3000, 'online');
  host.send({ t: 'newCode' });
  const r2 = await host.wait((m) => m.t === 'room' && m.code !== room.code, 3000, 'new code');
  assert.equal(
    (await req('GET', `${srv.P}/api/me`, { cookie: b.cookie })).json.room,
    r2.code,
    'the phone moved along',
  );
  assert.equal(
    (await req('POST', `${srv.P}/api/auth`, { body: { code: room.code } })).status,
    403,
    'the old code is gone',
  );

  host.send({ t: 'closeLobby' });
  assert.equal(await ws.closed, 4004);
  assert.equal(await host.closed, 4004);
  assert.equal(
    (await req('GET', `${srv.P}/api/me`, { cookie: b.cookie })).json.authed,
    false,
    'back to the code entry',
  );
  assert.equal((await req('POST', `${srv.P}/api/auth`, { body: { code: r2.code } })).status, 403);
  // opening the old address again gives a fresh, empty lobby
  const h2 = await hostWs(srv, r2.code);
  await h2.opened;
  const fresh = await h2.wait((m) => m.t === 'room');
  assert.equal(fresh.code, r2.code);
  assert.equal(fresh.players.length, 0);
  h2.close();
});

test(
  'idle detection: unresponsive and background phones leave the lobby, active ones stay',
  { timeout: 30_000 },
  async () => {
    const host = await hostWs(idleSrv);
    await host.opened;
    const room = await host.wait((m) => m.t === 'room');
    const mk = async (name) => {
      const p = await player(idleSrv, room.code, name);
      const ws = phoneWs(idleSrv, p.cookie);
      await ws.opened;
      return { ...p, ws };
    };
    const active = await mk('Wachsam');
    const silent = await mk('Schlafmütze');
    const hidden = await mk('Hintergrund');
    const beat = setInterval(() => {
      active.ws.send({ t: 'hb', v: true });
      hidden.ws.send({ t: 'hb', v: false });
    }, 500);
    const t0 = Date.now();
    const [silentCode, hiddenCode] = await Promise.all([silent.ws.closed, hidden.ws.closed]);
    assert.equal(silentCode, 4003, 'no heartbeat → out');
    assert.equal(hiddenCode, 4003, 'in the background too long → out');
    assert.ok(Date.now() - t0 < 8000);
    const r = await host.wait(
      (m) => m.t === 'room' && m.players.filter((p) => p.online).length === 1,
      3000,
      'only the active one',
    );
    assert.equal(r.players.find((p) => p.online).id, active.prof.id);
    // coming back works
    const back = phoneWs(idleSrv, silent.cookie);
    await back.opened;
    await host.wait(
      (m) => m.t === 'room' && m.players.filter((p) => p.online).length === 2,
      3000,
      'back again',
    );

    // in a running game nobody is thrown out (phones may sleep while waiting)
    const sets = (await schemaOf(host, 'quiz'))
      .find((f) => f.key === 'sets')
      .options.map((o) => o.value);
    host.send({ t: 'start', gameId: 'quiz', settings: { rounds: 3, answerTime: 60, sets } });
    await host.game('intro');
    const kicked = await Promise.race([
      back.closed,
      new Promise((r) => setTimeout(() => r(null), 4500)),
    ]);
    assert.equal(kicked, null, 'a silent player in a running game stays');
    clearInterval(beat);
    host.send({ t: 'abort' });
    back.close();
    active.ws.close();
    host.close();
  },
);

test(
  'hosting needs a VIP login, a lobby belongs to the VIP that opened it',
  { timeout: 30_000 },
  async () => {
    // no host login: the host screen is refused, the start page still lists the VIPs
    assert.equal(await new Client(`ws://127.0.0.1:${srv.PP}/ws/host`).closed, 4401);
    assert.equal((await req('POST', `${srv.P}/api/host/lobby`)).status, 401);
    assert.equal((await req('GET', `${srv.P}/api/host/qr.svg?url=x`)).status, 401);
    assert.equal(
      (await req('GET', `${srv.P}/media/songs/x.mp3`)).status,
      401,
      'songs only for host screens',
    );

    const anna = await newHost(srv, 'HostAnna', '2580');
    const vips = (await req('GET', `${srv.P}/api/host/vips`, { cookie: anna.cookie })).json;
    assert.ok(vips.vips.some((p) => p.id === anna.id && p.vip));
    assert.equal(vips.current, anna.id, 'the session is still valid');
    assert.equal((await req('GET', `${srv.P}/api/host/vips`)).json.current, null);
    // a valid session logs in again without the PIN
    assert.equal(
      (await req('POST', `${srv.P}/api/host/login`, { cookie: anna.cookie, body: { id: anna.id } }))
        .status,
      200,
    );
    // wrong PIN, not a VIP
    assert.equal(
      (await req('POST', `${srv.P}/api/host/login`, { body: { id: anna.id, pin: '0000' } })).status,
      403,
    );
    assert.equal(
      (await req('POST', `${srv.P}/api/host/login`, { body: { id: 'nobody', pin: '2580' } }))
        .status,
      404,
    );

    const opened = await req('POST', `${srv.P}/api/host/lobby`, { cookie: anna.cookie });
    assert.equal(opened.status, 200);
    const code = opened.json.code;
    const tv = await openHost(srv, code, anna.cookie);
    assert.equal((await tv.wait((m) => m.t === 'room')).code, code);
    assert.equal(
      (await req('GET', `${srv.P}/api/host/qr.svg?url=x`, { cookie: anna.cookie })).status,
      200,
    );
    // the same VIP on a second device (its own login) may show the lobby too
    const second = await req('POST', `${srv.P}/api/host/login`, {
      body: { id: anna.id, pin: '2580' },
    });
    const tv2 = await openHost(srv, code, (second.headers.get('set-cookie') || '').split(';')[0]);
    assert.equal((await tv2.wait((m) => m.t === 'room')).code, code);
    tv2.close();
    // another VIP can't take it over
    const ben = await newHost(srv, 'HostBen', '1470');
    const foreign = new Client(`ws://127.0.0.1:${srv.PP}/ws/host?room=${code}`, ben.cookie);
    assert.equal(await foreign.closed, 4403);

    // hosting doesn't take the VIP's player login: Anna plays in her own lobby from her phone
    const phone = await newDevice(srv, code);
    assert.equal(
      (
        await req('POST', `${srv.P}/api/profile/vip`, {
          cookie: phone,
          body: { id: anna.id, pin: '2580' },
        })
      ).status,
      200,
    );
    const pws = new Client(`ws://127.0.0.1:${srv.PP}/ws`, phone);
    await pws.opened;
    await tv.wait(
      (m) => m.t === 'room' && m.players.some((p) => p.id === anna.id && p.online),
      3000,
      'anna plays',
    );
    // a phone logged in as a VIP may host without the PIN (gets its own host login)
    const fromPhone = await req('POST', `${srv.P}/api/host/login`, {
      cookie: phone,
      body: { id: anna.id },
    });
    assert.equal(fromPhone.status, 200);
    assert.match(fromPhone.headers.get('set-cookie') || '', /^pp_host=/);

    // the admin page sees the lobby with its host and player
    const ov = (await adminReq(srv, 'GET', '/api/admin/overview')).json;
    assert.ok(ov.version);
    const lob = ov.lobbies.find((l) => l.code === code);
    assert.equal(lob.owner.id, anna.id);
    assert.equal(lob.hosts, 1);
    assert.ok(lob.players.some((p) => p.id === anna.id && p.online));
    const prof = ov.profiles.find((p) => p.id === anna.id);
    assert.equal(prof.lobby, code);
    assert.deepEqual(prof.hosting, [code]);

    // losing the VIP status closes the host screen and ends the host login
    assert.equal((await setVip(srv, anna.id, null)).status, 200);
    assert.equal(await tv.closed, 4401);
    assert.equal(
      (await req('GET', `${srv.P}/api/host/vips`, { cookie: anna.cookie })).json.current,
      null,
    );
    assert.equal(
      (await req('POST', `${srv.P}/api/host/lobby`, { cookie: anna.cookie })).status,
      401,
    );

    // the admin ends the lobby: phones go back to the code entry
    assert.equal((await adminReq(srv, 'POST', `/api/admin/lobbies/${code}/close`)).status, 200);
    assert.equal(await pws.closed, 4004);
    assert.equal((await adminReq(srv, 'POST', `/api/admin/lobbies/${code}/close`)).status, 404);
    assert.ok(
      !(await adminReq(srv, 'GET', '/api/admin/overview')).json.lobbies.some(
        (l) => l.code === code,
      ),
    );

    // deleting a VIP closes its host screens too
    const benLobby = (await req('POST', `${srv.P}/api/host/lobby`, { cookie: ben.cookie })).json
      .code;
    const benTv = await openHost(srv, benLobby, ben.cookie);
    await benTv.wait((m) => m.t === 'room');
    assert.equal((await adminReq(srv, 'DELETE', `/api/admin/profiles/${ben.id}`)).status, 200);
    assert.equal(await benTv.closed, 4401);
    assert.ok(
      !(await adminReq(srv, 'GET', '/api/admin/overview')).json.profiles.some(
        (p) => p.id === ben.id,
      ),
    );
    assert.equal((await adminReq(srv, 'DELETE', `/api/admin/profiles/${ben.id}`)).status, 404);
  },
);

test('admin page: LAN only, new VIPs, protected against cross-site requests', async () => {
  assert.match((await req('GET', `${srv.H}/`)).text, /js\/admin\/main\.js/);
  // the admin page is not on the public port, the host screen not on the admin port
  assert.equal((await req('GET', `${srv.P}/admin.html`)).status, 404);
  assert.notEqual((await req('GET', `${srv.P}/api/admin/overview`)).status, 200);
  assert.equal((await req('GET', `${srv.H}/host/ABCDE`)).status, 404);
  const adminWs = new Client(`ws://127.0.0.1:${srv.HP}/ws/host`);
  adminWs.opened.catch(() => {});
  assert.equal(await adminWs.closed, 1006, 'no websockets on the admin port');

  // new VIP: name and PIN are checked
  assert.equal(
    (await adminReq(srv, 'POST', '/api/admin/profiles', { name: '', pin: '1234' })).status,
    400,
  );
  assert.equal(
    (await adminReq(srv, 'POST', '/api/admin/profiles', { name: 'AdminVip', pin: '12' })).status,
    400,
  );
  const made = await adminReq(srv, 'POST', '/api/admin/profiles', {
    name: 'AdminVip',
    pin: '1234',
  });
  assert.equal(made.status, 200);
  assert.equal(made.json.profile.vip, true);
  assert.equal(
    (await adminReq(srv, 'POST', '/api/admin/profiles', { name: 'adminvip', pin: '1234' })).status,
    409,
  );

  // changes need JSON from the same origin (no cross-site forms)
  const form = await fetch(`${srv.H}/api/admin/profiles/${made.json.profile.id}`, {
    method: 'DELETE',
  });
  assert.equal(form.status, 403);
  const cross = await fetch(`${srv.H}/api/admin/vip`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' },
    body: JSON.stringify({ id: made.json.profile.id, pin: null }),
  });
  assert.equal(cross.status, 403);
  assert.ok(
    (await adminReq(srv, 'GET', '/api/admin/overview')).json.profiles.find(
      (p) => p.id === made.json.profile.id,
    ).vip,
  );
});

test('admin port only answers allowed addresses', async () => {
  const locked = await startServer({ env: { HOST_ALLOW: '10.9.9.9' } });
  try {
    assert.equal((await req('GET', `${locked.H}/api/admin/overview`)).status, 403);
    assert.equal((await req('GET', `${locked.H}/`)).status, 403);
  } finally {
    await locked.stop();
  }
});

test(
  'a lobby without host heartbeats is closed (HOST_TIMEOUT), one with them stays',
  { timeout: 30_000 },
  async () => {
    const s = await startServer({ env: { HOST_TIMEOUT: '1' } });
    try {
      // a TV that beats keeps its lobby
      const live = await hostWs(s);
      const { code: liveCode } = await live.wait((m) => m.t === 'room');
      const beat = setInterval(() => live.send({ t: 'hb' }), 300);
      // a TV that connects and then goes silent (frozen tab, laptop asleep) – a phone alone doesn't keep it open
      const silent = await hostWs(s);
      const { code: deadCode } = await silent.wait((m) => m.t === 'room');
      const { cookie } = await player(s, deadCode, 'Waiting');
      const phone = phoneWs(s, cookie, deadCode);
      await phone.wait((m) => m.t === 'room');
      // … and neither does a read-only TV view (/tv/<CODE>), even if it sends heartbeats
      const viewer = new Client(`ws://127.0.0.1:${s.PP}/ws/tv?room=${deadCode}`, cookie);
      await viewer.wait((m) => m.t === 'room');
      const viewerBeat = setInterval(() => viewer.send({ t: 'hb' }), 300);
      try {
        // the sweep runs every 2 s: within ~3 s the silent lobby is gone, everybody is sent home
        assert.equal(await silent.closed, 4004);
        assert.equal(await phone.closed, 4004);
        assert.equal(await viewer.closed, 4004);
        assert.equal(
          (await req('POST', `${s.P}/api/auth`, { body: { code: deadCode } })).status,
          403,
        );
        // the beating one is still open after the same time
        await new Promise((r) => setTimeout(r, 2500));
        assert.equal(live.ws.readyState, 1);
        const { lobbies } = (await adminReq(s, 'GET', '/api/admin/overview')).json;
        assert.deepEqual(
          lobbies.map((l) => l.code),
          [liveCode],
        );
      } finally {
        clearInterval(beat);
        clearInterval(viewerBeat);
      }
      // a host that was still there opens its lobby again with the same code (like after a restart)
      const back = await hostWs(s, deadCode);
      assert.equal((await back.wait((m) => m.t === 'room')).code, deadCode);
      back.close();
      live.close();
    } finally {
      await s.stop();
    }
  },
);
