// Demo mode: isolated bot games that anybody can watch without a room code.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, req, openHost } from './helpers.ts';
import { DEMO_SETTINGS, DEMO_MS } from '../server/demo.ts';

let srv;
before(async () => {
  srv = await startServer({ env: { DEMO_STARTS: '40' } });
});
after(() => srv?.stop());

const demo = (game) => new Client(`ws://127.0.0.1:${srv.PP}/ws/demo?game=${game}`);

test('demo games are listed without a room code', async () => {
  const r = await req('GET', `${srv.P}/api/demo`);
  assert.equal(r.status, 200);
  const ids = r.json.games.map((g) => g.id);
  assert.ok(!ids.includes('songs'), 'Song Quiz needs music – no demo');
  assert.deepEqual(new Set(ids), new Set(Object.keys(DEMO_SETTINGS)));
  assert.ok(r.json.games.every((g) => g.name && g.icon));
});

test('unknown games are refused', async () => {
  const c = demo('nope');
  const m = await c.wait((x) => x.t === 'demoEnd');
  assert.equal(m.reason, 'unknown');
  await c.closed;
});

test('every demo game starts and is played by four bots', { timeout: 120_000 }, async () => {
  for (const game of Object.keys(DEMO_SETTINGS)) {
    const c = demo(game);
    await c.opened;
    const info = await c.wait((m) => m.t === 'demo', 5000, `${game} demo`);
    assert.ok(info.endsAt - Date.now() <= DEMO_MS + 1000);
    const room = await c.wait(
      (m) => m.t === 'room' && m.players.length === 4,
      5000,
      `${game} bots`,
    );
    assert.ok(room.players.every((p) => p.id.startsWith('demo-bot-')));
    // the intro is skipped automatically and the game goes on
    await c.wait(
      (m) => m.t === 'view' && m.view?.screen === 'game' && m.view.data.screen !== 'intro',
      12_000,
      `${game} past the intro`,
    );
    c.close();
    await c.closed;
    await new Promise((r) => setTimeout(r, 200));
  }
  // the real room never saw any of it
  const host = await openHost(srv);
  await host.opened;
  const real = await host.wait((m) => m.t === 'room');
  assert.equal(real.players.length, 0);
  assert.equal(real.phase, 'lobby');
  host.close();
});

test('a demo ends on its own within the time limit', { timeout: DEMO_MS + 20_000 }, async () => {
  const c = demo('quiz');
  await c.opened;
  const t0 = Date.now();
  const end = await c.wait((m) => m.t === 'demoEnd', DEMO_MS + 10_000, 'demo end');
  assert.ok(['done', 'time'].includes(end.reason), end.reason);
  assert.ok(Date.now() - t0 <= DEMO_MS + 8_000);
  await c.closed.catch(() => {});
});

test('demo starts are rate limited per IP', async () => {
  let last;
  for (let i = 0; i < 45 && last?.reason !== 'too_many'; i++) {
    const c = demo('nope');
    last = await c.wait((m) => m.t === 'demoEnd');
    await c.closed;
  }
  assert.equal(last.reason, 'too_many');
});
