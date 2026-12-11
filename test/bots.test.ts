// Lobby bots: the host adds bots to try out games (server/lobbybots.ts).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startServer,
  setupTable,
  schemaOf,
  req,
  adminReq,
  type Msg,
  type TestServer,
} from './helpers.ts';

let srv: TestServer;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv?.stop();
});

const bots = (m: Msg) => (m.players as Msg[]).filter((p) => p.bot && p.online);

test('the host adds and removes bots; they never show up as profiles', async () => {
  const { host, phones } = await setupTable(srv, ['BotFreundin']);
  host.send({ t: 'addBot' });
  host.send({ t: 'addBot' });
  const r = await host.wait((m) => m.t === 'room' && bots(m).length === 2, 3000, 'two bots');
  const [b1, b2] = bots(r);
  assert.notEqual(b1.name, b2.name);
  assert.match(b1.name, /🤖/);
  assert.ok(r.players.some((p: Msg) => p.name === 'BotFreundin' && !p.bot));

  // not in the profile picker, the admin list or the name check
  const free = (await req('GET', `${srv.P}/api/profiles/free`, { cookie: phones[0].cookie })).json
    .profiles;
  assert.ok(!free.some((p: Msg) => p.id.startsWith('bot-')));
  const admin = (await adminReq(srv, 'GET', '/api/admin/overview')).json;
  assert.ok(!admin.profiles.some((p: Msg) => p.id === b1.id));

  // capped
  for (let i = 0; i < 10; i++) host.send({ t: 'addBot' });
  await host.wait((m) => m.t === 'room' && bots(m).length === 8, 3000, 'eight bots');
  await new Promise((res) => setTimeout(res, 200));
  assert.ok(!host.msgs.some((m) => m.t === 'room' && bots(m).length > 8));

  host.send({ t: 'removeBot', id: b1.id });
  const after1 = await host.wait(
    (m) => m.t === 'room' && bots(m).length === 7,
    3000,
    'one removed',
  );
  assert.ok(!after1.players.some((p: Msg) => p.id === b1.id));
  host.close();
  phones[0].ws.close();
});

test('bots play along and leave when the lobby closes', async () => {
  const { host, phones } = await setupTable(srv, ['BotSpielerin']);
  host.send({ t: 'addBot' });
  host.send({ t: 'addBot' });
  const r = await host.wait((m) => m.t === 'room' && bots(m).length === 2, 3000, 'two bots');
  const botIds = bots(r).map((p: Msg) => p.id);
  const sets = (await schemaOf(host, 'quiz'))
    .find((f) => f.key === 'sets')
    .options.filter((o: Msg) => !o.custom)
    .map((o: Msg) => o.value);
  host.send({ t: 'start', gameId: 'quiz', settings: { rounds: 1, answerTime: 15, sets } });
  const started = await host.wait((m) => m.t === 'room' && m.phase === 'game', 5000, 'game');
  assert.ok(
    botIds.every((id: string) => started.players.find((p: Msg) => p.id === id)?.playing),
    'bots are players',
  );
  await host.game('intro');
  host.send({ t: 'next' });
  // the bots answer the question on their own
  await host.game(
    'question',
    (d) => botIds.every((id: string) => d.answered.includes(id)),
    12000,
    'bots answered',
  );

  host.send({ t: 'closeLobby' });
  assert.equal(await phones[0].ws.closed, 4004);
});
