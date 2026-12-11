import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, setupTable, schemaOf } from './helpers.ts';
import { parseYear, parseZeitFile, loadZeitSets } from '../server/games/zeitstrahl/index.ts';
import { decadeOf } from '../shared/games/zeitstrahl.ts';

test('zeitstrahl: years with and without BC', () => {
  assert.equal(parseYear('1939'), 1939);
  assert.equal(parseYear('44 v. Chr.'), -44);
  assert.equal(parseYear('44 v.Chr.'), -44);
  assert.equal(parseYear('753 BC'), -753);
  assert.equal(parseYear('-490'), -490);
  assert.ok(Number.isNaN(parseYear('neunzehnhundert')));
  assert.equal(decadeOf(1989), 1980);
  assert.equal(decadeOf(-44), -50);
});

test('zeitstrahl: event files parse, errors are reported', () => {
  const f = parseZeitFile(
    '@titel: Test\n@icon: ⏳\nBeginn des Zweiten Weltkriegs | 1939 | Polen\nCaesar | 44 v. Chr.\nOhne Jahr\nKaputt | irgendwann\n | 1900\nNull | 0\n',
  );
  assert.equal(f.title, 'Test');
  assert.deepEqual(
    f.events.map((e) => [e.text, e.year, e.info]),
    [
      ['Beginn des Zweiten Weltkriegs', 1939, 'Polen'],
      ['Caesar', -44, ''],
    ],
  );
  assert.equal(f.errors.length, 4);
});

test('zeitstrahl: built-in event lists are valid and unique', () => {
  const sets = loadZeitSets(null);
  assert.ok(sets.length >= 5);
  for (const s of sets) {
    assert.deepEqual(s.errors, [], s.file);
    assert.ok(s.events.length >= 25, `${s.file}: enough events`);
  }
  const all = sets.flatMap((s) => s.events);
  const keys = all.map((e) => e.key);
  assert.equal(new Set(keys).size, keys.length, 'no event twice');
  assert.ok(
    all.every((e) => e.info),
    'every built-in event has a fun fact',
  );
});

// ------------------------------------------------------------------ over the wire

const EVENTS: [string, number][] = [
  ['Ereignis A', 1100],
  ['Ereignis B', 1300],
  ['Ereignis C', 1500],
  ['Ereignis D', 1700],
  ['Ereignis E', 1900],
  ['Ereignis F', 2000],
];
const yearOf = (text: string) => EVENTS.find(([t]) => t === text)![1];

let srv: any;
before(async () => {
  srv = await startServer({
    prepare(tmp: string) {
      const dir = path.join(tmp, 'content', 'zeitstrahl');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'test.txt'),
        `@titel: Testgeschichte\n${EVENTS.map(([t, y]) => `${t} | ${y} | Info ${y}`).join('\n')}\n`,
      );
    },
  });
});
after(() => srv?.stop());

test(
  'zeitstrahl: place events, keep correct cards, coins for year guesses',
  { timeout: 30_000 },
  async () => {
    const { host, phones } = await setupTable(srv, ['Za', 'Zb']);
    const schema = await schemaOf(host, 'zeitstrahl');
    const sets = schema.find((f: any) => f.key === 'sets');
    const custom = sets.options.find((o: any) => o.label === 'Testgeschichte');
    assert.ok(custom?.custom, 'custom list from <contentDir>/zeitstrahl');
    host.send({
      t: 'start',
      gameId: 'zeitstrahl',
      settings: { rounds: 2, target: 3, answerTime: 20, sets: [custom.value] },
    });
    await host.game('intro');
    const [a, b] = phones;
    const startA = (await a.ws.game('intro')).timeline;
    const startB = (await b.ws.game('intro')).timeline;
    assert.equal(startA.length, 1);
    assert.notEqual(startA[0].key, startB[0].key, 'everyone gets a different starting event');
    host.send({ t: 'next' });

    const hv = await host.game('place');
    assert.ok(
      !('card' in hv) && !JSON.stringify(hv).includes('Info '),
      'no year before the reveal',
    );
    const pa = await a.ws.game('place');
    const pb = await b.ws.game('place');
    assert.equal(pa.event, hv.event);
    const year = yearOf(pa.event);
    // A: right slot and the exact year; B: the wrong slot
    const right = (tl: { year: number }[]) => (tl[0].year < year ? 1 : 0);
    a.ws.send({ t: 'game', a: 'guess', year });
    a.ws.send({ t: 'game', a: 'place', slot: right(pa.timeline) });
    b.ws.send({ t: 'game', a: 'place', slot: 1 - right(pb.timeline) });

    const rv = await host.game('reveal', () => true, 6000);
    assert.equal(rv.card.year, year);
    assert.equal(rv.card.info, `Info ${year}`);
    const ra = rv.players.find((p: any) => p.pid === a.pid);
    const rb = rv.players.find((p: any) => p.pid === b.pid);
    assert.deepEqual([ra.result.correct, ra.cards, ra.result.token, ra.tokens], [true, 2, true, 3]);
    assert.deepEqual([rb.result.correct, rb.cards, rb.tokens], [false, 1, 2]);
    const ta = (await a.ws.game('reveal')).timeline.map((c: any) => c.year);
    assert.deepEqual(
      ta,
      [...ta].sort((x: number, y: number) => x - y),
      'the timeline stays sorted',
    );

    host.send({ t: 'abort' });
    for (const ph of phones) ph.ws.close();
    host.close();
  },
);
