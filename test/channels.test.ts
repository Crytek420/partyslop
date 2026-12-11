// Release channels: beta games are only offered in the beta channel (:beta, dev) or with BETA_GAMES=1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allGames, enabledGames } from '../server/games/index.ts';
import { startServer, openHost, type Msg } from './helpers.ts';

// The games out of beta. Listed instead of the beta ones on purpose: a new game starts in beta and
// so doesn't touch this file (no conflicts between parallel game branches) – only taking a game
// out of beta adds it here.
const STABLE = [
  'quiz',
  'poker',
  'songs',
  'whoami',
  'bluff',
  'price',
  'draw',
  'taboo',
  'geo',
  'durak',
  'quip',
  'memory',
  'salad',
  'rap',
];
const BETA = [...allGames.keys()].filter((id) => !STABLE.includes(id));

test('every game outside STABLE is flagged beta – new games start in beta', () => {
  for (const id of STABLE) assert.ok(allGames.has(id), `${id} (in STABLE) exists`);
  for (const g of allGames.values())
    assert.equal(!!g.beta, !STABLE.includes(g.id), `${g.id}: beta flag`);
});

test('enabledGames leaves out beta games unless they are on', () => {
  const stable = enabledGames(false);
  for (const id of BETA) assert.ok(!stable.has(id), `${id} hidden`);
  assert.ok(stable.has('quiz'));
  assert.equal(enabledGames(true).size, allGames.size);
});

async function lobbyGames(env: Record<string, string>) {
  const srv = await startServer({ env });
  try {
    const host = await openHost(srv);
    const room = await host.wait((m: Msg) => m.t === 'room');
    host.close();
    return room.games as { id: string; beta: boolean }[];
  } finally {
    await srv.stop();
  }
}

test(
  'stable channel: no beta games in the lobby, BETA_GAMES=1 brings them back with the badge flag',
  { timeout: 30_000 },
  async () => {
    const stable = await lobbyGames({ RELEASE_CHANNEL: 'stable' });
    assert.ok(stable.length > 0);
    assert.ok(
      stable.every((g) => !g.beta && !BETA.includes(g.id)),
      'stable lobby has no beta games',
    );

    const optIn = await lobbyGames({ RELEASE_CHANNEL: 'stable', BETA_GAMES: '1' });
    assert.deepEqual(
      optIn
        .filter((g) => g.beta)
        .map((g) => g.id)
        .sort(),
      [...BETA].sort(),
    );
    assert.ok(optIn.find((g) => g.id === 'quiz')?.beta === false);
  },
);
