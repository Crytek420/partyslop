// Lost connections (reconnect grace period), idle detection of phones in the background and the
// host pausing a running game.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, setupTable, schemaOf, type TestServer } from './helpers.ts';

let srv: TestServer;
let idleSrv: TestServer;
before(async () => {
  srv = await startServer({ env: { RECONNECT_GRACE: '2' } });
  // background phones: no heartbeats for longer than IDLE_TIMEOUT must not count as idle
  idleSrv = await startServer({ env: { IDLE_TIMEOUT: '1', AWAY_TIMEOUT: '0' } });
});
after(async () => {
  await srv?.stop();
  await idleSrv?.stop();
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const phoneWs = (s: TestServer, cookie: string) => new Client(`ws://127.0.0.1:${s.PP}/ws`, cookie);
const playerIn = (m: any, pid: string) => m.players.find((p: any) => p.id === pid);

test('a phone that loses its connection keeps its place in the lobby for the grace period', async () => {
  const { host, phones } = await setupTable(srv, ['Anna', 'Ben']);
  const [anna] = phones;

  // connection lost: still listed, marked as reconnecting
  anna.ws.close();
  const r1 = await host.wait(
    (m) => m.t === 'room' && playerIn(m, anna.pid)?.reconnecting === true,
    3000,
    'reconnecting',
  );
  assert.equal(playerIn(r1, anna.pid).online, false);

  // back within the grace period: online again, without the "joined" fanfare
  host.msgs = [];
  const again = phoneWs(srv, anna.cookie);
  await again.opened;
  const r2 = await host.wait(
    (m) => m.t === 'room' && playerIn(m, anna.pid)?.online === true,
    3000,
    'back online',
  );
  assert.equal(playerIn(r2, anna.pid).reconnecting, false);
  await sleep(100);
  assert.ok(!host.msgs.some((m) => m.t === 'joined'), 'no joined message for a returning phone');

  // gone for longer than the grace period: removed from the lobby
  again.close();
  await host.wait(
    (m) => m.t === 'room' && playerIn(m, anna.pid)?.reconnecting === true,
    3000,
    'reconnecting again',
  );
  await host.wait((m) => m.t === 'room' && !playerIn(m, anna.pid), 4000, 'removed after grace');

  host.close();
  phones[1].ws.close();
});

test('kicked players leave at once (no grace period)', async () => {
  const { host, phones } = await setupTable(srv, ['Cleo', 'Dan']);
  const [cleo] = phones;
  host.send({ t: 'kick', id: cleo.pid });
  assert.equal(await cleo.ws.closed, 4002);
  const r = await host.wait(
    (m) => m.t === 'room' && !playerIn(m, cleo.pid),
    3000,
    'kicked player gone',
  );
  assert.ok(!r.players.some((p: any) => p.reconnecting));
  host.close();
  phones[1].ws.close();
});

test('a phone in the background is not taken out for missing heartbeats', async () => {
  const { host, phones } = await setupTable(idleSrv, ['Eva', 'Finn']);
  const [eva, finn] = phones;
  // Eva switches to another app (Android freezes the tab: no more heartbeats)
  eva.ws.send({ t: 'hb', v: false });
  const closed = await Promise.race([eva.ws.closed, sleep(3500).then(() => null)]);
  assert.equal(closed, null, 'background phone stays connected');
  // Finn's phone is in the foreground but silent: idle as before
  assert.equal(await Promise.race([finn.ws.closed, sleep(4000).then(() => null)]), 4003);
  host.close();
  eva.ws.close();
});

test('the host pauses a game: timers stand still, input is ignored, deadlines move on resume', async () => {
  const { host, phones, room } = await setupTable(srv, ['Gina', 'Hugo']);
  const [gina] = phones;

  // nothing to pause in the lobby (ignored)
  assert.equal(room.paused, false);
  assert.equal(room.pausable, false);
  host.send({ t: 'pause' });

  const sets = (await schemaOf(host, 'quiz')).find((f: any) => f.key === 'sets');
  host.send({
    t: 'start',
    gameId: 'quiz',
    settings: { rounds: 1, answerTime: 10, sets: sets.options.map((o: any) => o.value) },
  });
  const started = await host.wait((m) => m.t === 'room' && m.phase === 'game', 3000, 'game room');
  assert.equal(started.pausable, true);
  assert.equal(started.paused, false, 'the pause in the lobby was ignored');
  await host.view('intro');
  host.send({ t: 'next' });
  const q = (await host.view('question')).view.data;
  await gina.ws.view('question');

  host.send({ t: 'pause' });
  await host.wait((m) => m.t === 'room' && m.paused === true, 3000, 'paused (TV)');
  await gina.ws.wait((m) => m.t === 'room' && m.paused === true, 3000, 'paused (phone)');

  // while paused: answers and "next" are ignored
  host.msgs = [];
  gina.ws.msgs = [];
  gina.ws.send({ t: 'game', a: 'answer', value: 42 });
  host.send({ t: 'next' });
  await sleep(1200);
  assert.ok(
    !gina.ws.msgs.some((m) => m.t === 'view' && m.view.data?.submitted),
    'no answer while paused',
  );
  assert.ok(
    !host.msgs.some((m) => m.t === 'view' && m.view?.data?.screen === 'reveal'),
    'no reveal while paused',
  );

  // resume: the views come again with the deadline moved by the paused time
  host.send({ t: 'resume' });
  const hv = (await host.view('question')).view.data;
  assert.ok(hv.endsAt - q.endsAt >= 1100, `deadline moved (${hv.endsAt - q.endsAt} ms)`);
  const pv = (await gina.ws.view('question')).view.data;
  assert.equal(pv.endsAt, hv.endsAt);
  await host.wait((m) => m.t === 'room' && m.paused === false, 3000, 'running again');

  // playing works again
  gina.ws.send({ t: 'game', a: 'answer', value: 42 });
  await gina.ws.wait(
    (m) => m.t === 'view' && m.view.data?.submitted === true,
    3000,
    'answer after resume',
  );

  // abort while paused: back in the lobby, not paused
  host.send({ t: 'pause' });
  await host.wait((m) => m.t === 'room' && m.paused === true, 3000, 'paused again');
  host.send({ t: 'abort' });
  const back = await host.wait((m) => m.t === 'room' && m.phase === 'lobby', 3000, 'lobby');
  assert.equal(back.paused, false);

  host.close();
  for (const ph of phones) ph.ws.close();
});
