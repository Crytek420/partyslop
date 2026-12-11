// Reimschlacht: rhyme check, battle files, pairing, scoring, MP3 timing and whole games
// (with the mock voice, an audience and a battle of three).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, setupTable, schemaOf, type Phone } from './helpers.ts';
import { rhymes, rhymeKey } from '../shared/rhyme.ts';
import { BAR_MS, inflect, isGendered, splitArticle, guessGender } from '../shared/games/rap.ts';
import {
  parseTopicFile,
  loadTopicSets,
  pairUp,
  scoreBattle,
  POINTS,
} from '../server/games/rap/index.ts';
import { mp3DurationMs } from '../server/games/rap/mp3.ts';
import { silentMp3 } from '../server/moderator/providers.ts';

let srv;
before(async () => {
  srv = await startServer({
    env: { MODERATOR_PROVIDER: 'mock', MODERATOR_MOCK_TTS: '1', MODERATOR_MOCK_REPLY: 'Yo!' },
  });
});
after(() => srv?.stop());

test('reimschlacht: rhymes', () => {
  const yes = [
    ['Ich hab den größten Hammer', 'Was für ein Jammer!'],
    ['eine kaputte Zange', 'das dauert lange'],
    ['Bär', 'schwer'],
    ['Haus', 'raus'],
    ['Tag', 'mag'],
    ['Liebe', 'Diebe'],
    ['Mann', 'an'],
    ['König', 'wenig'],
    ['Nacht', 'gemacht'],
    ['Kraft', 'Saft'],
    ['Feile', 'Langeweile'],
  ];
  for (const [a, b] of yes) assert.ok(rhymes(a, b), `${a} / ${b}`);
  const no = [
    ['Hammer', 'Zange'],
    ['Haus', 'Rathaus'],
    ['Hammer', 'Hammer!'],
    ['Fenster', 'Orange'],
    ['', 'Jammer'],
    ['Hammer', '!!!'],
  ];
  for (const [a, b] of no) assert.ok(!rhymes(a, b), `${a} / ${b} is no rhyme`);
  assert.equal(rhymeKey('Hammer'), rhymeKey('Klammer'));
});

test('reimschlacht: battle files', () => {
  const ok = parseTopicFile(
    '@titel: T\nBattle im Test | Ein Tier [Hund, Katze] :: Ich bin der King, du bist nur ein ___! | Ein Ort [Bad] :: Wir sehen uns im ___',
  );
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.topics.length, 1);
  const tp = ok.topics[0];
  assert.equal(tp.topic, 'Battle im Test');
  assert.deepEqual(tp.slots[0], {
    question: 'Ein Tier',
    examples: [
      { word: 'Hund', g: null },
      { word: 'Katze', g: null },
    ],
    pre: 'Ich bin der King, du bist nur ein ',
    post: '!',
  });
  assert.equal(tp.slots[1].post, '');
  const bad = parseTopicFile(
    [
      'Nur zwei | Teile [a] :: x ___',
      'T | Ohne Beispiele :: Zeile ___ | F [a] :: Zeile ___',
      'T | F [a] :: Lücke ___ in der Mitte | F [a] :: Zeile ___',
      'T | F [a] :: keine Lücke | F [a] :: Zeile ___',
      'T | F [a] Zeile ___ | F [a] :: Zeile ___',
    ].join('\n'),
  );
  assert.equal(bad.topics.length, 0);
  assert.equal(bad.errors.length, 5);
});

test('reimschlacht: gendered setup lines', () => {
  const f = parseTopicFile(
    'Battle | Ein Werkzeug [der Hammer, die Zange, das Brett, die Nägel (Mz.)] :: Ich hab {den größten|die größte|das größte|die größten} ___! | Ein Tier [der Hund] :: Du bist nur {ein|eine|ein|} ___',
  );
  assert.deepEqual(f.errors, []);
  const [a, b] = f.topics[0].slots;
  assert.deepEqual(a.examples, [
    { word: 'Hammer', g: 'm' },
    { word: 'Zange', g: 'f' },
    { word: 'Brett', g: 'n' },
    { word: 'Nägel', g: 'pl' },
  ]);
  assert.ok(isGendered(a.pre));
  assert.equal(inflect(a.pre, 'm'), 'Ich hab den größten ');
  assert.equal(inflect(a.pre, 'f'), 'Ich hab die größte ');
  assert.equal(inflect(a.pre, 'n'), 'Ich hab das größte ');
  assert.equal(inflect(a.pre, 'pl'), 'Ich hab die größten ');
  assert.equal(inflect(b.pre, 'pl'), 'Du bist nur ', 'an empty form leaves no double space');
  assert.ok(!isGendered('Ich bin der King, du bist nur ein '));
  const bad = parseTopicFile(
    [
      'T | F [der a] :: Ich hab {den|die|das} ___ | F [a] :: Zeile ___',
      'T | F [Hammer] :: Ich hab {den|die|das|die} ___ | F [a] :: Zeile ___',
      'T | F [das Brett (Mz.)] :: Ich hab {den|die|das|die} ___ | F [a] :: Zeile ___',
      'T | F [a] :: Ich hab ___ {x|y|z|w} | F [a] :: Zeile ___',
    ].join('\n'),
  );
  assert.equal(bad.topics.length, 0);
  assert.equal(bad.errors.length, 4);
  // typed with an article, and the guess from the ending
  assert.deepEqual(splitArticle('die Zange'), { word: 'Zange', g: 'f' });
  assert.deepEqual(splitArticle('einen Hammer'), { word: 'Hammer', g: 'm' });
  assert.deepEqual(splitArticle('die Pommes (Mz.)'), { word: 'Pommes', g: 'pl' });
  assert.deepEqual(splitArticle('Hammer'), { word: 'Hammer', g: null });
  assert.deepEqual(splitArticle('ein Brot'), { word: 'Brot', g: null }, 'ein: masculine or neuter');
  for (const [w, g] of [
    ['Zange', 'f'],
    ['Rechnung', 'f'],
    ['Würstchen', 'n'],
    ['Aquarium', 'n'],
    ['Radio', 'n'],
    ['Hammer', 'm'],
    ['Fuchs', 'm'],
  ] as const)
    assert.equal(guessGender(w), g, w);
});

test('reimschlacht: pairing', () => {
  assert.deepEqual(pairUp([1, 2, 3, 4]), [
    [1, 2],
    [3, 4],
  ]);
  assert.deepEqual(pairUp([1, 2, 3, 4, 5]), [
    [1, 2],
    [3, 4, 5],
  ]);
  assert.deepEqual(pairUp([1, 2, 3]), [[1, 2, 3]]);
});

test('reimschlacht: scoring – votes, win, MIC DROP, rhymes, forfeit', () => {
  const both = { a: true, b: true };
  let r = scoreBattle(
    ['a', 'b'],
    both,
    new Map([
      ['c', 'a'],
      ['d', 'a'],
    ]),
    { a: 2, b: 1 },
    2,
  );
  assert.equal(r.winner, 'a');
  assert.equal(r.sweep, 'a');
  assert.equal(r.points.a, (2 * POINTS.vote + POINTS.win + POINTS.sweep + 2 * POINTS.rhyme) * 2);
  assert.equal(r.points.b, POINTS.rhyme * 2, 'rhymes count without votes');
  // tie: no winner
  r = scoreBattle(
    ['a', 'b'],
    both,
    new Map([
      ['c', 'a'],
      ['d', 'b'],
    ]),
    {},
  );
  assert.equal(r.winner, null);
  assert.equal(r.points.a, POINTS.vote);
  // one vote is a win, not a MIC DROP
  r = scoreBattle(['a', 'b'], both, new Map([['c', 'b']]), {});
  assert.equal(r.sweep, null);
  assert.equal(r.points.b, POINTS.vote + POINTS.win);
  // only stuttering: the other one wins by default
  r = scoreBattle(['a', 'b'], { a: true, b: false }, new Map([['c', 'b']]), { a: 1, b: 1 });
  assert.ok(r.forfeit);
  assert.equal(r.points.a, POINTS.win + POINTS.sweep + POINTS.rhyme);
  assert.equal(r.points.b, 0);
  // three rappers
  r = scoreBattle(
    ['a', 'b', 'c'],
    { a: true, b: true, c: true },
    new Map([
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'b'],
    ]),
    {},
  );
  assert.equal(r.winner, 'b');
  assert.equal(r.points.b, 2 * POINTS.vote + POINTS.win);
});

test('reimschlacht: MP3 duration', () => {
  const ms = mp3DurationMs(silentMp3(1600));
  assert.ok(Math.abs(ms - 1600) < 40, `${ms}`);
  // an ID3 tag in front and junk in between are skipped
  const id3 = Buffer.concat([
    Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x05', 'latin1'),
    Buffer.alloc(5),
    Buffer.from([1, 2, 3]),
    silentMp3(500),
  ]);
  assert.ok(Math.abs(mp3DurationMs(id3) - 500) < 40);
  assert.equal(mp3DurationMs(Buffer.from('kein mp3')), 0);
});

test('reimschlacht: built-in content parses', () => {
  const sets = loadTopicSets(null);
  assert.ok(
    sets.every((s) => !s.errors.length),
    JSON.stringify(sets.flatMap((s) => s.errors)),
  );
  assert.ok(
    sets.reduce((n, s) => n + s.topics.length, 0) >= 30,
    'enough battles for 10 players, 3 rounds and more',
  );
  for (const s of sets)
    for (const tp of s.topics)
      for (const sl of tp.slots)
        assert.ok(sl.examples.length >= 2, `${tp.topic}: two or more examples`);
  // a line with an article or adjective right before the gap has the forms for every gender
  for (const s of sets)
    for (const tp of s.topics)
      for (const sl of tp.slots) {
        if (!isGendered(sl.pre))
          assert.ok(
            !/\b(der|die|das|den|dem|ein|eine|einen|einem|einer|dein|deine|deinen|deinem|mein|meinem|kein|jeden|jede)\s+$/i.test(
              sl.pre,
            ),
            `${tp.topic}: „${sl.pre}___“ needs {m|f|n|pl}`,
          );
        else
          assert.ok(
            sl.examples.every((e) => e.g),
            `${tp.topic}: examples with article`,
          );
      }
});

/** Starts a game of Reimschlacht and gets past the intro. */
async function start(host, settings: Record<string, unknown>) {
  const schema = await schemaOf(host, 'rap');
  assert.ok(
    schema.some((f) => f.key === 'voice'),
    'voice setting with a voice on the server',
  );
  const sets = schema.find((f) => f.key === 'sets').options.map((o) => o.value);
  host.send({
    t: 'start',
    gameId: 'rap',
    settings: { rounds: 1, wordTime: 60, writeTime: 90, voteTime: 60, sets, ...settings },
  });
  const intro = await host.game('intro');
  host.send({ t: 'next' });
  return intro;
}

/** Everybody gives their two words to the opponent: "Hammer" and "Zange" (the first try of the first player is empty). */
async function giveWords(players: Phone[]) {
  const targets = new Map<string, string>();
  for (const [n, ph] of players.entries()) {
    for (let k = 0; k < 2; k++) {
      const v = await ph.ws.game(
        'words',
        (d) => d.current && d.answered === k,
        5000,
        `${ph.name} word ${k}`,
      );
      assert.equal(v.count, 2);
      assert.notEqual(v.current.target, ph.pid, 'never your own word');
      targets.set(ph.pid, v.current.target);
      if (n === 0 && k === 0) ph.ws.send({ t: 'game', a: 'word', i: v.current.i, text: '!!!' });
      ph.ws.send({ t: 'game', a: 'word', i: v.current.i, text: k ? 'Zange' : 'Hammer' });
    }
  }
  return targets;
}

test(
  'reimschlacht: words, bars, voice, reactions, votes, audience',
  { timeout: 120_000 },
  async () => {
    const { host, phones, by } = await setupTable(srv, ['Ra', 'Rb', 'Rc', 'Rd', 'Au']);
    const players = phones.slice(0, 4);
    const aud = phones[4];
    aud.ws.send({ t: 'watch', on: true });
    await host.wait(
      (m) => m.t === 'room' && m.players.find((p) => p.id === aud.pid)?.watching,
      3000,
      'watcher',
    );
    const intro = await start(host, { voice: true, words: 'opponent' });
    assert.equal(intro.voice, true);
    assert.equal(intro.words, 'opponent');

    const targets = await giveWords(players);
    // in a pair you give your words to your opponent
    for (const [a, b] of targets) assert.equal(targets.get(b), a);

    // punchlines: everybody rhymes – except Rd: no rhyme, and the second one is missing (stutter)
    const rd = players[3];
    for (const ph of players) {
      for (let k = 0; k < 2; k++) {
        if (ph === rd && k === 1) break;
        const v = await ph.ws.game(
          'write',
          (d) => d.current && d.answered === k,
          5000,
          `${ph.name} bar ${k}`,
        );
        assert.equal(v.current.word, k ? 'Zange' : 'Hammer', 'the word of the opponent');
        const feeder = [...targets].find(([, t]) => t === ph.pid)![0];
        assert.equal(v.current.wordBy, feeder, 'marked with who gave the word');
        const text =
          ph === rd
            ? 'Ich esse gerne Kekse'
            : k
              ? 'Ich warte schon so lange'
              : 'Was für ein Jammer';
        ph.ws.send({ t: 'game', a: 'bar', i: v.current.i, text });
      }
    }
    await host.game('write', (d) => d.done.length === 3, 5000, 'three done');
    host.send({ t: 'next' });
    await host.game('prep', () => true, 5000, 'microphone check');

    const seen = new Set<string>();
    for (let n = 1; n <= 2; n++) {
      const b = await host.game(
        'battle',
        (d) => d.battle === n && d.active === -1,
        10_000,
        `battle ${n}`,
      );
      assert.equal(b.rappers.length, 2);
      b.rappers.forEach((p) => seen.add(p));
      for (const [r, v] of b.verses.entries()) {
        assert.equal(v.pid, b.rappers[r]);
        assert.equal(v.bars[0].wordBy, b.rappers[1 - r], 'words come from the opponent');
        if (v.pid === rd.pid) {
          assert.equal(v.bars[0].rhymes, false);
          assert.equal(v.bars[1].punch, null, 'stutter');
        } else assert.ok(v.bars.every((x) => x.rhymes));
      }
      // the voice decides the tempo: 4 lines of 400 ms → the minimum line length
      assert.equal(b.timing[0].lineMs, 900);
      host.send({ t: 'next' });
      const v0 = await host.game(
        'battle',
        (d) => d.battle === n && d.active === 0,
        5000,
        'verse 1',
      );
      const ev = await host.event((e) => e.e === 'verse' && e.i === 0, 5000, 'verse audio');
      assert.ok(ev.audio && ev.audio.length > 100, 'the rapped verse comes along');
      // 🔥 from the others; the rapper on stage can't cheer for themself
      const fan = players.find((p) => !v0.rappers.includes(p.pid))!;
      const rapper = by(v0.rappers[0]);
      await fan.ws.game('battle', (d) => d.canReact, 5000, 'fan may react');
      rapper.ws.send({ t: 'game', a: 'react', kind: 'fire' });
      fan.ws.send({ t: 'game', a: 'react', kind: 'fire' });
      const re = await host.event((e) => e.e === 'react', 5000, 'reaction');
      assert.deepEqual(re, { e: 'react', kind: 'fire', to: 0 });
      host.send({ t: 'next' });
      await host.game('battle', (d) => d.battle === n && d.active === 1, 5000, 'verse 2');
      host.send({ t: 'next' });

      const vote = await host.game('vote', (d) => d.battle === n, 5000, `vote ${n}`);
      assert.equal(vote.voters.length, 2, 'the two outside the battle vote');
      for (const pid of vote.voters) {
        const ph = by(pid);
        await ph.ws.game('vote', (d) => d.battle === n && d.canVote, 5000);
        ph.ws.send({ t: 'game', a: 'vote', id: 0 });
      }
      aud.ws.send({ t: 'game', a: 'vote', id: 1 });
      const res = await host.game('result', (d) => d.battle === n, 5000, `result ${n}`);
      const [w, l] = res.options;
      assert.equal(res.winner, w.pid);
      assert.equal(res.sweep, w.pid, 'both votes → MIC DROP');
      assert.equal(w.points, 2 * POINTS.vote + POINTS.win + POINTS.sweep + w.rhymes * POINTS.rhyme);
      assert.equal(l.points, l.rhymes * POINTS.rhyme);
      assert.equal(w.fire, 1, 'one 🔥 counted');
      assert.equal(
        res.options.reduce((x, o) => x + o.audience, 0),
        1,
        'audience vote shown',
      );
      host.send({ t: 'next' });
    }
    assert.equal(seen.size, 4);
    await host.game('scores', (d) => d.last);
    host.send({ t: 'next' });
    const pod = await host.view('podium', 8000);
    assert.equal(pod.view.ranking.length, 4);
    host.send({ t: 'lobby' });
    aud.ws.send({ t: 'watch', on: false });
    for (const ph of phones) ph.ws.close();
    host.close();
  },
);

test(
  'reimschlacht: a battle of three – the rappers vote for each other',
  { timeout: 90_000 },
  async () => {
    const { host, phones, by } = await setupTable(srv, ['Ta', 'Tb', 'Tc']);
    await start(host, { voice: false, words: 'opponent' });
    const targets = await giveWords(phones);
    assert.equal(new Set(targets.values()).size, 3, 'everybody gets words from somebody else');
    for (const ph of phones) {
      for (let k = 0; k < 2; k++) {
        const v = await ph.ws.game(
          'write',
          (d) => d.current && d.answered === k,
          5000,
          `${ph.name} bar ${k}`,
        );
        ph.ws.send({ t: 'game', a: 'bar', i: v.current.i, text: k ? 'So lange' : 'Jammer' });
      }
    }
    const b = await host.game('battle', (d) => d.active === -1, 8000, 'battle');
    assert.equal(b.rappers.length, 3);
    assert.equal(b.timing[0].lineMs, BAR_MS, 'without a voice: one line per bar');
    b.verses.forEach((v, r) => assert.equal(v.bars[0].wordBy, b.rappers[(r + 1) % 3]));
    for (let k = 0; k < 4; k++) host.send({ t: 'next' });
    const vote = await host.game('vote', () => true, 8000, 'vote');
    assert.equal(vote.voters.length, 3);
    // everybody votes for the next rapper (a vote for yourself is ignored)
    for (const [r, pid] of b.rappers.entries()) {
      const ph = by(pid);
      const pv = await ph.ws.game('vote', (d) => d.canVote, 5000);
      assert.equal(pv.mine, r);
      ph.ws.send({ t: 'game', a: 'vote', id: r });
      ph.ws.send({ t: 'game', a: 'vote', id: (r + 1) % 3 });
    }
    const res = await host.game('result', () => true, 5000, 'result');
    assert.ok(res.options.every((o) => o.voters.length === 1 && !o.voters.includes(o.pid)));
    assert.equal(res.winner, null, 'three-way tie');
    host.send({ t: 'next' });
    await host.game('scores', (d) => d.last);
    host.send({ t: 'lobby' });
    for (const ph of phones) ph.ws.close();
    host.close();
  },
);

test('reimschlacht: own words (the default) with der/die/das', { timeout: 90_000 }, async () => {
  const { host, phones } = await setupTable(srv, ['Sa', 'Sb', 'Sc']);
  const schema = await schemaOf(host, 'rap');
  assert.equal(schema.find((f) => f.key === 'words').default, 'self');
  const intro = await start(host, { voice: false, words: undefined });
  assert.equal(intro.words, 'self');
  const tasks = new Map<string, { pre: string; gendered: boolean }>();
  for (const ph of phones) {
    for (let k = 0; k < 2; k++) {
      const v = await ph.ws.game(
        'words',
        (d) => d.current && d.answered === k,
        5000,
        `${ph.name} word ${k}`,
      );
      assert.equal(v.current.target, ph.pid, 'you fill in your own lines');
      tasks.set(`${ph.pid}${k}`, v.current);
      // typed with an article, but the button says plural: the button wins
      ph.ws.send({
        t: 'game',
        a: 'word',
        i: v.current.i,
        text: k ? 'die Zange' : 'Hammer',
        g: k ? 'pl' : undefined,
      });
    }
  }
  for (const ph of phones) {
    for (let k = 0; k < 2; k++) {
      const v = await ph.ws.game(
        'write',
        (d) => d.current && d.answered === k,
        5000,
        `${ph.name} bar ${k}`,
      );
      const task = tasks.get(`${ph.pid}${v.current.i}`)!;
      assert.equal(v.current.wordBy, ph.pid);
      if (task.gendered) {
        assert.equal(v.current.word, k ? 'Zange' : 'Hammer', 'the article is not part of the word');
        assert.equal(
          v.current.pre,
          inflect(task.pre, k ? 'pl' : 'm'),
          'the line follows the gender',
        );
        assert.ok(!/[{}|]/.test(v.current.pre));
      } else assert.equal(v.current.word, k ? 'die Zange' : 'Hammer');
      ph.ws.send({ t: 'game', a: 'bar', i: v.current.i, text: k ? 'So lange' : 'Jammer' });
    }
  }
  const b = await host.game('battle', (d) => d.active === -1, 8000, 'battle');
  b.verses.forEach((v) =>
    assert.ok(v.bars.every((x) => x.wordBy === v.pid && !/[{}|]/.test(x.pre))),
  );
  host.send({ t: 'lobby' });
  for (const ph of phones) ph.ws.close();
  host.close();
});
