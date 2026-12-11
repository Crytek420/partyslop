import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, setupTable, type Client, type Msg, type TestServer } from './helpers.ts';
import { makeDeck, SYMBOLS, MAX_PAIRS } from '../server/games/memory/index.ts';

let srv: TestServer;
before(async () => {
  srv = await startServer();
});
after(() => srv?.stop());

test('memory deck: every symbol exactly twice', () => {
  assert.ok(SYMBOLS.length >= MAX_PAIRS, 'enough symbols for the max number of pairs');
  const deck = makeDeck(12);
  assert.equal(deck.length, 24);
  const counts = new Map<string, number>();
  for (const s of deck) counts.set(s, (counts.get(s) || 0) + 1);
  assert.equal(counts.size, 12);
  assert.ok([...counts.values()].every((n) => n === 2));
});

const downIdx = (v: Msg) =>
  v.cards.map((c: Msg, i: number) => (c.state === 'down' ? i : -1)).filter((i: number) => i >= 0);

/**
 * Plays a board to the end. `actor(view)` returns the phone that flips next. Learns the cards as
 * they show up and then plays perfectly; misses are skipped with "Weiter". Calls `onMiss` after
 * every miss with the views before and after.
 */
async function playOut(
  host: Client,
  start: Msg,
  actor: (v: Msg) => Client,
  onMiss?: (before: Msg, after: Msg) => void | Promise<void>,
) {
  const known = new Map<number, string>();
  let v = start;
  for (let guard = 0; !v.done && guard < 200; guard++) {
    const down = downIdx(v);
    const pairOf = (sym: string, not: number) =>
      down.find((i: number) => i !== not && known.get(i) === sym);
    const first =
      down.find((i: number) => known.has(i) && pairOf(known.get(i)!, i) !== undefined) ??
      down.find((i: number) => !known.has(i)) ??
      down[0];
    const ws = actor(v);
    ws.send({ t: 'game', a: 'flip', i: first });
    v = await host.game('board', (d) => d.cards[first].state === 'up');
    known.set(first, v.cards[first].sym);
    const second =
      pairOf(v.cards[first].sym, first) ??
      down.find((i: number) => i !== first && !known.has(i)) ??
      down.find((i: number) => i !== first);
    actor(v).send({ t: 'game', a: 'flip', i: second });
    v = await host.game('board', (d) => d.cards[second].state !== 'down');
    known.set(second, v.cards[second].sym);
    if (v.cards[second].state === 'up') {
      const beforeMiss = v;
      assert.equal(v.endsAt, 0, 'the timer pauses while a miss is shown');
      host.send({ t: 'next' });
      v = await host.game(
        'board',
        (d) => d.cards[first].state === 'down' && d.cards[second].state === 'down',
      );
      await onMiss?.(beforeMiss, v);
    } else {
      assert.equal(v.cards[first].state, 'gone');
    }
  }
  assert.ok(v.done, 'all pairs found');
  return v;
}

test(
  'memory free-for-all: a miss passes the turn, only the player at turn may flip',
  { timeout: 60_000 },
  async () => {
    const { host, phones, by } = await setupTable(srv, ['M1', 'M2', 'M3']);
    host.send({ t: 'select', gameId: 'memory' });
    const room = await host.wait((m) => m.t === 'room' && m.selectedGame === 'memory');
    assert.equal(room.teams.optional, true);
    assert.equal(room.teams.enabled, false, 'free-for-all by default');
    host.send({ t: 'start', gameId: 'memory', settings: { pairs: 5, turnTime: 30 } });
    const intro = await host.game('intro');
    assert.equal(intro.mode, 'ffa');
    assert.equal(intro.pairs, 5);
    host.send({ t: 'next' });
    const b = await host.game('board', (d) => !!d.turnPid);
    assert.equal(b.cards.length, 10);
    assert.ok(
      b.cards.every((c: Msg) => c.state === 'down' && c.sym === null),
      'face-down cards are not sent',
    );
    // somebody else tries to flip → ignored
    const other = phones.find((p) => p.pid !== b.turnPid)!;
    other.ws.send({ t: 'game', a: 'flip', i: 0 });
    const pv = await by(b.turnPid).ws.game('board', (d) => d.myTurn);
    assert.equal(pv.myTurn, true);
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(
      !host.msgs.some((m) => m.t === 'view' && m.view?.data?.cards?.[0]?.state === 'up'),
      'not your turn',
    );

    const events: string[] = [];
    host.ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      if (m.t === 'gameEvent') events.push(m.data.e);
    });
    let misses = 0;
    const end = await playOut(
      host,
      b,
      (v) => by(v.turnPid).ws,
      (before, afterMiss) => {
        misses++;
        assert.notEqual(afterMiss.turnPid, before.turnPid, 'next player after a miss');
      },
    );
    assert.ok(misses >= 1, 'learning the cards costs at least one miss');
    assert.ok(
      events.includes('miss') && !events.includes('timeout'),
      'a wrong pair is no timeout (no sad sound on the TV)',
    );
    assert.equal(
      end.players.reduce((s: number, p: Msg) => s + p.score, 0),
      5,
    );
    host.send({ t: 'next' });
    const pod = await host.view('podium', 8000);
    assert.equal(pod.view.teams, null);
    assert.equal(
      pod.view.ranking.reduce((s: number, r: Msg) => s + r.score, 0),
      5,
    );
    host.send({ t: 'lobby' });
    for (const ph of phones) ph.ws.close();
    host.ws.close();
  },
);

test(
  'memory: letting the time run out sends "timeout" and passes the turn',
  { timeout: 30_000 },
  async () => {
    const { host, phones } = await setupTable(srv, ['O1', 'O2']);
    host.send({ t: 'select', gameId: 'memory' });
    await host.wait((m) => m.t === 'room' && m.selectedGame === 'memory');
    host.send({ t: 'start', gameId: 'memory', settings: { pairs: 4, turnTime: 10 } });
    await host.game('intro');
    host.send({ t: 'next' });
    const b = await host.game('board', (d) => !!d.turnPid);
    await host.event((e) => e.e === 'timeout', 13_000, 'timeout event');
    const next = await host.game('board', (d) => d.turnPid && d.turnPid !== b.turnPid);
    assert.notEqual(next.turnPid, b.turnPid);
    host.send({ t: 'lobby' });
    for (const ph of phones) ph.ws.close();
    host.ws.close();
  },
);

test(
  'memory teams: any team member may flip, a miss switches teams',
  { timeout: 60_000 },
  async () => {
    const { host, phones, by } = await setupTable(srv, ['T1', 'T2', 'T3', 'T4']);
    host.send({ t: 'select', gameId: 'memory' });
    await host.wait((m) => m.t === 'room' && m.selectedGame === 'memory');
    host.send({ t: 'teamMode', on: true });
    const r = await host.wait((m) => m.t === 'room' && m.teams.enabled, 3000, 'teams on');
    assert.equal(r.teams.count, 2);
    assert.equal(r.teams.min, 2);
    assert.equal(r.teams.max, 2);
    phones[0].ws.send({ t: 'team', team: 0 });
    phones[1].ws.send({ t: 'team', team: 0 });
    phones[2].ws.send({ t: 'team', team: 1 });
    phones[3].ws.send({ t: 'team', team: 1 });
    await host.wait(
      (m) => m.t === 'room' && m.teams.of[phones[3].pid] === 1 && m.teams.of[phones[0].pid] === 0,
      3000,
      'teams',
    );
    host.send({ t: 'start', gameId: 'memory', settings: { pairs: 4, turnTime: 30 } });
    const intro = await host.game('intro');
    assert.equal(intro.mode, 'teams');
    assert.equal(intro.teams.length, 2);
    host.send({ t: 'next' });
    const b = await host.game('board', (d) => d.turnTeam !== null);
    const team = (id: number) => phones.filter((p, i) => (i < 2 ? 0 : 1) === id);
    const [a1, a2] = team(b.turnTeam);
    const rival = team(1 - b.turnTeam)[0];
    rival.ws.send({ t: 'game', a: 'flip', i: 0 });
    // two different members of the team at turn flip one card each
    a1.ws.send({ t: 'game', a: 'flip', i: 1 });
    const v1 = await host.game('board', (d) => d.cards[1].state === 'up');
    assert.equal(v1.cards[0].state, 'down', 'the other team may not flip');
    const second = v1.cards.findIndex((c: Msg, i: number) => i > 1 && c.state === 'down');
    a2.ws.send({ t: 'game', a: 'flip', i: second });
    const v2 = await host.game('board', (d) => d.cards[second].state !== 'down');
    let cur = v2;
    if (v2.cards[second].state === 'up') {
      host.send({ t: 'next' });
      cur = await host.game('board', (d) => d.cards[1].state === 'down');
      assert.equal(cur.turnTeam, 1 - b.turnTeam, 'a miss switches teams');
    } else {
      assert.equal(v2.turnTeam, b.turnTeam, 'a pair: the team goes again');
      assert.equal(v2.teams.find((tm: Msg) => tm.id === b.turnTeam).score, 1);
    }
    // any member of the team at turn plays on (alternating)
    let flip = 0;
    const end = await playOut(host, cur, (v) => team(v.turnTeam)[flip++ % 2].ws);
    assert.equal(
      end.teams.reduce((s: number, tm: Msg) => s + tm.score, 0),
      4,
    );
    host.send({ t: 'next' });
    const pod = await host.view('podium', 8000);
    assert.equal(pod.view.teams.length, 2);
    // switching back to free-for-all
    host.send({ t: 'lobby' });
    host.send({ t: 'teamMode', on: false });
    await host.wait(
      (m) => m.t === 'room' && m.phase === 'lobby' && !m.teams.enabled,
      3000,
      'teams off',
    );
    for (const ph of phones) ph.ws.close();
    host.ws.close();
    void by;
  },
);
