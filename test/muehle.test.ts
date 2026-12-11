// Mühle: board geometry, rules engine and parallel boards over the network.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, setupTable } from './helpers.ts';
import { MuehleEngine } from '../server/games/muehle/engine.ts';
import { ADJ, MILLS, MILLS_AT, LINES, POINTS, type Side } from '../shared/games/muehle.ts';

test('muehle: board geometry', () => {
  assert.equal(MILLS.length, 16);
  assert.equal(LINES.length, 32);
  for (let i = 0; i < POINTS; i++) {
    assert.equal(MILLS_AT[i].length, 2, `point ${i} is in two mills`);
    for (const j of ADJ[i]) assert.ok(ADJ[j].includes(i), `${i}–${j} symmetric`);
  }
  assert.deepEqual(
    ADJ[1].sort((a, b) => a - b),
    [0, 2, 9],
  );
  assert.deepEqual(
    ADJ[9].sort((a, b) => a - b),
    [1, 8, 10, 17],
  );
  assert.deepEqual(
    ADJ[0].sort((a, b) => a - b),
    [1, 7],
  );
});

/** A board in the moving phase with the given pieces. */
function setup(white: number[], black: number[], { turn = 0 as Side, flying = true } = {}) {
  const g = new MuehleEngine({ flying });
  g.hand = [0, 0];
  for (const p of white) g.cells[p] = 0;
  for (const p of black) g.cells[p] = 1;
  g.turn = turn;
  return g;
}

test('muehle: placing, closing a mill, taking a piece', () => {
  const g = new MuehleEngine();
  assert.equal(g.place(1, 5).ok, false, 'white starts');
  assert.ok(g.place(0, 0).ok);
  assert.deepEqual(g.place(1, 0), { ok: false, error: 'occupied' });
  assert.ok(g.place(1, 8).ok);
  assert.ok(g.place(0, 1).ok);
  assert.ok(g.place(1, 9).ok);
  const r = g.place(0, 2);
  assert.ok(r.ok && r.mill?.length === 3);
  assert.equal(g.removing, true);
  assert.equal(g.turn, 0, 'still white: take a piece first');
  assert.deepEqual(g.act(), { kind: 'remove', from: [8, 9] });
  assert.equal(g.place(1, 3).ok, false);
  assert.ok(g.remove(0, 8).ok);
  assert.equal(g.turn, 1);
  assert.deepEqual(g.hand, [6, 7]);
  assert.equal(g.last.removed, 8);
});

test('muehle: pieces in a mill are protected unless all are', () => {
  // white closes 2-3-4 by moving 5 → 4
  const g = setup([2, 3, 5], [16, 17, 18, 12]);
  const r = g.move(0, 5, 4);
  assert.ok(r.ok && r.mill);
  assert.deepEqual(g.removable(0), [12], 'the mill 16-17-18 is protected');
  assert.deepEqual(g.remove(0, 17), { ok: false, error: 'protected' });
  const all = setup([0, 1], [16, 17, 18]);
  assert.deepEqual(all.removable(0), [16, 17, 18], 'all in mills: any piece');
});

test('muehle: moving along the lines, flying with three', () => {
  const g = setup([0, 9, 20, 13], [4, 6, 22, 15], { flying: true });
  assert.deepEqual(g.act()!.kind, 'move');
  assert.deepEqual(g.move(0, 0, 3), { ok: false, error: 'illegal' });
  assert.ok(g.move(0, 0, 1).ok);
  assert.equal(g.turn, 1);
  const f = setup([0, 9, 20], [4, 6, 22, 15]);
  assert.ok(f.flies(0));
  assert.ok(f.move(0, 0, 18).ok, 'jump anywhere with three');
  const nf = setup([0, 9, 20], [4, 6, 22, 15], { flying: false });
  assert.equal(nf.move(0, 0, 18).ok, false, 'no flying when switched off');
});

test('muehle: losing by pieces and by being blocked', () => {
  // white closes 0-1-2 by moving 3 → 2 and takes – black is down to two
  const p = setup([0, 1, 3], [20, 21, 23]);
  assert.ok(p.move(0, 3, 2).ok);
  assert.ok(p.remove(0, 20).ok);
  assert.deepEqual(p.result, { winner: 0, reason: 'pieces' });
  assert.equal(p.act(), null);
  assert.equal(p.move(1, 21, 20).ok, false, 'game over');

  // black on 0, 2, 4 is boxed in once white moves 13 → 5
  const b = setup([1, 7, 3, 13], [0, 2, 4], { flying: false });
  assert.ok(b.move(0, 13, 5).ok);
  assert.deepEqual(b.result, { winner: 0, reason: 'blocked' });
});

test('muehle: random games always end', () => {
  const reasons = new Map<string, number>();
  for (let n = 0; n < 300; n++) {
    const g = new MuehleEngine({ flying: n % 2 === 0 });
    let steps = 0;
    while (!g.over && steps++ < 3000) {
      const a = g.randomAction()!;
      const r =
        a.a === 'place'
          ? g.place(g.turn, a.p)
          : a.a === 'remove'
            ? g.remove(g.turn, a.p)
            : g.move(g.turn, a.from, a.to);
      assert.ok(r.ok, JSON.stringify(a));
    }
    assert.ok(g.over, 'game ended');
    reasons.set(g.result!.reason, (reasons.get(g.result!.reason) || 0) + 1);
  }
  assert.ok(reasons.size >= 2, JSON.stringify([...reasons]));
});

// -------------------------------------------------------------------- e2e

let srv;
before(async () => {
  srv = await startServer();
});
after(() => srv?.stop());

/** Phones that answer every move request with a random legal move. */
function autoplay(phones) {
  for (const ph of phones) {
    ph.ws.ws.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      if (m.t !== 'view' || m.view?.screen !== 'game' || m.view.data?.screen !== 'play') return;
      const act = m.view.data.act;
      if (!act) return;
      const pick = (a) => a[Math.floor(Math.random() * a.length)];
      if (act.kind === 'place') ph.ws.send({ t: 'game', a: 'place', p: pick(act.to) });
      else if (act.kind === 'remove') ph.ws.send({ t: 'game', a: 'remove', p: pick(act.from) });
      else {
        const from = pick(Object.keys(act.moves));
        ph.ws.send({ t: 'game', a: 'move', from: Number(from), to: pick(act.moves[from]) });
      }
    });
  }
}

test(
  'muehle: random pairs on parallel boards, one sits out, podium after the last board',
  { timeout: 90_000 },
  async () => {
    const { host, phones, by } = await setupTable(srv, ['Ada', 'Ben', 'Cem', 'Dua', 'Eli']);
    host.send({ t: 'start', gameId: 'muehle', settings: { flying: true, moveTime: 30 } });
    const intro = await host.game('intro');
    assert.equal(intro.pairs.length, 2, 'five players: two boards');
    assert.equal(intro.bench.length, 1, 'one sits out');
    const all = new Set([...intro.pairs.flat(), ...intro.bench]);
    assert.equal(all.size, 5);
    const benched = by(intro.bench[0]);
    await benched.ws.game('bench');
    const [w, b] = intro.pairs[0];
    const pi = await by(w).ws.game('intro');
    assert.equal(pi.side, 0);
    assert.equal(pi.opponent, b);

    host.send({ t: 'next' });
    const v = await host.game('play', (d) => d.boards.length === 2);
    assert.deepEqual(
      v.boards.map((x) => x.turn),
      [0, 0],
      'white starts everywhere',
    );
    // a move out of turn is refused
    by(b).ws.send({ t: 'game', a: 'place', p: 0 });
    const err = await by(b).ws.event((e) => e.e === 'error');
    assert.equal(err.error, 'not_your_turn');
    // the first white player places; only their board changes
    by(w).ws.send({ t: 'game', a: 'place', p: 4 });
    const v2 = await host.game('play', (d) => d.boards[0].cells[4] === 0);
    assert.equal(v2.boards[1].cells.filter((c) => c !== null).length, 0);
    assert.equal(v2.boards[0].turn, 1);

    autoplay(phones.filter((p) => p !== benched));
    const done = await host.game('play', (d) => d.done, 60_000, 'all boards decided');
    assert.ok(done.boards.every((x) => x.result));
    host.send({ t: 'next' });
    const podium = await host.view('podium', 5000);
    assert.equal(podium.view.ranking.length, 4, 'the benched player is not ranked');
    assert.ok(podium.view.ranking.every((r) => /Sieg|Remis|Niederlage/.test(r.label)));

    // restart with the same settings: new pairings
    host.send({ t: 'again' });
    const again = await host.game('intro', () => true, 5000, 'restart');
    assert.equal(again.pairs.length, 2);
    host.send({ t: 'lobby' });
    for (const ph of phones) ph.ws.close();
    host.close();
  },
);
