// Several lobbies in parallel, lobby addresses, closing lobbies, idle detection.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, req, newDevice, schemaOf } from './helpers.ts';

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

const hostWs = (s, code = null) => new Client(`ws://127.0.0.1:${s.HP}/ws${code ? `?room=${code}` : ''}`);
const phoneWs = (s, cookie, code = null) => new Client(`ws://127.0.0.1:${s.PP}/ws${code ? `?room=${code}` : ''}`, cookie);

async function player(s, code, name) {
  const cookie = await newDevice(s, code);
  const prof = (await req('POST', `${s.P}/api/profiles`, { cookie, body: { name } })).json.profile;
  return { cookie, prof };
}

test('every TV gets its own lobby, its code is the address', async () => {
  const h1 = hostWs(srv);
  const h2 = hostWs(srv);
  await Promise.all([h1.opened, h2.opened]);
  const r1 = await h1.wait((m) => m.t === 'room');
  const r2 = await h2.wait((m) => m.t === 'room');
  assert.notEqual(r1.code, r2.code);
  // both ports serve the app under /<code>
  assert.match((await req('GET', `${srv.H}/${r1.code}`)).text, /js\/host\/main\.js/);
  assert.match((await req('GET', `${srv.P}/${r1.code}`)).text, /js\/player\/main\.js/);

  // a player in lobby 1 only shows up there
  const a = await player(srv, r1.code, 'Lobby1Anna');
  const pa = phoneWs(srv, a.cookie);
  await pa.opened;
  await h1.wait((m) => m.t === 'room' && m.players.some((p) => p.id === a.prof.id && p.online), 3000, 'anna in lobby 1');
  const me = (await req('GET', `${srv.P}/api/me`, { cookie: a.cookie })).json;
  assert.equal(me.room, r1.code);
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(!h2.msgs.some((m) => m.t === 'room' && m.players.length), 'lobby 2 stays empty');

  // the TV reloads /<code>: same lobby, same players
  h1.close();
  const h1b = hostWs(srv, r1.code);
  await h1b.opened;
  const again = await h1b.wait((m) => m.t === 'room');
  assert.equal(again.code, r1.code);
  assert.ok(again.players.some((p) => p.id === a.prof.id));

  // a phone can only be in one lobby: joining lobby 2 throws it out of lobby 1
  assert.equal((await req('POST', `${srv.P}/api/auth`, { cookie: a.cookie, body: { code: r2.code } })).status, 200);
  assert.equal(await pa.closed, 4002);
  const pb = phoneWs(srv, a.cookie);
  await pb.opened;
  await h2.wait((m) => m.t === 'room' && m.players.some((p) => p.id === a.prof.id && p.online), 3000, 'anna in lobby 2');
  // a device can't connect to a lobby it didn't enter the code for
  assert.equal(await phoneWs(srv, a.cookie, r1.code).closed, 4002);
  pb.close();
  h1b.close();
  h2.close();
});

test('a new code keeps the phones, closing the lobby sends everybody home', async () => {
  const host = hostWs(srv);
  await host.opened;
  const room = await host.wait((m) => m.t === 'room');
  const b = await player(srv, room.code, 'Schliesser');
  const ws = phoneWs(srv, b.cookie);
  await ws.opened;
  await host.wait((m) => m.t === 'room' && m.players.some((p) => p.online), 3000, 'online');
  host.send({ t: 'newCode' });
  const r2 = await host.wait((m) => m.t === 'room' && m.code !== room.code, 3000, 'new code');
  assert.equal((await req('GET', `${srv.P}/api/me`, { cookie: b.cookie })).json.room, r2.code, 'the phone moved along');
  assert.equal((await req('POST', `${srv.P}/api/auth`, { body: { code: room.code } })).status, 403, 'the old code is gone');

  host.send({ t: 'closeLobby' });
  assert.equal(await ws.closed, 4004);
  assert.equal(await host.closed, 4004);
  assert.equal((await req('GET', `${srv.P}/api/me`, { cookie: b.cookie })).json.authed, false, 'back to the code entry');
  assert.equal((await req('POST', `${srv.P}/api/auth`, { body: { code: r2.code } })).status, 403);
  // opening the old address again gives a fresh, empty lobby
  const h2 = hostWs(srv, r2.code);
  await h2.opened;
  const fresh = await h2.wait((m) => m.t === 'room');
  assert.equal(fresh.code, r2.code);
  assert.equal(fresh.players.length, 0);
  h2.close();
});

test('idle detection: unresponsive and background phones leave the lobby, active ones stay', { timeout: 30_000 }, async () => {
  const host = hostWs(idleSrv);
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
  const r = await host.wait((m) => m.t === 'room' && m.players.filter((p) => p.online).length === 1, 3000, 'only the active one');
  assert.equal(r.players.find((p) => p.online).id, active.prof.id);
  // coming back works
  const back = phoneWs(idleSrv, silent.cookie);
  await back.opened;
  await host.wait((m) => m.t === 'room' && m.players.filter((p) => p.online).length === 2, 3000, 'back again');

  // in a running game nobody is thrown out (phones may sleep while waiting)
  const sets = (await schemaOf(host, 'quiz')).find((f) => f.key === 'sets').options.map((o) => o.value);
  host.send({ t: 'start', gameId: 'quiz', settings: { rounds: 3, answerTime: 60, sets } });
  await host.game('intro');
  const kicked = await Promise.race([back.closed, new Promise((r) => setTimeout(() => r(null), 4500))]);
  assert.equal(kicked, null, 'a silent player in a running game stays');
  clearInterval(beat);
  host.send({ t: 'abort' });
  back.close();
  active.ws.close();
  host.close();
});
