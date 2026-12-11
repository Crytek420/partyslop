// Wortsalat: tiles, dealing, scoring and a whole game with three phones and an audience.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, setupTable, schemaOf } from './helpers.ts';
import {
  tokenize,
  wordCount,
  dealHands,
  buildAnswer,
  scoreDuel,
  mixNeeded,
  questionTiles,
  loadQuestionSets,
  loadIcebreakerSets,
  POINTS,
  HAND_SIZE,
  MAX_TILES,
} from '../server/games/salad/index.ts';
import { joinWords, type Word } from '../shared/games/salad.ts';

let srv;
before(async () => {
  srv = await startServer();
});
after(() => srv?.stop());

test('wortsalat: tokenize and join', () => {
  assert.deepEqual(tokenize("Ich mag's, ehrlich – E-Bikes!"), [
    'Ich',
    "mag's",
    ',',
    'ehrlich',
    '–',
    'E-Bikes',
    '!',
  ]);
  assert.equal(wordCount('Das sind genau fünf Wörter.'), 5);
  assert.equal(wordCount('Zu kurz !!!'), 2);
  assert.equal(
    joinWords(['ich', 'mag', 'Kaffee', ',', 'ehrlich', '!']),
    'Ich mag Kaffee, ehrlich!',
  );
  assert.equal(joinWords(['er', 'sagte', '„', 'nein', '“', '.']), 'Er sagte „nein“.');
});

test('wortsalat: hands come from the others, round robin, no duplicates', () => {
  const words = new Map([
    ['a', tokenize('Alpha Apfel Ameise Anker Auto Ast.')],
    ['b', tokenize('Birne Bär Boot Ball Baum Berg, Brot!')],
    ['c', tokenize('Cello Chor Clown Creme Cent Chip Code Cola Comic')],
  ]);
  const hands = dealHands(['a', 'b', 'c'], words);
  for (const [pid, hand] of hands) {
    assert.ok(hand.length <= HAND_SIZE + 1);
    assert.ok(!hand.some((t) => t.by === pid), 'never your own words');
    const by = new Set(hand.map((t) => t.by).filter(Boolean));
    assert.equal(by.size, 2, `${pid} has words of both others`);
    const texts = hand.map((t) => t.text.toLowerCase());
    assert.equal(new Set(texts).size, texts.length, 'no word twice');
    assert.ok(
      hand.some((t) => /^[.!?]$/.test(t.text)),
      'something to end a sentence',
    );
    assert.equal(new Set(hand.map((t) => t.id)).size, hand.length);
  }
  // nobody wrote anything: reserve words
  const empty = dealHands(['a', 'b', 'c'], new Map());
  assert.ok(empty.get('a')!.length >= 10 && empty.get('a')!.every((t) => t.by === null));
});

test('wortsalat: answers are built from valid tiles only', () => {
  const hand = [
    { id: 'h0', text: 'Kaffee', by: 'b' },
    { id: 'h1', text: '!', by: 'c' },
  ];
  const q = questionTiles('Was ist Ihre größte Schwäche?');
  assert.equal(q.length, 6);
  assert.deepEqual(buildAnswer(['q3', 'h0', 'h1'], hand, q), [
    { text: 'größte', by: null },
    { text: 'Kaffee', by: 'b' },
    { text: '!', by: 'c' },
  ]);
  assert.equal(buildAnswer(['h0', 'h0'], hand, q), null, 'a tile only once');
  assert.equal(buildAnswer(['nope'], hand, q), null);
  assert.equal(buildAnswer(['h1'], hand, q), null, 'punctuation alone is no answer');
  assert.equal(buildAnswer([], hand, q), null);
  assert.equal(
    buildAnswer(
      Array.from({ length: MAX_TILES + 1 }, () => 'h0'),
      hand,
      q,
    ),
    null,
  );
  assert.equal(buildAnswer('h0', hand, q), null);
});

test('wortsalat: scoring – votes, win, sweep, MIX and suppliers', () => {
  assert.equal(mixNeeded(3), 2);
  assert.equal(mixNeeded(8), 3);
  const w = (...by: (string | null)[]): Word[] => by.map((b, i) => ({ text: `w${i}`, by: b }));
  const answers = { a: w('c', 'd', 'e', null), b: w('c', 'c') };
  const votes = new Map([
    ['c', 'a'],
    ['d', 'a'],
    ['e', 'a'],
  ]);
  let r = scoreDuel(['a', 'b'], answers, votes, { mult: 2, need: 3 });
  assert.equal(r.winner, 'a');
  assert.equal(r.sweep, 'a');
  assert.deepEqual(r.mix, ['a']);
  assert.equal(r.points.a, (3 * POINTS.vote + POINTS.win + POINTS.sweep + POINTS.mix) * 2);
  assert.equal(r.points.b, 0);
  assert.deepEqual(r.suppliers.map((s) => s.pid).sort(), ['c', 'd', 'e']);
  assert.equal(r.points.c, POINTS.supplier * 2);
  // a tie: no winner, no suppliers
  r = scoreDuel(
    ['a', 'b'],
    answers,
    new Map([
      ['c', 'a'],
      ['d', 'b'],
    ]),
    { need: 3 },
  );
  assert.equal(r.winner, null);
  assert.deepEqual(r.suppliers, []);
  // no answer: the other one wins by default
  r = scoreDuel(['a', 'b'], { a: w('c'), b: null }, new Map(), { need: 3 });
  assert.ok(r.forfeit);
  assert.equal(r.points.a, POINTS.win + POINTS.sweep);
  // final: every vote counts finalVote
  r = scoreDuel(
    ['a', 'b', 'c'],
    { a: w('b'), b: w('c'), c: w('a') },
    new Map([
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'b'],
    ]),
    { need: 2, final: true },
  );
  assert.equal(r.winner, 'b');
  assert.equal(r.points.b, 2 * POINTS.finalVote);
  assert.equal(r.points.c, POINTS.finalVote + POINTS.supplier, 'c supplied the winning word');
});

test('wortsalat: built-in content parses', () => {
  const q = loadQuestionSets(null);
  const ice = loadIcebreakerSets(null);
  assert.ok(
    q.reduce((n, s) => n + s.questions.length, 0) >= 31,
    'enough questions for 10 players, 3 rounds + final',
  );
  assert.ok(ice.reduce((n, s) => n + s.icebreakers.length, 0) >= 40);
  assert.ok([...q, ...ice].every((s) => !s.errors.length));
});

test('wortsalat: write, build, duels, final, audience', { timeout: 90_000 }, async () => {
  const { host, phones, by } = await setupTable(srv, ['Sa', 'Sb', 'Sc', 'Sd']);
  const [a, b, c, aud] = phones;
  const players = [a, b, c];
  aud.ws.send({ t: 'watch', on: true });
  await host.wait(
    (m) => m.t === 'room' && m.players.find((p) => p.id === aud.pid)?.watching,
    3000,
    'watcher',
  );
  const schema = await schemaOf(host, 'salad');
  const sets = schema.find((f) => f.key === 'sets').options.map((o) => o.value);
  host.send({
    t: 'start',
    gameId: 'salad',
    settings: { rounds: 1, writeTime: 60, buildTime: 60, voteTime: 60, finalRound: true, sets },
  });
  const intro = await host.game('intro');
  assert.equal(intro.mixAuthors, 2);
  host.send({ t: 'next' });

  const writeAll = async (final: boolean) => {
    for (const ph of players) {
      for (let k = 0; k < 2; k++) {
        const v = await ph.ws.game(
          'write',
          (d) => d.final === final && d.current && d.answered === k,
          5000,
          `${ph.name} icebreaker ${k}`,
        );
        assert.equal(v.count, 2);
        if (k === 0 && !final) {
          // too short: refused
          ph.ws.send({ t: 'game', a: 'write', i: v.current.i, text: 'Nur drei Wörter' });
          const e = await ph.ws.event((x) => x.e === 'short');
          assert.equal(e.minWords, 5);
        }
        ph.ws.send({
          t: 'game',
          a: 'write',
          i: v.current.i,
          text: `${ph.name}wort${k} eins${ph.name} zwei${ph.name} drei${ph.name} vier${ph.name}!`,
        });
      }
    }
  };
  /** answers with one tile of every other player + a word of the question */
  const buildAll = async (final: boolean, answers: number) => {
    for (const ph of players) {
      for (let k = 0; k < answers; k++) {
        const v = await ph.ws.game(
          'build',
          (d) => d.final === final && d.current && d.answered === k,
          5000,
          `${ph.name} build ${k}`,
        );
        assert.ok(!v.hand.some((t) => t.by === ph.pid), 'own words are not dealt');
        const others = players.filter((p) => p !== ph);
        for (const o of others)
          assert.ok(
            v.hand.some((t) => t.by === o.pid && t.text.includes(o.name)),
            `${ph.name} has words of ${o.name}`,
          );
        if (k === 0) ph.ws.send({ t: 'game', a: 'answer', i: v.current.i, tiles: ['bogus'] });
        const tiles = [
          v.current.qTiles[0].id,
          ...others.map((o) => v.hand.find((t) => t.by === o.pid && /\p{L}/u.test(t.text)).id),
        ];
        ph.ws.send({ t: 'game', a: 'answer', i: v.current.i, tiles });
      }
    }
  };

  await writeAll(false);
  const bv = await host.game('build', (d) => !d.final, 8000, 'build screen');
  assert.ok(bv.words > 0);
  await buildAll(false, 2);

  for (let n = 1; n <= 3; n++) {
    const v = await host.game('vote', (d) => d.duel === n && !d.final, 8000, `duel ${n}`);
    assert.equal(v.voters.length, 1);
    assert.ok(
      v.options.every((o) => o.text),
      'both answers are shown',
    );
    assert.ok(!JSON.stringify(v.options).includes('"pid"'), 'authors stay secret during the vote');
    const voter = by(v.voters[0]);
    await voter.ws.game('vote', (d) => d.duel === n && d.canVote, 5000);
    aud.ws.send({ t: 'game', a: 'vote', id: 1 });
    voter.ws.send({ t: 'game', a: 'vote', id: 0 });
    const res = await host.game('result', (d) => !d.final, 5000, `result ${n}`);
    const win = res.options[0];
    assert.equal(win.voters.length, 1);
    assert.ok(win.mix && res.options[1].mix, 'words of both other players → MIX');
    assert.equal(win.points, POINTS.vote + POINTS.win + POINTS.mix, 'a single vote is no sweep');
    assert.equal(res.sweep, null);
    assert.equal(res.suppliers.length, 2);
    assert.ok(
      win.words.some((x) => x.by === null),
      'question words are marked',
    );
    assert.equal(
      res.options.reduce((x, o) => x + o.audience, 0),
      1,
      'audience vote shown',
    );
    host.send({ t: 'next' });
  }
  await host.game('scores', (d) => !d.last);
  host.send({ t: 'next' });

  await writeAll(true);
  await buildAll(true, 1);
  const fv = await host.game('vote', (d) => d.final, 8000, 'final vote');
  assert.equal(fv.options.length, 3);
  assert.equal(fv.voters.length, 3);
  for (const ph of players) {
    const pv = await ph.ws.game('vote', (d) => d.final, 5000);
    const other = pv.options.find((o, i) => i !== pv.mine);
    ph.ws.send({ t: 'game', a: 'vote', id: pv.mine });
    ph.ws.send({ t: 'game', a: 'vote', id: other.id });
  }
  const fr = await host.game('result', (d) => d.final, 5000, 'final result');
  assert.equal(
    fr.options.reduce((x, o) => x + o.voters.length, 0),
    3,
    'own answers cannot be voted',
  );
  host.send({ t: 'next' });
  await host.game('scores', (d) => d.last);
  host.send({ t: 'next' });
  const pod = await host.view('podium', 8000);
  assert.equal(pod.view.ranking.length, 3);
  host.send({ t: 'lobby' });
  aud.ws.send({ t: 'watch', on: false });
  for (const ph of phones) ph.ws.close();
  host.close();
});
