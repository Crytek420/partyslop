// Deine Mutter Battle: 1v1 roast battles (tournament / quick battle) with prepared jokes or
// freestyle, crowd 🔥/🍅, hype – and the winner's "Mutterficker" achievement, censored in SFW lobbies.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startServer,
  setupTable,
  req,
  schemaOf,
  type TestServer,
  type Msg,
  type Phone,
  type Client,
} from './helpers.ts';
import { allGames } from '../server/games/index.ts';
import { I18n } from '../server/i18n.ts';
import { achText, buildRegistry } from '../server/achievements.ts';
import { loadStarterSets } from '../server/games/mutter/index.ts';
import {
  bracketSize,
  bracketStages,
  roundWinner,
  hypeFor,
  judgeVotes,
  parseRating,
  roastLevel,
  roundRobin,
  roundsToWin,
  seedPairs,
  stageBestOf,
} from '../server/games/mutter/rules.ts';
import type { GameDef } from '../server/types.ts';

const KEY = 'mutter:mutterficker';

test('rules: round robin – everybody meets everybody once, nobody twice a matchday', () => {
  for (const n of [2, 3, 4, 5, 6, 7, 8]) {
    const players = Array.from({ length: n }, (_, i) => `p${i}`);
    const days = roundRobin(players);
    const pairs = days.flat().map(([a, b]) => [a, b].sort().join('-'));
    assert.equal(pairs.length, (n * (n - 1)) / 2, `${n}: all pairs`);
    assert.equal(new Set(pairs).size, pairs.length, `${n}: no pair twice`);
    for (const d of days) {
      const ps = d.flat();
      assert.equal(new Set(ps).size, ps.length, `${n}: once per matchday`);
    }
  }
});

test('rules: bracket sizes, stages and seeding', () => {
  assert.deepEqual([2, 3, 4, 5, 7, 8, 12].map(bracketSize), [2, 2, 4, 4, 4, 8, 8]);
  assert.deepEqual(bracketStages(2), ['final']);
  assert.deepEqual(bracketStages(4), ['semi', 'final']);
  assert.deepEqual(bracketStages(8), ['quarter', 'semi', 'final']);
  assert.deepEqual(seedPairs(['1', '2', '3', '4']), [
    ['1', '4'],
    ['2', '3'],
  ]);
  // 1 and 2 can only meet in the final
  const q = seedPairs(['1', '2', '3', '4', '5', '6', '7', '8']);
  assert.ok(q.slice(0, 2).flat().includes('1') && q.slice(2).flat().includes('2'));
  assert.deepEqual(
    [0, 1, 2].map((i) => stageBestOf(3, i, true)),
    [3, 5, 7],
  );
  assert.deepEqual(
    [0, 1, 2].map((i) => stageBestOf(3, i, false)),
    [3, 3, 3],
  );
  assert.deepEqual([3, 5, 7, 9].map(roundsToWin), [2, 3, 4, 5]);
});

test('rules: roast levels, round winner, hype, the AI judge', () => {
  assert.equal(roastLevel(0, 1, 3), -1, 'more tomatoes: flop');
  assert.equal(roastLevel(1, 1, 3), 0);
  assert.equal(roastLevel(2, 0, 3), 1);
  assert.equal(roastLevel(4, 0, 3), 2);
  assert.equal(roastLevel(9, 0, 3), 3);
  assert.equal(roundWinner({ pid: 'a', net: 3 }, { pid: 'b', net: 5 }), 'b');
  assert.equal(roundWinner({ pid: 'a', net: 3 }, { pid: 'b', net: 3 }), null);
  assert.deepEqual([1, 2, 3, 4].map(hypeFor), [0, 2, 4, 6], 'hype stacks');
  assert.deepEqual(judgeVotes(10), { fire: 9, boo: 0, voters: 3 });
  assert.equal(roastLevel(judgeVotes(10).fire, 0, 3), 3);
  assert.ok(judgeVotes(1).boo > judgeVotes(1).fire, 'a 1 flops');
  assert.equal(parseRating('8'), 8);
  assert.equal(parseRating('Ich gebe eine 10/10'), 10);
  assert.equal(parseRating('keine Ahnung'), null);
});

test('achievement: the plain name in 18+ lobbies, a censored one in SFW lobbies', () => {
  const de = buildRegistry(allGames, new I18n('de', allGames).t).get(KEY)!;
  assert.equal(achText(de, false).name, 'Mutterficker');
  assert.equal(achText(de, true).name, 'Mutter★★★★★');
  assert.equal(achText(de, true).desc, de.desc, 'the description is clean anyway');
  const en = buildRegistry(allGames, new I18n('en', allGames).t).get(KEY)!;
  assert.equal(achText(en, false).name, 'Motherfucker');
  assert.equal(achText(en, true).name, 'Mother★★★★★');
  const bomb = buildRegistry(allGames, new I18n('de', allGames).t).get('mutter:mama_bombe')!;
  assert.equal(bomb.sfw, undefined);
  assert.equal(achText(bomb, true).name, bomb.name);
});

test('achievement: without own SFW texts an nsfw name is masked like player text', () => {
  const game = {
    id: 'x',
    achievements: [{ id: 'a', icon: '🔥', nsfw: true }],
  } as unknown as GameDef;
  const texts: Record<string, string> = {
    'x.ach.a.name': 'Fucking Legend',
    'x.ach.a.desc': 'Nice',
  };
  const reg = buildRegistry(new Map([['x', game]]), (k) => texts[k] ?? k);
  assert.deepEqual(reg.get('x:a')!.sfw, { name: '★★★★★★ Legend', desc: 'Nice' });
});

test('content: sentence starters about mothers, the 18+ set is marked', () => {
  const sets = loadStarterSets(null);
  assert.ok(sets.length >= 3);
  assert.ok(sets.some((s) => s.nsfw));
  assert.ok(sets.filter((s) => !s.nsfw).reduce((n, s) => n + s.starters.length, 0) >= 50);
  for (const s of sets)
    for (const p of s.starters) {
      assert.match(p, /Mutter/, p);
      assert.doesNotMatch(p, /___/, p);
    }
});

// ------------------------------------------------------------------ playing

const parse = (d: unknown) => JSON.parse(String(d)) as Msg;

/**
 * Plays automatically: phones write `jokes` jokes, fire the first one, and react – the attacker
 * earlier in `order` gets 3× 🔥, the other one a 🍅 (so there's always a winner). The TV skips
 * every wait (votes after a moment, so the reactions arrive). Returns a stop function.
 */
function autoplay(
  host: Client,
  phones: Phone[],
  order: string[],
  { jokes = 20, freestyle = '' } = {},
) {
  const better = (a: string, b: string) => order.indexOf(a) < order.indexOf(b);
  const done = new Set<string>();
  const once = (k: string, fn: () => void, ms = 0) => {
    if (done.has(k)) return;
    done.add(k);
    setTimeout(fn, ms);
  };
  const offs: (() => void)[] = [];
  for (const ph of phones) {
    const on = (raw: unknown) => {
      const m = parse(raw);
      if (m.t !== 'view' || m.view?.screen !== 'game') return;
      const d = m.view.data;
      const send = (o: object) => ph.ws.send({ t: 'game', ...o });
      if (d.screen === 'write' && d.jokes.length < jokes)
        once(`${ph.pid}w${d.key}${d.jokes.length}`, () =>
          send({ a: 'write', text: `Deine Mutter ${ph.name} ${d.key} ${d.jokes.length}` }),
        );
      if (d.screen !== 'battle') return;
      if (d.role === 'fighter' && d.myTurn && d.state === 'pick')
        once(`${ph.pid}p${d.key}-${d.turnN}`, () => send({ a: 'pick', id: d.jokes[0].id }));
      if (d.role === 'fighter' && d.myTurn && d.state === 'freestyle' && freestyle)
        once(`${ph.pid}f${d.key}-${d.turnN}`, () => {
          for (let i = 0; i < 4; i++)
            send({ a: 'mic', pcm: Buffer.alloc(4800).toString('base64') });
          setTimeout(() => send({ a: 'stop' }), 150);
        });
      const vote = d.role === 'voter' ? d.voteOpen && d.attacker : d.canVote;
      if (vote) {
        const attacker = d.role === 'voter' ? d.attacker : d.opponent;
        const target = attacker === d.a ? d.b : d.a;
        const good = d.role === 'voter' ? better(attacker, target) : better(attacker, ph.pid);
        once(`${ph.pid}v${d.key}-${d.turnN}`, () => {
          if (good) for (let i = 0; i < 4; i++) send({ a: 'react', kind: 'fire' });
          else send({ a: 'react', kind: 'boo' });
        });
      }
    };
    ph.ws.ws.on('message', on);
    offs.push(() => ph.ws.ws.off('message', on));
  }
  const tv = (raw: unknown) => {
    const m = parse(raw);
    if (m.t !== 'view' || m.view?.screen !== 'game') return;
    const d = m.view.data;
    const next = () => host.send({ t: 'next' });
    if (d.screen === 'write') {
      if (Object.values(d.counts as Record<string, number>).every((n) => n >= jokes))
        once(`tw${d.key}`, next, 50);
    } else if (d.screen === 'battle') {
      const t = d.turn;
      if (!t) once(`tx${d.key}-${d.round}-${d.a.rounds}-${d.b.rounds}`, next, 30);
      else if (t.state === 'deliver' || t.state === 'countdown' || t.state === 'done')
        once(`t${d.stage.kind}${d.stage.match}-${t.n}${t.state}`, next, 30);
      else if (t.state === 'vote') once(`t${d.stage.kind}${d.stage.match}-${t.n}vote`, next, 400);
    } else once(`t${d.key}`, next, 50);
  };
  host.ws.on('message', tv);
  offs.push(() => host.ws.off('message', tv));
  return () => offs.forEach((f) => f());
}

const SETTINGS = {
  bestOf: '3',
  escalate: false,
  writeTime: 120,
  topUpTime: 0,
  voteTime: 5,
};

let srv: TestServer;
before(async () => {
  srv = await startServer({ env: { BETA_GAMES: '1' } });
});
after(async () => {
  await srv?.stop();
});

test('settings: modes, best of (no separate exchanges); hints without voice and transcription', async () => {
  const { host } = await setupTable(srv, ['Sa', 'Sb']);
  const schema = await schemaOf(host, 'mutter');
  const field = (k: string) => schema.find((f: Msg) => f.key === k);
  assert.deepEqual(
    field('mode').options.map((o: Msg) => o.value),
    ['tournament', 'quick'],
  );
  assert.deepEqual(
    field('bestOf').options.map((o: Msg) => o.value),
    ['3', '5', '7', '9'],
  );
  assert.equal(field('exchanges'), undefined, 'a round is one exchange');
  assert.equal(field('escalate').type, 'bool');
  assert.ok(field('voiceInfo') && !field('voice'), 'no TTS: a hint');
  assert.ok(field('freestyleInfo'), 'no STT: a hint');
  assert.ok(
    field('sets').options.some((o: Msg) => o.nsfw),
    '18+ set in 18+ lobbies',
  );
  host.send({ t: 'closeLobby' });
});

test('writing: "Mischen" shows other sentence starters', async () => {
  const { host, phones } = await setupTable(srv, ['Wa', 'Wb']);
  const [wa] = phones;
  host.send({ t: 'start', gameId: 'mutter', settings: { ...SETTINGS, mode: 'quick' } });
  await host.game('intro');
  host.send({ t: 'next' });
  const before = await wa.ws.game('write', () => true, 5000, 'write');
  assert.equal(before.starters.length, 5);
  wa.ws.send({ t: 'game', a: 'shuffle' });
  const after = await wa.ws.game(
    'write',
    (d: Msg) => d.starters.join() !== before.starters.join(),
    5000,
    'shuffled',
  );
  assert.equal(after.starters.length, 5);
  assert.ok(
    after.starters.every((x: string) => !before.starters.includes(x)),
    'all new',
  );
  host.send({ t: 'closeLobby' });
});

/** A 2-player tournament (the final only): `winner` gets the fire. */
async function finalOnly(host: Client, phones: Phone[], winner: Phone) {
  const loser = phones.find((p) => p !== winner)!;
  const stop = autoplay(host, phones, [winner.pid, loser.pid]);
  host.send({
    t: 'start',
    gameId: 'mutter',
    settings: { ...SETTINGS, mode: 'tournament', bestOf: '5' },
  });
  // no voters, no AI: the two rate each other
  const v = await winner.ws.game(
    'battle',
    (d: Msg) => d.role === 'fighter' && d.canVote,
    15_000,
    'fighters rate',
  );
  assert.equal(v.opponent, loser.pid);
  const bracket = await host.game('bracket', () => true, 30_000, 'bracket');
  assert.equal(bracket.stages[0].kind, 'final');
  const res = await host.game('matchResult', () => true, 60_000, 'match result');
  assert.equal(res.winner, winner.pid);
  assert.equal(res[res.a.pid === winner.pid ? 'a' : 'b'].rounds, 3, 'best of 5: three rounds');
  assert.equal(res[res.a.pid === winner.pid ? 'b' : 'a'].rounds, 0);
  const sum = await host.game('summary', () => true, 30_000, 'summary');
  assert.equal(sum.best.pid, winner.pid);
  assert.ok(sum.worst);
  stop();
}

test(
  'a 2-player final: the winner becomes a Mutterficker – a Mutter★★★★★ in SFW lobbies',
  { timeout: 120_000 },
  async () => {
    const { host, phones } = await setupTable(srv, ['Ma', 'Mb']);
    const [ma, mb] = phones;
    await finalOnly(host, phones, ma);
    const ach = await ma.ws.wait(
      (m) => m.t === 'achievement' && m.ach.key === KEY,
      15_000,
      'achievement',
    );
    assert.equal(ach.ach.name, 'Mutterficker', '18+ lobby: plain');
    const podium = await host.view('podium', 15_000);
    assert.equal(podium.view.ranking[0].id, ma.pid);
    const details = async (ph: Phone) =>
      (await req('GET', `${srv.P}/api/profile/details`, { cookie: ph.cookie })).json;
    assert.ok(
      !(await details(mb)).achievements.find((a: Msg) => a.key === KEY).unlocked,
      'only the winner',
    );
    assert.ok(
      (await details(ma)).achievements.find((a: Msg) => a.key === 'mutter:hype').unlocked,
      'won 3 in a row: hype',
    );

    // worn as a title, then SFW: censored everywhere
    assert.equal(
      (await req('POST', `${srv.P}/api/profile/title`, { cookie: ma.cookie, body: { key: KEY } }))
        .status,
      200,
    );
    const titleOf = (m: Msg) => m.players.find((p: Msg) => p.id === ma.pid)?.title?.text;
    await host.wait((m) => m.t === 'room' && titleOf(m) === 'Mutterficker', 3000, 'title 18+');
    const tv: string[] = [];
    host.ws.on('message', (d) => tv.push(String(d)));
    host.send({ t: 'sfw', on: true });
    await host.wait(
      (m) => m.t === 'room' && m.sfw && titleOf(m) === 'Mutter★★★★★',
      3000,
      'title SFW',
    );
    assert.equal(
      (await details(ma)).achievements.find((a: Msg) => a.key === KEY).name,
      'Mutter★★★★★',
    );
    const shop = (await req('GET', `${srv.P}/api/shop`, { cookie: ma.cookie })).json;
    assert.equal(shop.titles.find((x: Msg) => x.key === KEY).text, 'Mutter★★★★★');
    assert.ok(
      !(await schemaOf(host, 'mutter'))
        .find((f: Msg) => f.key === 'sets')
        .options.some((o: Msg) => o.nsfw),
      'no 18+ set',
    );

    host.send({ t: 'lobby' });
    await host.wait((m) => m.t === 'room' && m.phase === 'lobby', 5000, 'lobby');
    await finalOnly(host, phones, ma);
    const again = await ma.ws.wait(
      (m) => m.t === 'achievement' && m.ach.key === KEY,
      15_000,
      'achievement SFW',
    );
    assert.equal(again.ach.name, 'Mutter★★★★★', 'SFW lobby: censored toast');
    assert.ok(!tv.some((m) => m.includes('Mutterficker')), 'the TV never got the plain name');
    host.send({ t: 'sfw', on: false });
    host.send({ t: 'closeLobby' });
  },
);

test(
  'tournament with 3 players: a qualifier first, then the final of the best two',
  { timeout: 120_000 },
  async () => {
    const { host, phones } = await setupTable(srv, ['Ta', 'Tb', 'Tc']);
    const [a, b, c] = phones;
    const stop = autoplay(host, phones, [a.pid, b.pid, c.pid]);
    host.send({
      t: 'start',
      gameId: 'mutter',
      settings: { ...SETTINGS, mode: 'tournament', topUpTime: 30 },
    });
    // the third one votes in a qualifier match
    const watching = await host.game(
      'battle',
      (d: Msg) => d.stage.kind === 'qualifier',
      30_000,
      'qualifier',
    );
    const voter = phones.find((p) => p.pid !== watching.a.pid && p.pid !== watching.b.pid)!;
    await voter.ws.game('battle', (d: Msg) => d.role === 'voter' && d.voteOpen, 15_000, 'voter');
    const st = await host.game(
      'standings',
      (d: Msg) => d.title === 'qualifier' && d.last,
      90_000,
      'qualifier table',
    );
    assert.deepEqual(
      st.standings.slice(0, 2).map((r: Msg) => r.pid),
      [a.pid, b.pid],
    );
    // top-up before the final: only the two finalists write, the knocked-out one just watches
    const topUp = await host.game(
      'write',
      (d: Msg) => d.topUp && d.players.length === 2,
      30_000,
      'top-up for the final',
    );
    assert.deepEqual([...topUp.players].sort(), [a.pid, b.pid].sort());
    const out = await c.ws.game('wait', (d: Msg) => d.out, 10_000, 'knocked out');
    assert.equal(out.next, null);
    c.ws.send({ t: 'game', a: 'write', text: 'Deine Mutter zu spät' });
    const fin = await host.game('battle', (d: Msg) => d.stage.kind === 'final', 30_000, 'final');
    assert.deepEqual([fin.a.pid, fin.b.pid].sort(), [a.pid, b.pid].sort());
    const podium = await host.view('podium', 90_000);
    assert.deepEqual(
      podium.view.ranking.map((r: Msg) => r.id),
      [a.pid, b.pid, c.pid],
    );
    stop();
    host.send({ t: 'closeLobby' });
  },
);

test(
  'quick battle: everybody against everybody, the most fire wins',
  { timeout: 120_000 },
  async () => {
    const { host, phones } = await setupTable(srv, ['Qa', 'Qb', 'Qc']);
    const [a, b, c] = phones;
    const stop = autoplay(host, phones, [b.pid, a.pid, c.pid]);
    host.send({ t: 'start', gameId: 'mutter', settings: { ...SETTINGS, mode: 'quick' } });
    const matches = new Set<string>();
    const seen = (raw: unknown) => {
      const m = parse(raw);
      const d = m.t === 'view' && m.view?.data;
      if (d?.screen === 'matchup') matches.add([d.a.pid, d.b.pid].sort().join());
    };
    host.ws.on('message', seen);
    const st = await host.game('standings', (d: Msg) => d.last, 90_000, 'table');
    host.ws.off('message', seen);
    assert.equal(matches.size, 3, 'every pair once');
    assert.equal(st.standings[0].pid, b.pid);
    const podium = await host.view('podium', 30_000);
    assert.equal(podium.view.ranking[0].id, b.pid);
    stop();
    host.send({ t: 'closeLobby' });
  },
);

test(
  'freestyle (live transcript), the AI judge with too few voters, the read-out',
  { timeout: 120_000 },
  async () => {
    const ai = await startServer({
      env: {
        BETA_GAMES: '1',
        MODERATOR_PROVIDER: 'mock',
        MODERATOR_MOCK_TTS: '1',
        MODERATOR_MOCK_REPLY: '9',
        MODERATOR_MOCK_STT: 'Deine Mutter ist so alt, sie kennt Goethe persönlich',
      },
    });
    try {
      const { host, phones } = await setupTable(ai, ['Fa', 'Fb']);
      const [fa, fb] = phones;
      const schema = await schemaOf(host, 'mutter');
      assert.equal(
        schema.find((f: Msg) => f.key === 'voice')?.default,
        true,
        'voice on by default',
      );
      assert.ok(!schema.some((f: Msg) => f.key === 'freestyleInfo'), 'transcription available');
      // only one joke each: the second turn of each player is a (forced) freestyle
      const stop = autoplay(host, phones, [fa.pid, fb.pid], { jokes: 1, freestyle: 'yes' });
      host.send({
        t: 'start',
        gameId: 'mutter',
        settings: { ...SETTINGS, mode: 'tournament', voice: true },
      });
      const read = await host.event((e: Msg) => e.e === 'read', 30_000, 'read-out');
      assert.ok(Buffer.from(read.audio, 'base64').length > 100);
      // the AI judge rates (2 players, nobody else) – the fighters can't
      const judged = await host.game('battle', (d: Msg) => d.turn?.judged, 30_000, 'judged');
      assert.ok(judged.turn.fire >= 7, 'a 9 is a lot of fire');
      const fv = await fa.ws.game('battle', (d: Msg) => d.role === 'fighter', 5000, 'fighter view');
      assert.equal(fv.transcribe, true);
      const forced = await host.game(
        'battle',
        (d: Msg) => d.turn?.state === 'countdown',
        60_000,
        'forced freestyle',
      );
      assert.ok(forced.turn.endsAt - Date.now() <= 3100);
      const live = await host.game(
        'battle',
        (d: Msg) => d.turn?.state === 'freestyle' && d.turn.text,
        15_000,
        'live text',
      );
      assert.match(live.turn.text, /^Deine/);
      const voted = await host.game(
        'battle',
        (d: Msg) => d.turn?.freestyle && d.turn.state === 'vote',
        15_000,
        'freestyle vote',
      );
      assert.equal(voted.turn.text, 'Deine Mutter ist so alt, sie kennt Goethe persönlich');
      stop();
      host.send({ t: 'closeLobby' });
    } finally {
      await ai.stop();
    }
  },
);
