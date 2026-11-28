// End-to-end tests of the platform features: VIP profiles (PIN, remote control), teams, audience.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, setupTable, Client, req, newDevice } from './helpers.js';
import { balanceTeams, shuffleTeams } from '../server/teams.js';
import { hashPin, verifyPin } from '../server/auth.js';

let srv;
before(async () => { srv = await startServer(); });
after(() => srv?.stop());

test('team balancing keeps choices and evens out sizes', () => {
  const pids = ['a', 'b', 'c', 'd', 'e'];
  const of = balanceTeams(pids, new Map([['a', 0], ['b', 0], ['c', 0], ['d', 0]]), 2);
  const sizes = [0, 1].map((t) => [...of.values()].filter((x) => x === t).length);
  assert.deepEqual(sizes.sort(), [2, 3]);
  assert.equal(of.get('a'), 0, 'early choices are kept');
  const sh = shuffleTeams(pids, 3);
  assert.equal(sh.size, 5);
  assert.ok([0, 1, 2].every((t) => [...sh.values()].includes(t)));
  assert.equal(balanceTeams(['x'], new Map(), 4).get('x'), 0, 'fewer players than teams');
});

test('PIN hashing', () => {
  const rec = hashPin('4711');
  assert.ok(verifyPin('4711', rec));
  assert.ok(!verifyPin('4712', rec));
  assert.ok(!verifyPin('47', rec));
  assert.ok(!verifyPin(null, rec));
  assert.ok(!JSON.stringify(rec).includes('4711'));
});

test('VIP profiles: hidden, PIN login, remote control', { timeout: 30_000 }, async () => {
  const { host, phones, room } = await setupTable(srv, ['Vera', 'Nils']);
  const [vera, nils] = phones;
  host.send({ t: 'setVip', id: vera.pid, pin: '12' });
  assert.equal((await host.wait((m) => m.t === 'error')).key, 'admin.badPin');
  host.send({ t: 'setVip', id: vera.pid, pin: '2468' });
  const r = await host.wait((m) => m.t === 'room' && m.players.find((p) => p.id === vera.pid)?.vip, 3000, 'vip flag');
  assert.ok(r.players.find((p) => p.id === vera.pid).vip);
  // the VIP phone gets the remote data (code, games), normal phones don't
  const vr = await vera.ws.wait((m) => m.t === 'room' && m.vip, 3000, 'vip room');
  assert.equal(vr.vip.code, room.code);
  assert.ok(vr.vip.games.some((g) => g.id === 'bluff'));
  const nr = await nils.ws.wait((m) => m.t === 'room');
  assert.equal(nr.vip, undefined);
  assert.equal(nr.code, undefined, 'normal phones never see the room code');

  // the remote: select a game and start it
  vera.ws.send({ t: 'vip', cmd: { t: 'select', gameId: 'quiz' } });
  await host.wait((m) => m.t === 'remote' && m.cmd === 'wake', 3000, 'wake');
  vera.ws.send({ t: 'vip', cmd: { t: 'music' } });
  await host.wait((m) => m.t === 'remote' && m.cmd === 'music', 3000, 'music toggle');
  vera.ws.send({ t: 'vip', cmd: { t: 'settings', gameId: 'quiz' } });
  const s = await vera.ws.wait((m) => m.t === 'settings' && m.gameId === 'quiz', 3000, 'settings on phone');
  const sets = s.schema.find((f) => f.key === 'sets').options.map((o) => o.value);
  // non-VIPs can't use the remote
  nils.ws.send({ t: 'vip', cmd: { t: 'start', gameId: 'quiz', settings: { rounds: 1, answerTime: 10, sets } } });
  vera.ws.send({ t: 'vip', cmd: { t: 'deleteProfile', id: nils.pid } }); // not a remote command
  await new Promise((res) => setTimeout(res, 300));
  assert.ok(!host.msgs.some((m) => m.t === 'view' && m.view?.screen === 'game'), 'nils could not start');
  vera.ws.send({ t: 'vip', cmd: { t: 'start', gameId: 'quiz', settings: { rounds: 1, answerTime: 10, sets } } });
  await host.view('intro');
  vera.ws.send({ t: 'vip', cmd: { t: 'abort' } });
  await host.wait((m) => m.t === 'room' && m.phase === 'lobby', 3000, 'aborted');
  const left = (await req('GET', `${srv.P}/api/profile/details`, { cookie: nils.cookie }));
  assert.equal(left.status, 200, 'nils still exists');

  // hidden from the profile picker, plain claim refused, PIN login works
  vera.ws.close();
  await host.wait((m) => m.t === 'room' && !m.players.find((p) => p.id === vera.pid)?.online, 3000, 'vera offline');
  const dev = await newDevice(srv, room.code);
  const free = (await req('GET', `${srv.P}/api/profiles/free`, { cookie: dev })).json.profiles;
  assert.ok(!free.some((p) => p.id === vera.pid), 'VIP hidden');
  assert.equal((await req('POST', `${srv.P}/api/profile/claim`, { cookie: dev, body: { id: vera.pid } })).status, 403);
  assert.equal((await req('POST', `${srv.P}/api/profile/vip`, { cookie: dev, body: { name: 'Vera', pin: '1111' } })).status, 403);
  assert.equal((await req('POST', `${srv.P}/api/profile/vip`, { cookie: dev, body: { name: 'Niemand', pin: '2468' } })).status, 403);
  const ok = await req('POST', `${srv.P}/api/profile/vip`, { cookie: dev, body: { name: 'vera', pin: '2468' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.profile.id, vera.pid);
  assert.equal(ok.json.profile.vip, true);
  // removing VIP makes the profile normal again
  host.send({ t: 'setVip', id: vera.pid, pin: null });
  await host.wait((m) => m.t === 'room' && m.players.every((p) => !p.vip), 3000, 'vip removed');
  nils.ws.close();
  host.close();
});

test('VIP PIN login is rate limited', async () => {
  const host = new Client(`ws://127.0.0.1:${srv.HP}/ws`);
  await host.opened;
  const room = await host.wait((m) => m.t === 'room');
  const dev = await newDevice(srv, room.code);
  let last;
  for (let i = 0; i < 45 && last?.status !== 429; i++) last = await req('POST', `${srv.P}/api/profile/vip`, { cookie: dev, body: { name: 'Vera', pin: '0000' } });
  assert.equal(last.status, 429);
  host.close();
});

test('teams in the lobby and audience mode', { timeout: 30_000 }, async () => {
  const { host, phones } = await setupTable(srv, ['T1', 'T2', 'T3', 'T4', 'T5']);
  host.send({ t: 'select', gameId: 'taboo' });
  const r = await host.wait((m) => m.t === 'room' && m.selectedGame === 'taboo' && m.teams.enabled, 3000, 'team game selected');
  assert.equal(r.teams.count, 2);
  phones[0].ws.send({ t: 'team', team: 1 });
  phones[1].ws.send({ t: 'team', team: 1 });
  phones[2].ws.send({ t: 'team', team: 7 }); // invalid
  await host.wait((m) => m.t === 'room' && m.teams.of[phones[1].pid] === 1, 3000, 'teams picked');
  host.send({ t: 'teamCount', n: 3 });
  await host.wait((m) => m.t === 'room' && m.teams.count === 3, 3000, 'three teams');
  host.send({ t: 'teamCount', n: 2 });
  // T5 only wants to watch
  phones[4].ws.send({ t: 'watch', on: true });
  await host.wait((m) => m.t === 'room' && m.players.find((p) => p.id === phones[4].pid)?.watching, 3000, 'watching');
  host.send({ t: 'settings', gameId: 'taboo' });
  const s = await host.wait((m) => m.t === 'settings' && m.gameId === 'taboo');
  host.send({ t: 'start', gameId: 'taboo', settings: { rounds: 1, turnTime: 30, skipPenalty: false, sets: s.schema.find((f) => f.key === 'sets').options.map((o) => o.value) } });
  const intro = await host.game('intro');
  assert.equal(intro.teams.length, 2);
  assert.deepEqual(intro.teams.map((tm) => tm.members.length).sort(), [2, 2]);
  assert.ok(!intro.teams.some((tm) => tm.members.includes(phones[4].pid)), 'the watcher is not in a team');
  assert.ok(intro.teams.find((tm) => tm.id === 1).members.includes(phones[0].pid), 'choice kept');
  const aud = await phones[4].ws.wait((m) => m.t === 'view' && m.view?.audience, 3000, 'audience view');
  assert.equal(aud.view.screen, 'spectate', 'taboo has no audience view');
  host.send({ t: 'abort' });
  await host.wait((m) => m.t === 'room' && m.phase === 'lobby');
  for (const ph of phones) ph.ws.close();
  host.close();
});
