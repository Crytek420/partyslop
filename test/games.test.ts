// End-to-end tests of Lügenbaron, Preisfieber, Kritzeln and Wortverbot (+ unit tests of their scoring).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, setupTable, schemaOf, setVip } from './helpers.ts';
import { scoreBluff, isTruth, parseBluffFile } from '../server/games/bluff/index.ts';
import { scorePrice } from '../server/games/quiz/index.ts';
import { guessPoints, drawerPoints, maskWord, parseWordFile } from '../server/games/draw/index.ts';
import { parseTabooFile } from '../server/games/taboo/index.ts';
import { sanitizeOp, pushOp, rasterize, PALETTE_PX, DRAW_W } from '../shared/draw-core.ts';
import sharp from 'sharp';
import { playerText, isProfane, sameAnswer, closeAnswer } from '../server/text.ts';
import {
  assignPrompts,
  scoreDuel,
  parsePromptFile,
  POINTS as QUIP,
} from '../server/games/quip/index.ts';

let srv;
before(async () => {
  srv = await startServer({
    prepare(tmp) {
      const c = path.join(tmp, 'content');
      for (const d of ['luegenbaron', 'preisfieber', 'kritzeln', 'wortverbot'])
        fs.mkdirSync(path.join(c, d));
      fs.writeFileSync(
        path.join(c, 'luegenbaron', 't.txt'),
        '@titel: Test-Lügen\nWas isst der Testhamster am liebsten? | Gurkenchips | Gurken-Chips | Wirklich.\n',
      );
      fs.writeFileSync(
        path.join(c, 'preisfieber', 't.txt'),
        '@titel: Test-Preise\nEin Testprodukt | 10 | €\n',
      );
      fs.writeFileSync(
        path.join(c, 'kritzeln', 't.txt'),
        '@titel: Test-Wörter\nKaktus\nGiraffe | Giraffen\nBanane\n',
      );
      fs.writeFileSync(
        path.join(c, 'wortverbot', 't.txt'),
        '@titel: Test-Karten\nZitronenfalter | x, y, z\nBahnhofsuhr | x, y, z\nWanderdüne | x, y, z\nKaffeemühle | x, y, z\nLeuchtkäfer | x, y, z\nGartenschlauch | x, y, z\n',
      );
    },
  });
});
after(() => srv?.stop());

const setOf = (schema, label) =>
  schema.find((f) => f.key === 'sets').options.find((o) => o.label === label).value;

// ---------------------------------------------------------------- unit tests

test('text filter and answer matching', () => {
  assert.equal(playerText('  Hallo\u0000 <b>Welt</b>  '), 'Hallo b Welt /b');
  assert.ok(isProfane('du Arschloch'));
  assert.ok(!isProfane('Heilbronn liegt in der Mongolei'), 'no false positives in normal words');
  assert.match(playerText('so ein Wichser!'), /★/);
  assert.ok(sameAnswer('die Giraffe', 'Giraffe'));
  assert.ok(sameAnswer('Girafe', 'Giraffe'));
  assert.ok(!sameAnswer('Affe', 'Giraffe'));
  assert.ok(!sameAnswer('Q', 'O'), 'short answers must match exactly');
  assert.ok(closeAnswer('Girafe', 'Giraffe'));
  assert.ok(!closeAnswer('Giraffe', 'Giraffe'));
});

test('content files parse', () => {
  const b = parseBluffFile('Frage? | Wahr | auch, so | Info\nkaputt\n');
  assert.deepEqual(b.questions[0].alt, ['auch', 'so']);
  assert.equal(b.errors.length, 1);
  assert.ok(isTruth('wahr', b.questions[0]) && isTruth('So', b.questions[0]));
  const w = parseWordFile('Haus\nAuto | Wagen\n');
  assert.deepEqual(
    w.words.map((x) => x.word),
    ['Haus', 'Auto'],
  );
  const tb = parseTabooFile('Baum | a, b\nHaus | a, b, c\n');
  assert.equal(tb.cards.length, 1);
  assert.equal(tb.errors.length, 1);
});

test('bluff scoring', () => {
  const options = [
    { id: 0, truth: true, authors: [] },
    { id: 1, truth: false, authors: ['a'] },
    { id: 2, truth: false, authors: ['b', 'c'] },
  ];
  const res = scoreBluff(
    options,
    new Map([
      ['a', 0],
      ['b', 1],
      ['c', 1],
      ['d', 2],
    ]),
  );
  assert.equal(res.get('a')!.points, 3 + 2 * 2, 'truth + two fooled');
  assert.deepEqual(res.get('a')!.fooled, ['b', 'c']);
  assert.equal(res.get('b')!.points, 2, 'shared lie: both authors score');
  assert.equal(res.get('c')!.points, 2);
  assert.equal(scoreBluff(options, new Map([['a', 0]]), 2).get('a')!.points, 6, 'double points');
});

test('price scoring: closest without going over', () => {
  const g = scorePrice(100, [
    { pid: 'a', value: 90, at: 1 },
    { pid: 'b', value: 101, at: 1 },
    { pid: 'c', value: 50, at: 1 },
    { pid: 'd', value: 100, at: 1 },
  ]);
  const by = Object.fromEntries(g.map((x) => [x.pid, x]));
  assert.equal(by.d.points, 3 + 2, 'exact');
  assert.equal(by.a.points, 1, 'second');
  assert.equal(by.b.points, 0);
  assert.equal(by.b.over, true);
  assert.equal(
    scorePrice(10, [{ pid: 'x', value: 11, at: 0 }])[0].points,
    0,
    'all over → nobody scores',
  );
});

test('drawing ops and scoring', () => {
  assert.equal(sanitizeOp({ t: 'l', c: 99, s: 2, g: 1, p: [1, 1] }), null);
  assert.equal(sanitizeOp({ t: 'l', c: 1, s: 3, g: 1, p: [1, 1] }), null, 'unknown brush size');
  assert.deepEqual(sanitizeOp({ t: 'f', c: 2, x: 5, y: 6, g: 3, evil: 1 }), {
    t: 'f',
    c: 2,
    x: 5,
    y: 6,
    g: 3,
  });
  const ops = [];
  pushOp(ops, { t: 'l', c: 1, s: 2, g: 1, p: [0, 0, 1, 1] });
  pushOp(ops, { t: 'l', c: 1, s: 2, g: 2, p: [0, 0, 1, 1] });
  pushOp(ops, { t: 'l', c: 1, s: 2, g: 2, p: [1, 1, 2, 2] });
  pushOp(ops, { t: 'u' });
  assert.equal(ops.length, 1, 'undo removes the whole stroke');
  pushOp(ops, { t: 'c' });
  assert.equal(ops.length, 0);
  // the picture (shared by browser boards and saved PNGs): a black line, a fill, undo
  const px = rasterize([
    { t: 'l', c: 1, s: 1, g: 1, p: [0, 0, 3, 0] },
    { t: 'f', c: 4, x: 50, y: 50, g: 2 },
    { t: 'l', c: 6, s: 2, g: 3, p: [9, 9, 9, 9] },
    { t: 'u' },
  ]);
  assert.equal(px[3], PALETTE_PX[1], 'line');
  assert.equal(px[5], PALETTE_PX[4], 'filled around the line');
  assert.equal(px[9 * DRAW_W + 9], PALETTE_PX[4], 'undone stroke is gone');
  assert.ok(guessPoints(80_000, 80_000, 0) > guessPoints(10_000, 80_000, 0));
  assert.equal(guessPoints(0, 80_000, 1), 50);
  assert.equal(drawerPoints([], 3), 0);
  assert.equal(drawerPoints([200, 100], 2), 150);
  assert.deepEqual(maskWord('Ab c', new Set([1])), [null, 'b', ' ', null]);
});

// ---------------------------------------------------------------- end to end

test(
  'lügenbaron: lies, truth rejected, merged lies, censor, audience, scoring',
  { timeout: 60_000 },
  async () => {
    const { host, phones } = await setupTable(srv, ['Lia', 'Max', 'Kim', 'Zoe']);
    const [lia, max, kim, zoe] = phones;
    zoe.ws.send({ t: 'watch', on: true });
    await host.wait(
      (m) => m.t === 'room' && m.players.find((p) => p.id === zoe.pid)?.watching,
      3000,
      'zoe watches',
    );
    const schema = await schemaOf(host, 'bluff');
    host.send({
      t: 'start',
      gameId: 'bluff',
      settings: {
        rounds: 1,
        writeTime: 60,
        voteTime: 60,
        doubleLast: false,
        sets: [setOf(schema, 'Test-Lügen')],
      },
    });
    await host.game('intro');
    await zoe.ws.wait(
      (m) => m.t === 'view' && m.view?.audience && m.view.data?.screen === 'intro',
      3000,
      'audience intro',
    );
    host.send({ t: 'next' });
    await host.game('write');
    lia.ws.send({ t: 'game', a: 'lie', text: 'gurkenchips' });
    assert.equal((await lia.ws.event((e) => e.e === 'truth')).e, 'truth', 'the truth is not a lie');
    lia.ws.send({ t: 'game', a: 'lie', text: 'Sonnenblumenkerne' });
    max.ws.send({ t: 'game', a: 'lie', text: 'sonnenblumenkerne!' });
    kim.ws.send({ t: 'game', a: 'lie', text: 'Pizza Hawaii' });
    const vote = await host.game('vote', () => true, 5000, 'vote');
    assert.equal(vote.options.length, 3, 'truth + 2 lies (identical ones merged)');
    const truthOpt = vote.options.find((o) => o.text === 'Gurkenchips');
    const pizza = vote.options.find((o) => o.text === 'Pizza Hawaii');
    const kerne = vote.options.find((o) => /sonnenblumenkerne/i.test(o.text));
    const liaView = await lia.ws.game('vote');
    assert.ok(liaView.options.find((o) => o.id === kerne.id).mine);
    // Lia can't vote for her own lie
    lia.ws.send({ t: 'game', a: 'vote', id: kerne.id });
    zoe.ws.send({ t: 'game', a: 'vote', id: pizza.id });
    await zoe.ws.event((e) => e.e === 'voted');
    // the host censors Pizza Hawaii: the audience vote is void
    host.send({ t: 'game', a: 'censor', id: pizza.id });
    const censored = await host.game(
      'vote',
      (d) => d.options.find((o) => o.id === pizza.id)?.censored,
    );
    assert.equal(censored.audience, 0);
    host.send({ t: 'game', a: 'censor', id: truthOpt.id }); // the truth can't be censored
    lia.ws.send({ t: 'game', a: 'vote', id: truthOpt.id });
    max.ws.send({ t: 'game', a: 'vote', id: truthOpt.id });
    kim.ws.send({ t: 'game', a: 'vote', id: kerne.id });
    const rv = await host.game('reveal', () => true, 5000, 'reveal');
    assert.equal(rv.reveal[rv.reveal.length - 1].truth, true, 'truth comes last');
    assert.equal(rv.reveal.length, 2, 'censored answer is gone');
    assert.deepEqual(
      rv.deltas,
      { [lia.pid]: 3 + 2, [max.pid]: 3 + 2 },
      'both authors of the merged lie fooled Kim',
    );
    host.send({ t: 'next' });
    await host.game('scores');
    host.send({ t: 'next' });
    const pod = await host.view('podium', 5000);
    assert.deepEqual(
      pod.view.ranking.map((r) => r.score),
      [5, 5, 0],
    );
    host.send({ t: 'lobby' });
    zoe.ws.send({ t: 'watch', on: false });
    for (const ph of phones) ph.ws.close();
    host.close();
  },
);

test('preisfieber: over-bidders get nothing', { timeout: 30_000 }, async () => {
  const { host, phones } = await setupTable(srv, ['Pia', 'Paul']);
  const schema = await schemaOf(host, 'price');
  host.send({
    t: 'start',
    gameId: 'price',
    settings: { rounds: 1, answerTime: 30, sets: [setOf(schema, 'Test-Preise')] },
  });
  const intro = await host.game('intro');
  assert.equal(intro.ns, 'price');
  host.send({ t: 'next' });
  await host.game('question');
  phones[0].ws.send({ t: 'game', a: 'answer', value: 10.5 });
  phones[1].ws.send({ t: 'game', a: 'answer', value: 3 });
  const rv = await host.game('reveal', () => true, 5000);
  const by = Object.fromEntries(rv.guesses.map((g) => [g.pid, g]));
  assert.equal(by[phones[0].pid].over, true);
  assert.equal(by[phones[0].pid].points, 0);
  assert.equal(by[phones[1].pid].points, 3);
  host.send({ t: 'abort' });
  for (const ph of phones) ph.ws.close();
  host.close();
});

test(
  'kritzeln: choose, live drawing, close + correct guesses, audience',
  { timeout: 60_000 },
  async () => {
    const { host, phones, by } = await setupTable(srv, ['Ada', 'Bob', 'Cem', 'Dex']);
    const dex = phones[3];
    dex.ws.send({ t: 'watch', on: true });
    await host.wait(
      (m) => m.t === 'room' && m.players.find((p) => p.id === dex.pid)?.watching,
      3000,
      'dex watches',
    );
    const schema = await schemaOf(host, 'draw');
    host.send({
      t: 'start',
      gameId: 'draw',
      settings: {
        rounds: 1,
        drawTime: 60,
        choices: 3,
        hints: 2,
        sets: [setOf(schema, 'Test-Wörter')],
      },
    });
    await host.game('intro');
    host.send({ t: 'next' });
    const t1 = await host.game('turn', (d) => d.phase === 'choose');
    const drawer = by(t1.drawer);
    const others = phones.slice(0, 3).filter((p) => p !== drawer);
    const dv = await drawer.ws.game('turn', (d) => d.role === 'drawer' && d.choices);
    assert.equal(dv.choices.length, 3);
    const ov = await others[0].ws.game('turn', (d) => d.phase === 'choose');
    assert.equal(ov.choices, undefined, 'guessers never see the words');
    const giraffe = dv.choices.find((c) => c.word === 'Giraffe');
    drawer.ws.send({ t: 'game', a: 'choose', key: giraffe.key });
    const play = await host.game('turn', (d) => d.phase === 'draw');
    assert.deepEqual(play.mask, Array(7).fill(null));
    assert.ok(!JSON.stringify(play).includes('Giraffe'), 'the TV does not get the word');
    // live drawing reaches the TV and the other phones; junk is dropped
    drawer.ws.send({
      t: 'game',
      a: 'draw',
      ops: [
        { t: 'l', c: 1, s: 2, g: 1, p: [10, 10, 20, 20] },
        { t: 'l', c: 1, s: 99, g: 1, p: [1, 1] },
        { t: 'x' },
      ],
    });
    const ev = await host.event((e) => e.e === 'ops');
    assert.equal(ev.ops.length, 1);
    await others[0].ws.event((e) => e.e === 'ops');
    others[0].ws.send({ t: 'game', a: 'guess', text: 'Girafe' });
    const close = await others[0].ws.event((e) => e.e === 'close');
    assert.equal(close.text, 'Girafe');
    others[0].ws.send({ t: 'game', a: 'guess', text: 'Giraffen' });
    dex.ws.send({ t: 'game', a: 'guess', text: 'giraffe' });
    const solved = await host.game(
      'turn',
      (d) => d.guessed.length === 1 && d.feed.some((f) => f.audience && f.ok),
    );
    assert.equal(solved.guessed[0], others[0].pid);
    others[1].ws.send({ t: 'game', a: 'sync' });
    const sync = await others[1].ws.event((e) => e.e === 'sync' && e.ops.length > 0);
    assert.equal(sync.ops.length, 1, 'late viewers get the drawing so far');
    others[1].ws.send({ t: 'game', a: 'guess', text: 'Giraffe' });
    const end = await host.game('end', () => true, 5000);
    assert.equal(end.word, 'Giraffe');
    assert.ok(end.deltas[others[0].pid] > end.deltas[others[1].pid], 'faster guess, more points');
    assert.ok(end.drawerPoints > 0);
    // VIPs can keep the picture: PNG in DRAWINGS_DIR (e.g. the NAS)
    const saver = others[0];
    saver.ws.send({ t: 'game', a: 'save' });
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(!saver.ws.msgs.some((m) => m.t === 'gameEvent' && m.data.e === 'saved'), 'only VIPs');
    await setVip(srv, saver.pid, '2468');
    await host.wait(
      (m) => m.t === 'room' && m.players.find((p) => p.id === saver.pid)?.vip,
      3000,
      'vip',
    );
    saver.ws.send({ t: 'game', a: 'save' });
    const saved = await saver.ws.event((e) => e.e === 'saved', 5000, 'saved');
    assert.match(saved.file, /^\d{4}-\d\d-\d\d_\d\d-\d\d_Giraffe_von-.+\.png$/);
    const file = path.join(srv.tmp, 'drawings', saved.file);
    const meta = await sharp(file).metadata();
    assert.deepEqual([meta.width, meta.height], [768, 576], 'scaled up 4×');
    saver.ws.send({ t: 'game', a: 'save' });
    assert.equal(
      (await saver.ws.event((e) => e.e === 'saved', 5000, 'again')).file,
      saved.file,
      'once per turn',
    );
    assert.equal(fs.readdirSync(path.join(srv.tmp, 'drawings')).length, 1);
    await setVip(srv, saver.pid, null);
    host.send({ t: 'abort' });
    dex.ws.send({ t: 'watch', on: false });
    for (const ph of phones) ph.ws.close();
    host.close();
  },
);

test(
  'wortverbot: explain, buzz, skip, team scores on the podium',
  { timeout: 60_000 },
  async () => {
    const { host, phones, by } = await setupTable(srv, ['W1', 'W2', 'W3', 'W4']);
    host.send({ t: 'select', gameId: 'taboo' });
    await host.wait((m) => m.t === 'room' && m.selectedGame === 'taboo');
    phones[0].ws.send({ t: 'team', team: 0 });
    phones[1].ws.send({ t: 'team', team: 0 });
    phones[2].ws.send({ t: 'team', team: 1 });
    phones[3].ws.send({ t: 'team', team: 1 });
    await host.wait((m) => m.t === 'room' && m.teams.of[phones[3].pid] === 1, 3000, 'teams');
    const schema = await schemaOf(host, 'taboo');
    host.send({
      t: 'start',
      gameId: 'taboo',
      settings: {
        rounds: 1,
        turnTime: 30,
        skipPenalty: true,
        sets: [setOf(schema, 'Test-Karten')],
      },
    });
    await host.game('intro');
    host.send({ t: 'next' });
    const ready = await host.game('turn', (d) => d.phase === 'ready');
    const ex = by(ready.explainer);
    const mateOf = (p) =>
      phones.find((x) => x !== p && phones.indexOf(x) < 2 === phones.indexOf(p) < 2);
    const mate = mateOf(ex);
    const rival = phones.find((x) => phones.indexOf(x) < 2 !== phones.indexOf(ex) < 2);
    ex.ws.send({ t: 'game', a: 'go' });
    const ev = await ex.ws.game('turn', (d) => d.phase === 'play' && d.card);
    const mv = await mate!.ws.game('turn', (d) => d.phase === 'play');
    assert.equal(mv.card, null, 'the own team does not see the card');
    const rv = await rival!.ws.game('turn', (d) => d.phase === 'play' && d.card);
    assert.equal(rv.card.term, ev.card.term, 'rivals see the card to buzz');
    const hv = await host.game('turn', (d) => d.phase === 'play');
    assert.ok(!JSON.stringify(hv).includes(ev.card.term), 'the TV does not show the open card');
    ex.ws.send({ t: 'game', a: 'ok', key: ev.card.key });
    const e2 = await ex.ws.game('turn', (d) => d.count === 1);
    rival!.ws.send({ t: 'game', a: 'buzz', key: e2.card.key });
    rival!.ws.send({ t: 'game', a: 'buzz', key: e2.card.key }); // double buzz ignored (card changed + cooldown)
    const e3 = await ex.ws.game('turn', (d) => d.card && d.card.key !== e2.card.key);
    ex.ws.send({ t: 'game', a: 'ok', key: e3.card.key });
    const e4 = await ex.ws.game('turn', (d) => d.count === 2);
    ex.ws.send({ t: 'game', a: 'skip', key: e4.card.key });
    await host.game('turn', (d) => d.results.length === 4);
    host.send({ t: 'next' }); // end the turn
    const sum = await host.game('summary');
    assert.deepEqual(
      sum.results.map((r) => r.res),
      ['ok', 'buzz', 'ok', 'skip'],
    );
    assert.equal(sum.teams.find((tm) => tm.members.includes(ex.pid)).score, 2 - 1 - 1);
    host.send({ t: 'next' });
    await host.game('turn', (d) => d.phase === 'ready' && d.turn === 2);
    host.send({ t: 'next' }); // go
    await host.game('turn', (d) => d.phase === 'play' && d.turn === 2);
    host.send({ t: 'next' }); // end turn without points
    await host.game('summary', (d) => d.results.length === 0);
    host.send({ t: 'next' });
    const pod = await host.view('podium', 5000);
    assert.equal(pod.view.teams.length, 2);
    assert.ok(
      pod.view.ranking.every((r) => r.score === 0),
      'both teams have 0 → tie',
    );
    host.send({ t: 'lobby' });
    for (const ph of phones) ph.ws.close();
    host.close();
  },
);

test('geo: projection, distance, points, built-in places', async () => {
  const { projection, distanceKm, geoPoints, REGIONS } = await import('../server/geo.ts');
  const { loadPlaceSets } = await import('../server/games/geo/index.ts');
  const pr = projection('de');
  const [x, y] = pr.toXY(13.405, 52.52);
  const [lon, lat] = pr.toLonLat(x, y);
  assert.ok(Math.abs(lon - 13.405) < 1e-9 && Math.abs(lat - 52.52) < 1e-9);
  assert.ok(
    Math.abs(distanceKm(52.52, 13.405, 48.137, 11.575) - 504) < 5,
    'Berlin–München ≈ 504 km',
  );
  assert.equal(geoPoints(0, 60), 1000);
  assert.equal(geoPoints(60, 60), 500);
  const sets = loadPlaceSets(null);
  assert.deepEqual([...new Set(sets.map((s) => s.region))].sort(), ['de', 'europe', 'world']);
  for (const s of sets) {
    assert.deepEqual(s.errors, [], s.file);
    assert.ok(s.places.length >= 50, s.title);
  }
  assert.equal(Object.keys(REGIONS).length, 3);
});

test('kartenraten: pins, distances, map image', { timeout: 30_000 }, async () => {
  fs.mkdirSync(path.join(srv.tmp, 'content', 'kartenraten'), { recursive: true });
  fs.writeFileSync(
    path.join(srv.tmp, 'content', 'kartenraten', 't.txt'),
    '@titel: Test-Orte\n@karte: de\nBerlin | 52.52 | 13.405 | Hauptstadt\nKaputt | 10 | 10\n',
  );
  const { host, phones } = await setupTable(srv, ['Geo1', 'Geo2']);
  const schema = await schemaOf(host, 'geo');
  const opt = schema.find((f) => f.key === 'sets').options.find((o) => o.label === 'Test-Orte');
  assert.equal(opt.count, 1);
  assert.equal(opt.errors, 1, 'place outside of the map is reported');
  host.send({
    t: 'start',
    gameId: 'geo',
    settings: { rounds: 1, guessTime: 30, mode: 'name', sets: [opt.value] },
  });
  await host.game('intro');
  host.send({ t: 'next' });
  const g = await host.game('guess', () => true, 8000);
  assert.equal(g.name, 'Berlin');
  const img = await fetch(`${srv.P}${g.map.url}`);
  assert.equal(img.headers.get('content-type'), 'image/png');
  const { projection } = await import('../server/geo.ts');
  const [x, y] = projection('de').toXY(13.405, 52.52);
  phones[0].ws.send({ t: 'game', a: 'pin', x, y });
  phones[1].ws.send({ t: 'game', a: 'pin', x: 2, y: 0.5 }); // invalid
  phones[1].ws.send({ t: 'game', a: 'pin', x: 0.5, y: 0.5 });
  const rv = await host.game('reveal', () => true, 5000);
  assert.equal(rv.results[0].pid, phones[0].pid);
  assert.equal(rv.results[0].points, 1000);
  assert.ok(rv.results[1].km > 50 && rv.results[1].points < 600);
  host.send({ t: 'abort' });
  for (const ph of phones) ph.ws.close();
  host.close();
});

test('pointen duell: prompts, duels, scoring', () => {
  const duels = assignPrompts(['a', 'b', 'c'], [{ prompt: 'x' }, { prompt: 'y' }, { prompt: 'z' }]);
  assert.deepEqual(
    duels.map((d) => d.authors),
    [
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'a'],
    ],
    'every player has two prompts',
  );
  const votes = (pairs: [string, string][]) => new Map(pairs);
  // 2:1 → votes + win bonus
  let r = scoreDuel(
    ['a', 'b'],
    { a: 'Witz A', b: 'Witz B' },
    votes([
      ['c', 'a'],
      ['d', 'a'],
      ['e', 'b'],
    ]),
  );
  assert.equal(r.points.a, 2 * QUIP.vote + QUIP.win);
  assert.equal(r.points.b, QUIP.vote);
  assert.equal(r.sweep, null);
  // all votes → POINTE! bonus, round multiplier
  r = scoreDuel(
    ['a', 'b'],
    { a: 'A', b: 'B' },
    votes([
      ['c', 'b'],
      ['d', 'b'],
    ]),
    2,
  );
  assert.equal(r.sweep, 'b');
  assert.equal(r.points.b, (2 * QUIP.vote + QUIP.win + QUIP.sweep) * 2);
  // the same answer twice: nobody scores
  r = scoreDuel(['a', 'b'], { a: 'Ein Hamster', b: 'ein hamster!' }, votes([['c', 'a']]));
  assert.ok(r.jinx);
  assert.deepEqual(r.points, { a: 0, b: 0 });
  // no answer: the other one wins by default
  r = scoreDuel(['a', 'b'], { a: 'Witz', b: null }, votes([]));
  assert.equal(r.winner, 'a');
  assert.ok(r.forfeit);
  const p = parsePromptFile('@titel: T\nDas ist ___.\nFrage ohne Lücke?\n');
  assert.equal(p.prompts.length, 2);
});

test('pointen duell: write, duels, final round, audience', { timeout: 60_000 }, async () => {
  const { host, phones } = await setupTable(srv, ['Qa', 'Qb', 'Qc', 'Qd']);
  const [a, b, c, aud] = phones;
  aud.ws.send({ t: 'watch', on: true });
  await host.wait(
    (m) => m.t === 'room' && m.players.find((p) => p.id === aud.pid)?.watching,
    3000,
    'watcher',
  );
  const schema = await schemaOf(host, 'quip');
  host.send({
    t: 'start',
    gameId: 'quip',
    settings: {
      rounds: 1,
      writeTime: 60,
      voteTime: 60,
      finalRound: true,
      sets: schema.find((f) => f.key === 'sets').options.map((o) => o.value),
    },
  });
  await host.game('intro');
  host.send({ t: 'next' });
  // everybody answers both prompts
  for (const ph of [a, b, c]) {
    for (let k = 0; k < 2; k++) {
      const v = await ph.ws.game(
        'write',
        (d) => d.current && d.answered === k,
        5000,
        `${ph.name} prompt ${k}`,
      );
      assert.equal(v.count, 2);
      ph.ws.send({
        t: 'game',
        a: 'answer',
        i: v.current.i,
        text: `${ph.name} Pointe ${v.current.i}`,
      });
    }
  }
  // three duels: the one player who isn't an author votes, the audience too
  for (let n = 1; n <= 3; n++) {
    const v = await host.game('vote', (d) => d.duel === n && !d.final, 8000, `duel ${n}`);
    assert.equal(v.voters.length, 1);
    assert.ok(
      v.options.every((o) => /Pointe/.test(o.text)),
      'answers are shown without names',
    );
    assert.ok(!JSON.stringify(v.options).includes('"pid"'), 'authors stay secret during the vote');
    const voter = phones.find((p) => p.pid === v.voters[0]);
    const pv = await voter!.ws.game('vote', (d) => d.duel === n, 5000);
    assert.ok(pv.canVote);
    aud.ws.send({ t: 'game', a: 'vote', id: 1 });
    voter!.ws.send({ t: 'game', a: 'vote', id: 0 });
    const res = await host.game('result', (d) => !d.final, 5000, `result ${n}`);
    const winner = res.options[0];
    assert.equal(winner.voters.length, 1);
    assert.equal(winner.points, QUIP.vote + QUIP.win);
    assert.equal(
      res.options.reduce((x, o) => x + o.audience, 0),
      1,
      'audience vote shown',
    );
    host.send({ t: 'next' });
  }
  await host.game('scores');
  host.send({ t: 'next' });
  // final: everybody answers the same prompt and votes for somebody else
  for (const ph of [a, b, c]) {
    const v = await ph.ws.game('write', (d) => d.final && d.current, 5000, 'final write');
    ph.ws.send({ t: 'game', a: 'answer', i: v.current.i, text: `${ph.name} Finale` });
  }
  const fv = await host.game('vote', (d) => d.final, 8000, 'final vote');
  assert.equal(fv.options.length, 3);
  assert.equal(fv.voters.length, 3);
  for (const ph of [a, b, c]) {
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
  assert.equal(
    fr.options.reduce((x, o) => x + o.points, 0),
    3 * QUIP.finalVote,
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
