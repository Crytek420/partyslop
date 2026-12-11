// Card game layer + Dummkopf (Durak) rules.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createDeck, sortHand, takeFromHand, CheatLog, isCard } from '../server/cards.ts';
import { DurakEngine, beats } from '../server/games/durak/engine.ts';
import { startServer, setupTable } from './helpers.ts';

/** A full 36-card deck that deals the given hands (2 players) and has `trump` at the bottom. */
function deckFor(a, b, trump) {
  const used = new Set([...a, ...b, trump]);
  const rest = createDeck({ minRank: 6 }).filter((c) => !used.has(c));
  const deal: string[] = [];
  for (let i = 0; i < 6; i++) deal.push(a[i], b[i]);
  return [...deal, ...rest, trump];
}

test('deck and hand helpers', () => {
  assert.equal(createDeck({ minRank: 6 }).length, 36);
  assert.equal(createDeck().length, 52);
  assert.ok(createDeck({ jokers: 2 }).every(isCard));
  assert.deepEqual(
    sortHand(['14D', '6H', '7S', '10H'], 'H'),
    ['7S', '14D', '6H', '10H'],
    'trumps last',
  );
  const h = ['6H', '7H', '6H'];
  assert.equal(takeFromHand(h, ['6H', '8H']), false);
  assert.deepEqual(h, ['6H', '7H', '6H'], 'unchanged on failure');
  assert.ok(takeFromHand(h, ['6H', '6H']));
  assert.deepEqual(h, ['7H']);
});

test('cheat log', () => {
  const log = new CheatLog();
  let undone = 0;
  log.record({ pid: 'a', legal: true });
  log.record({ pid: 'b', legal: false, undo: () => undone++ });
  assert.equal(log.accuse('b').caught, null, 'you cannot accuse yourself');
  assert.equal(log.accuse('a').caught!.pid, 'b');
  assert.equal(undone, 1);
  assert.equal(log.accuse('a').caught, null, 'already caught');
  log.record({ pid: 'a', legal: false });
  assert.equal(log.close().length, 1, 'got away');
  assert.equal(log.openCheats().length, 0);
});

test('durak: beating rules', () => {
  assert.ok(beats('7C', '9C', 'D'));
  assert.ok(!beats('9C', '7C', 'D'));
  assert.ok(!beats('7C', '14H', 'D'), 'other suit');
  assert.ok(beats('14C', '6D', 'D'), 'trump beats non-trump');
  assert.ok(!beats('7D', '6D', 'D'));
});

test('durak: a legal bout', () => {
  const A = ['6H', '7H', '8H', '9C', '10C', '11S'];
  const B = ['7C', '12H', '6C', '13D', '14H', '8S'];
  const g = new DurakEngine(['a', 'b'], { deck: deckFor(A, B, '6D') });
  assert.equal(g.trump, 'D');
  assert.equal(g.attacker, 'b', 'lowest trump starts');
  assert.equal(g.defender, 'a');
  assert.equal(g.deck.length, 24);
  assert.equal(g.attack('a', ['6H']).error, 'not_attacker');
  assert.equal(g.pass('b').error, 'must_lead');
  assert.equal(g.attack('b', ['7C', '6C']).error, 'illegal', 'lead with one rank only');
  assert.ok(g.attack('b', ['7C']).ok);
  assert.deepEqual(g.legalCards('a'), ['9C', '10C']);
  assert.deepEqual(g.legalCards('b'), [], 'nothing with a 7');
  assert.equal(g.defend('a', 0, '10C').ok, true);
  assert.equal(g.attack('b', ['6C']).error, 'illegal', 'rank not on the table');
  assert.ok(!g.boutDone());
  assert.ok(g.pass('b').ok);
  assert.ok(g.boutDone());
  const r = g.endBout();
  assert.ok(r.ok);
  assert.deepEqual(
    r.ev.map((e) => e.e),
    ['beaten', 'bout'],
  );
  assert.equal(g.discard.length, 2);
  assert.equal(g.attacker, 'a', 'the defender attacks next');
  assert.equal(g.hand('a').length, 6);
  assert.equal(g.hand('b').length, 6);
  assert.equal(g.deck.length, 22);
});

test('durak: take, throw in while taking, refill order', () => {
  const A = ['6H', '7H', '8H', '9C', '10C', '11S'];
  const B = ['7C', '12H', '6C', '13D', '14H', '8S'];
  const g = new DurakEngine(['a', 'b'], { deck: deckFor(A, B, '6D') });
  g.attack('b', ['14H']);
  assert.deepEqual(g.legalCards('a'), [], 'nothing beats the ace of hearts (no trumps)');
  assert.ok(g.take('a').ok);
  assert.ok(g.attack('b', ['14H']).error, 'card is not in hand anymore');
  assert.ok(g.pass('b').ok);
  assert.ok(g.boutDone());
  const r = g.endBout();
  assert.equal(r.ev![0].e, 'took');
  assert.equal(g.hand('a').length, 7);
  assert.equal(g.attacker, 'b', 'after taking the defender is skipped');
});

/** A full 36-card deck that deals the given hands round-robin and has `trump` at the bottom. */
function deckForAll(hands: string[][], trump: string) {
  const used = new Set([...hands.flat(), trump]);
  const rest = createDeck({ minRank: 6 }).filter((c) => !used.has(c));
  const deal: string[] = [];
  for (let i = 0; i < 6; i++) for (const h of hands) deal.push(h[i]);
  return [...deal, ...rest, trump];
}

test('durak: schieben (pushing the attack on)', () => {
  const A = ['6D', '7H', '8C', '9C', '10C', '11C'];
  const B = ['7S', '7C', '8S', '9S', '10S', '11S'];
  const C = ['6C', '12C', '13C', '14C', '12S', '13S'];
  const deck = deckForAll([A, B, C], '14D');

  const off = new DurakEngine(['a', 'b', 'c'], { deck });
  off.attack('a', ['7H']);
  assert.deepEqual(off.transferCards('b'), [], 'not without the setting');
  assert.equal(off.transfer('b', '7S').error, 'no_schieben');

  const g = new DurakEngine(['a', 'b', 'c'], { deck, schieben: true });
  assert.equal(g.attacker, 'a', 'lowest trump starts');
  assert.deepEqual(g.transferCards('b'), [], 'nothing on the table yet');
  assert.ok(g.attack('a', ['7H']).ok);
  assert.deepEqual(g.transferCards('b'), ['7S', '7C']);
  assert.deepEqual(g.legalCards('b'), ['7S', '7C'], 'pushing counts as a legal card');
  assert.equal(g.transfer('a', '7S').error, 'not_defender');
  assert.equal(g.transfer('b', '8S').error, 'cant_transfer', 'other rank');
  const r = g.transfer('b', '7S');
  assert.ok(r.ok);
  assert.deepEqual(r.ev, [{ e: 'transfer', pid: 'b', card: '7S', to: 'c' }]);
  assert.equal(g.attacker, 'b', 'the pusher becomes the attacker');
  assert.equal(g.defender, 'c');
  assert.deepEqual(
    g.table.map((t) => t.a),
    ['7H', '7S'],
    'the cards stay on the table',
  );
  assert.equal(g.limit, 6);
  // b pushes again around the table (c has no 7): a may throw in, b too (same rank)
  assert.deepEqual(g.transferCards('c'), []);
  assert.deepEqual(g.legalCards('b'), ['7C']);
  assert.ok(g.attack('b', ['7C']).ok);
  // c can't beat the hearts → takes everything
  assert.ok(g.take('c').ok);
  assert.ok(g.pass('a').ok);
  assert.ok(g.pass('b').ok);
  assert.ok(g.boutDone());
  const end = g.endBout();
  assert.equal(end.ev![0].e, 'took');
  assert.equal(g.hand('c').length, 9);
  assert.equal(g.attacker, 'a', 'after c took, the next one after c attacks');
});

test('durak: schieben only before anything is beaten and if the next one can hold it', () => {
  const A = ['6D', '7H', '8C', '9C', '10C', '11C'];
  const B = ['7S', '8H', '8S', '9S', '10S', '11S'];
  const C = ['6C', '12C', '13C', '14C', '12S', '13S'];
  const g = new DurakEngine(['a', 'b', 'c'], {
    deck: deckForAll([A, B, C], '14D'),
    schieben: true,
  });
  g.attack('a', ['7H']);
  assert.ok(g.defend('b', 0, '8H').ok);
  assert.deepEqual(g.transferCards('b'), [], 'already beaten one');

  const h = new DurakEngine(['a', 'b', 'c'], {
    deck: deckForAll([A, B, C], '14D'),
    schieben: true,
  });
  h.attack('a', ['7H']);
  h.hand('c').splice(1); // c only holds one card: two cards on the table would be too many
  assert.deepEqual(h.transferCards('b'), []);
  assert.equal(h.transfer('b', '7S').error, 'cant_transfer');

  // two players: pushing goes back to the attacker
  const P = ['6D', '7H', '8C', '9C', '10C', '11C'];
  const Q = ['7S', '8H', '8S', '9S', '10S', '11S'];
  const two = new DurakEngine(['p', 'q'], { deck: deckFor(P, Q, '14D'), schieben: true });
  two.attack('p', ['7H']);
  assert.ok(two.transfer('q', '7S').ok);
  assert.equal(two.attacker, 'q');
  assert.equal(two.defender, 'p');
});

test('durak: cheating, accusations and penalties', () => {
  const A = ['6H', '7H', '8H', '9C', '10C', '11S'];
  const B = ['7C', '12H', '6C', '13D', '14H', '8S'];
  const g = new DurakEngine(['a', 'b'], { deck: deckFor(A, B, '6D'), cheating: true });
  assert.ok(g.attack('b', ['7C']).ok);
  // a defends 7♣ with 6♥ – illegal, but allowed in cheat mode
  assert.ok(g.defend('a', 0, '6H').ok);
  assert.equal(g.cheats.openCheats().length, 1);
  const deckBefore = g.deck.length;
  const r = g.accuse('b');
  assert.equal(r.ev![0].e, 'caught');
  assert.equal(r.ev![0].pid, 'a');
  assert.equal(g.table[0].d, null, 'the defense is undone');
  assert.ok(g.hand('a').includes('6H'));
  assert.equal(g.hand('a').length, 6 + 1, 'card back + penalty card');
  assert.equal(g.deck.length, deckBefore - 1);
  // false alarm costs the accuser
  const f = g.accuse('a');
  assert.equal(f.ev![0].e, 'false_alarm');
  assert.equal(g.hand('a').length, 8);
  // b throws in a rank that is not on the table and gets away with it
  assert.ok(g.attack('b', ['12H']).ok);
  assert.ok(g.take('a').ok);
  assert.ok(g.pass('b').ok);
  const end = g.endBout();
  assert.ok(end.ev!.some((e) => e.e === 'got_away' && e.cheats[0].pid === 'b'));
  // without cheating mode nobody can accuse
  const honest = new DurakEngine(['a', 'b'], { deck: deckFor(A, B, '6D') });
  assert.equal(honest.accuse('a').error, 'no_cheating');
});

test('durak: game over, ranking, draw', () => {
  // tiny deck: everything is trump (spades)
  const g = new DurakEngine(['a', 'b'], { deck: ['6S', '7S', '14S', '13S'] });
  assert.deepEqual(g.hand('a'), ['6S', '14S']);
  assert.equal(g.attacker, 'a');
  g.attack('a', ['6S']);
  g.defend('b', 0, '7S');
  g.pass('a');
  g.endBout();
  assert.equal(g.attacker, 'b');
  g.attack('b', ['13S']);
  g.take('a');
  assert.ok(g.boutDone(), 'b has no cards left to throw in');
  const r = g.endBout();
  assert.ok(r.ev!.some((e) => e.e === 'out' && e.pids[0] === 'b'));
  assert.ok(g.over);
  assert.equal(g.durak, 'a');
  assert.deepEqual(g.ranking(), [
    { pid: 'b', rank: 1 },
    { pid: 'a', rank: 2 },
  ]);

  const d = new DurakEngine(['a', 'b'], { deck: ['6S', '7S', '14S', '13S'] });
  d.attack('a', ['6S']);
  d.defend('b', 0, '7S');
  d.pass('a');
  d.endBout();
  d.attack('b', ['13S']);
  d.defend('a', 0, '14S');
  assert.ok(d.boutDone());
  d.endBout();
  assert.ok(d.over);
  assert.equal(d.durak, null, 'both out at once: no Dummkopf');
  assert.deepEqual(
    d.ranking().map((x) => x.rank),
    [1, 1],
  );
});

// -------------------------------------------------------------------- e2e

let srv;
before(async () => {
  srv = await startServer();
});
after(() => srv?.stop());

test('dummkopf: full flow over the network with cheating', { timeout: 60_000 }, async () => {
  const { host, phones, by } = await setupTable(srv, ['Kai', 'Lou', 'Mo']);
  host.send({ t: 'start', gameId: 'durak', settings: { cheating: true, actionTime: 30 } });
  const intro = await host.game('intro');
  assert.equal(intro.players, 3);
  const pIntro = await phones[0].ws.game('intro');
  assert.equal(pIntro.hand.length, 6);
  host.send({ t: 'next' });
  let v = await host.game('table', (d) => d.table.length === 0 && d.attacker);
  assert.ok(!JSON.stringify(v).includes('"hand"'), 'the TV never sees hands');
  const att = by(v.attacker);
  const def = by(v.defender);
  const third = phones.find((p) => p !== att && p !== def);
  const av = await att.ws.game('table', (d) => d.canAttack);
  assert.equal(av.hand.length, 6);
  att.ws.send({ t: 'game', a: 'attack', cards: [av.hand[0]] });
  v = await host.game('table', (d) => d.table.length === 1);
  // the defender plays a card that does not beat it (cheat), the third player calls it out
  const dv = await def.ws.game('table', (d) => d.table.length === 1);
  const bad = dv.hand.find((c) => !dv.legal.includes(c));
  if (bad) {
    def.ws.send({ t: 'game', a: 'defend', i: 0, card: bad });
    await host.game('table', (d) => d.table[0].d === bad);
    third!.ws.send({ t: 'game', a: 'accuse' });
    const ev = await host.event((e) => e.e === 'caught');
    assert.equal(ev.pid, def.pid);
    v = await host.game('table', (d) => d.table[0].d === null);
    assert.equal(v.seats.find((s) => s.pid === def.pid).n, 7, 'card back + penalty');
  }
  // the defender takes, the attackers are done → next bout
  def.ws.send({ t: 'game', a: 'take' });
  await host.game('table', (d) => d.taking);
  att.ws.send({ t: 'game', a: 'pass' });
  third!.ws.send({ t: 'game', a: 'pass' });
  const next = await host.game('table', (d) => d.bout === 2, 8000, 'bout 2');
  assert.notEqual(next.attacker, def.pid, 'the defender who took is skipped');
  // "Weiter" makes the slow player's move automatically (lead the lowest card)
  host.send({ t: 'next' });
  await host.game('table', (d) => d.bout === 2 && d.table.length === 1, 5000, 'auto lead');
  host.send({ t: 'abort' });
  for (const ph of phones) ph.ws.close();
  host.close();
});
