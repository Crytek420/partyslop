// Discord bot: the lobby card, the roster picture, the sync rules (fake transport, no network)
// and the server integration without a real Discord connection.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {
  buildCard,
  countComponents,
  escapeMd,
  joinLink,
  tvLink,
  type LobbySnapshot,
  type SnapPlayer,
} from '../server/discord/card.ts';
import { renderRoster, rosterSize, imageName, woffToSfnt, TILE } from '../server/discord/roster.ts';
import { LobbyPoster, type DiscordTransport, type OutMessage } from '../server/discord/bot.ts';
import { clientIdFromToken, inviteUrl, statusText } from '../server/discord/index.ts';
import { appVersion } from '../server/config.ts';
import { Room } from '../server/room.ts';
import { startServer, adminReq, openHost, type TestServer } from './helpers.ts';
import type { Deps, DiscordState } from '../server/types.ts';

const t = (key: string, params: Record<string, string | number> = {}) =>
  `${key}${Object.entries(params)
    .map(([k, v]) => ` ${k}=${v}`)
    .join('')}`;

function player(i: number, extra: Partial<SnapPlayer> = {}): SnapPlayer {
  return {
    id: `p${i}`,
    name: `Spieler ${i}`,
    color: '#3b5dc9',
    avatar: null,
    avatarV: 0,
    online: true,
    playing: false,
    watching: false,
    bot: false,
    ...extra,
  };
}

function snap(extra: Partial<LobbySnapshot> = {}): LobbySnapshot {
  return {
    code: 'ABCDE',
    hidden: false,
    joinBase: 'https://party.example.com',
    phase: 'lobby',
    host: 'Anna',
    createdAt: 1_700_000_000_000,
    game: {
      id: 'quiz',
      icon: '🔢',
      name: 'Schätzomat',
      tagline: 'Schätzen!',
      minPlayers: 1,
      maxPlayers: 24,
    },
    players: [player(1), player(2)],
    ...extra,
  };
}

/** all strings somewhere in the card */
const texts = (c: unknown): string => JSON.stringify(c);

// ------------------------------------------------------------------ card

test('card: join link button, game line, ≤ 40 components even with 24 players', () => {
  const s = snap({ players: Array.from({ length: 24 }, (_, i) => player(i)) });
  const card = buildCard(s, t);
  assert.ok(
    countComponents(card.components) <= 40,
    `components: ${countComponents(card.components)}`,
  );
  assert.equal(card.flags, 1 << 15);
  assert.equal(joinLink(s), 'https://party.example.com/join/ABCDE');
  const json = texts(card.components);
  assert.match(
    json,
    /"style":5,"label":"discord\.join","emoji":\{"name":"🎮"\},"url":"https:\/\/party\.example\.com\/join\/ABCDE"/,
  );
  assert.match(json, /discord\.join"/);
  assert.equal(tvLink(s), 'https://party.example.com/tv/ABCDE');
  assert.match(
    json,
    /"style":5,"label":"discord\.watch","emoji":\{"name":"📺"\},"url":"https:\/\/party\.example\.com\/tv\/ABCDE"/,
  );
  assert.match(json, /attachment:\/\/roster\.png/);
  assert.match(json, /discord\.selected game=\*\*Schätzomat\*\*/);
  assert.match(json, /discord\.players n=24/);
  assert.ok(card.roster);
});

test('card: running game changes label and line, empty lobby has no picture', () => {
  const running = texts(buildCard(snap({ phase: 'game' }), t).components);
  assert.match(running, /discord\.joinRunning/);
  assert.match(running, /discord\.running/);
  const empty = buildCard(snap({ players: [] }), t);
  assert.equal(empty.roster, false);
  assert.doesNotMatch(texts(empty.components), /attachment:/);
  assert.match(texts(empty.components), /discord\.empty/);
});

test('card: offline players only while they play, watchers and bots marked, markdown escaped', () => {
  const card = buildCard(
    snap({
      players: [
        player(1, { name: '*Bold*_x' }),
        player(2, { online: false }),
        player(3, { online: false, playing: true }),
        player(4, { watching: true }),
        player(5, { bot: true }),
      ],
    }),
    t,
  );
  const json = texts(card.components);
  assert.match(json, /\\\\\*Bold\\\\\*\\\\_x/);
  assert.doesNotMatch(json, /Spieler 2/);
  assert.match(json, /💤 Spieler 3/);
  assert.match(json, /discord\.watchers n=1:\*\* Spieler 4/);
  assert.match(json, /🤖 Spieler 5/);
  assert.equal(escapeMd('a_b*c'), 'a\\_b\\*c');
});

test('card: hash changes with what is shown, not otherwise', () => {
  const a = buildCard(snap(), t).hash;
  assert.equal(buildCard(snap(), t).hash, a);
  assert.notEqual(buildCard(snap({ phase: 'game' }), t).hash, a);
  assert.notEqual(buildCard(snap({ players: [player(1), player(2, { avatarV: 3 })] }), t).hash, a);
  assert.notEqual(buildCard(snap({ code: 'XYZAB' }), t).hash, a);
});

// ------------------------------------------------------------------ roster picture

test('roster: size grows with the players, selfies and color tiles render', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-roster-'));
  try {
    const selfie = path.join(dir, 'p0.png');
    await sharp({ create: { width: 128, height: 128, channels: 3, background: '#ff0000' } })
      .png()
      .toFile(selfie);
    for (const n of [1, 6, 7, 24]) {
      const players = Array.from({ length: n }, (_, i) =>
        player(
          i,
          i === 0 ? { avatar: selfie, avatarV: 1 } : { online: i % 5 !== 3, playing: true },
        ),
      );
      const png = await renderRoster(players);
      const meta = await sharp(png).metadata();
      const size = rosterSize(n);
      assert.equal(meta.width, size.width, `width for ${n}`);
      assert.equal(meta.height, size.height, `height for ${n}`);
    }
    assert.deepEqual([rosterSize(24).cols, rosterSize(24).rows], [6, 4]);
    // the selfie is used – or not, with DISCORD_AVATARS=0
    const pixel = async (avatars: boolean) => {
      const png = await renderRoster([player(0, { avatar: selfie, avatarV: 1 })], { avatars });
      const { data } = await sharp(png)
        .extract({ left: 16 + TILE / 2, top: 16 + TILE / 2, width: 1, height: 1 })
        .raw()
        .toBuffer({ resolveWithObject: true });
      return [...data.subarray(0, 3)];
    };
    assert.deepEqual(await pixel(true), [255, 0, 0]);
    assert.notDeepEqual(await pixel(false), [255, 0, 0]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('roster: names keep Latin-1 only and are shortened; WOFF unpacks to a TrueType font', () => {
  assert.equal(imageName('Jürgen 😂'), 'Jürgen');
  assert.equal(imageName('😂'), '?');
  assert.equal(imageName('Maximilian-Alexander'), 'Maximilian-.');
  const woff = fs.readFileSync(
    path.resolve('node_modules/@fontsource/vt323/files/vt323-latin-400-normal.woff'),
  );
  const ttf = woffToSfnt(woff);
  assert.equal(ttf.readUInt32BE(0), 0x00010000);
  assert.throws(() => woffToSfnt(Buffer.from('nope')));
});

test('invite link and application id from the token', () => {
  const id = '123456789012345678';
  assert.equal(clientIdFromToken(`${Buffer.from(id).toString('base64')}.xyz.abc`), id);
  assert.equal(clientIdFromToken('garbage'), '');
  const url = inviteUrl(id);
  assert.match(
    url,
    /^https:\/\/discord\.com\/oauth2\/authorize\?client_id=123456789012345678&scope=bot%20applications\.commands&permissions=\d+$/,
  );
});

// ------------------------------------------------------------------ sync rules

type Call = [op: 'send' | 'edit' | 'remove', channel: string, id: string, msg?: OutMessage];

class FakeTransport implements DiscordTransport {
  calls: Call[] = [];
  n = 0;
  /** channel → Discord error code thrown on every call there */
  broken = new Map<string, number>();
  /** messages a human deleted */
  deleted = new Set<string>();
  check(ch: string) {
    const code = this.broken.get(ch);
    if (code) throw Object.assign(new Error(`error ${code}`), { code });
  }
  async send(ch: string, msg: OutMessage) {
    this.check(ch);
    const id = `m${++this.n}`;
    this.calls.push(['send', ch, id, msg]);
    return id;
  }
  async edit(ch: string, id: string, msg: OutMessage) {
    this.check(ch);
    if (this.deleted.has(id)) throw Object.assign(new Error('Unknown Message'), { code: 10008 });
    this.calls.push(['edit', ch, id, msg]);
  }
  async remove(ch: string, id: string) {
    this.check(ch);
    this.calls.push(['remove', ch, id]);
  }
  take(): string[] {
    const out = this.calls.map(([op, ch, id]) => `${op} ${ch} ${id}`);
    this.calls = [];
    return out.sort();
  }
}

function setup(opts: { state?: DiscordState; graceMs?: number } = {}) {
  const lobbies = new Map<string, LobbySnapshot>();
  const state: DiscordState = opts.state ?? { channels: {}, messages: {} };
  let renders = 0;
  let saves = 0;
  const poster = new LobbyPoster(
    state,
    {
      codes: () => [...lobbies.keys()],
      snapshot: (code) => lobbies.get(code) ?? null,
    },
    {
      t,
      throttleMs: 20,
      coalesceMs: 5,
      graceMs: opts.graceMs ?? 60_000,
      render: async () => {
        renders++;
        return Buffer.from('png');
      },
      save: () => {
        saves++;
      },
      log: () => {},
    },
  );
  const tr = new FakeTransport();
  const chan = (name: string) => ({
    guildId: 'g1',
    guildName: 'Gilde',
    channelName: name,
    addedBy: 'mod',
    addedAt: 1,
  });
  return { lobbies, state, poster, tr, chan, renders: () => renders, saves: () => saves };
}

test('sync: open → one card per channel, changes edit, bursts are bundled, close deletes', async () => {
  const { lobbies, state, poster, tr, chan, renders, saves } = setup();
  poster.attach(tr);
  poster.subscribe('c1', chan('lobbys'));
  poster.subscribe('c2', chan('party'));
  lobbies.set('ABCDE', snap());
  poster.onLobby({ type: 'open', code: 'ABCDE' });
  await poster.idle();
  assert.deepEqual(tr.take(), ['send c1 m1', 'send c2 m2']);
  assert.deepEqual(state.messages, { ABCDE: { c1: 'm1', c2: 'm2' } });
  assert.equal(poster.channelsOf('ABCDE'), 2);
  assert.ok(saves() > 0);
  assert.equal(renders(), 1);

  // nothing visible changed (an emote, a heartbeat …): no edit
  poster.onLobby({ type: 'change', code: 'ABCDE' });
  await poster.idle();
  assert.deepEqual(tr.take(), []);

  // three players join quickly: one edit per channel
  for (const n of [3, 4, 5]) {
    lobbies.set('ABCDE', snap({ players: Array.from({ length: n }, (_, i) => player(i)) }));
    poster.onLobby({ type: 'change', code: 'ABCDE' });
  }
  await poster.idle();
  assert.deepEqual(tr.take(), ['edit c1 m1', 'edit c2 m2']);
  assert.equal(renders(), 2);

  // a game starts: the text changes, the picture is reused (not rendered again) but uploaded with the edit
  lobbies.set('ABCDE', { ...lobbies.get('ABCDE')!, phase: 'game' });
  poster.onLobby({ type: 'change', code: 'ABCDE' });
  await poster.idle();
  const edits = tr.calls;
  assert.equal(edits.length, 2);
  assert.equal(edits[0][3]!.files[0].name, 'roster.png');
  tr.take();
  assert.equal(renders(), 2);

  lobbies.delete('ABCDE');
  poster.onLobby({ type: 'close', code: 'ABCDE' });
  await poster.idle();
  assert.deepEqual(tr.take(), ['remove c1 m1', 'remove c2 m2']);
  assert.deepEqual(state.messages, {});
});

test('sync: changes are throttled per lobby', async () => {
  const { lobbies, poster, tr, chan } = setup();
  poster.attach(tr);
  poster.subscribe('c1', chan('lobbys'));
  lobbies.set('ABCDE', snap());
  poster.onLobby({ type: 'open', code: 'ABCDE' });
  await poster.idle();
  tr.take();
  lobbies.set('ABCDE', snap({ players: [player(1)] }));
  poster.onLobby({ type: 'change', code: 'ABCDE' });
  // not before the throttle time (20 ms) after the last sync
  assert.ok(poster.timers.get('ABCDE')!.at >= poster.lastSync.get('ABCDE')! + 20);
  await new Promise((r) => setTimeout(r, 60));
  await poster.idle();
  assert.deepEqual(tr.take(), ['edit c1 m1']);
});

test('sync: hide/unhide, rekey, lobby without address', async () => {
  const { lobbies, state, poster, tr, chan } = setup();
  poster.attach(tr);
  poster.subscribe('c1', chan('lobbys'));
  // no TV and no PUBLIC_URL yet: nothing to link to
  lobbies.set('ABCDE', snap({ joinBase: null }));
  poster.onLobby({ type: 'open', code: 'ABCDE' });
  await poster.idle();
  assert.deepEqual(tr.take(), []);

  lobbies.set('ABCDE', snap());
  poster.onLobby({ type: 'change', code: 'ABCDE' });
  await poster.idle();
  assert.deepEqual(tr.take(), ['send c1 m1']);

  lobbies.set('ABCDE', snap({ hidden: true }));
  poster.onLobby({ type: 'change', code: 'ABCDE' });
  await poster.idle();
  assert.deepEqual(tr.take(), ['remove c1 m1']);

  lobbies.set('ABCDE', snap());
  poster.onLobby({ type: 'change', code: 'ABCDE' });
  await poster.idle();
  assert.deepEqual(tr.take(), ['send c1 m2']);

  // new code: the same message shows the new code and link
  lobbies.delete('ABCDE');
  lobbies.set('XYZAB', snap({ code: 'XYZAB' }));
  poster.onLobby({ type: 'rekey', code: 'XYZAB', old: 'ABCDE' });
  await poster.idle();
  const [call] = tr.calls;
  assert.deepEqual(tr.take(), ['edit c1 m2']);
  assert.match(texts(call[3]!.components), /\/join\/XYZAB/);
  assert.deepEqual(state.messages, { XYZAB: { c1: 'm2' } });
});

test('sync: /join posts open lobbies at once, /leave removes them there only', async () => {
  const { lobbies, poster, tr, chan } = setup();
  poster.attach(tr);
  lobbies.set('ABCDE', snap());
  lobbies.set('FGHIJ', snap({ code: 'FGHIJ' }));
  poster.subscribe('c1', chan('lobbys'));
  await poster.idle();
  assert.deepEqual(tr.take(), ['send c1 m1', 'send c1 m2']);
  assert.equal(poster.subscribe('c1', chan('lobbys')), 'already');
  poster.subscribe('c2', chan('party'));
  await poster.idle();
  assert.deepEqual(tr.take(), ['send c2 m3', 'send c2 m4']);
  assert.equal(poster.unsubscribe('c1'), true);
  assert.equal(poster.unsubscribe('c1'), false);
  await poster.idle();
  assert.deepEqual(tr.take(), ['remove c1 m1', 'remove c1 m2']);
});

test('sync: lost channel is unsubscribed, a deleted card is posted again', async () => {
  const { lobbies, state, poster, tr, chan } = setup();
  poster.attach(tr);
  poster.subscribe('c1', chan('lobbys'));
  poster.subscribe('c2', chan('weg'));
  tr.broken.set('c2', 50001);
  lobbies.set('ABCDE', snap());
  poster.onLobby({ type: 'open', code: 'ABCDE' });
  await poster.idle();
  assert.deepEqual(tr.take(), ['send c1 m1']);
  assert.deepEqual(Object.keys(state.channels), ['c1']);

  tr.deleted.add('m1');
  lobbies.set('ABCDE', snap({ phase: 'game' }));
  poster.onLobby({ type: 'change', code: 'ABCDE' });
  await poster.idle();
  assert.deepEqual(tr.take(), ['send c1 m2']);
  assert.deepEqual(state.messages, { ABCDE: { c1: 'm2' } });
});

test('sync: after a restart cards are adopted by reopened lobbies, the others go after the grace time', async () => {
  const state: DiscordState = {
    channels: {
      c1: { guildId: 'g', guildName: 'G', channelName: 'lobbys', addedBy: 'mod', addedAt: 1 },
    },
    messages: { ABCDE: { c1: 'old1' }, FGHIJ: { c1: 'old2' } },
  };
  const { lobbies, poster, tr } = setup({ state, graceMs: 40 });
  poster.attach(tr);
  await poster.idle();
  assert.deepEqual(tr.take(), [], 'nothing is deleted right after the start');
  // the TV reloads /host/ABCDE: same code, the old card is edited (not posted again)
  lobbies.set('ABCDE', snap());
  poster.onLobby({ type: 'open', code: 'ABCDE' });
  await poster.idle();
  assert.deepEqual(tr.take(), ['edit c1 old1']);
  await new Promise((r) => setTimeout(r, 80));
  await poster.idle();
  assert.deepEqual(tr.take(), ['remove c1 old2']);
  assert.deepEqual(state.messages, { ABCDE: { c1: 'old1' } });
});

test('sync: nothing happens while the bot is offline', async () => {
  const { lobbies, poster, tr, chan } = setup();
  poster.subscribe('c1', chan('lobbys'));
  lobbies.set('ABCDE', snap());
  poster.onLobby({ type: 'open', code: 'ABCDE' });
  await poster.idle();
  assert.equal(poster.timers.size, 0);
  poster.attach(tr);
  await poster.idle();
  assert.deepEqual(tr.take(), ['send c1 m1']);
  poster.detach();
  poster.onLobby({ type: 'close', code: 'ABCDE' });
  await poster.idle();
  assert.deepEqual(tr.take(), []);
});

// ------------------------------------------------------------------ Room snapshot

test('Room.discordSnapshot: players, selfie file, address, hidden flag', () => {
  const profiles: Record<string, unknown> = {
    a: { id: 'a', name: 'Anna', color: '#ff0000', image: 3, faces: {}, build: 'normal' },
    b: { id: 'b', name: 'Ben', color: '#00ff00', image: 0, faces: {}, build: 'normal' },
  };
  const deps = {
    config: { publicUrl: '' },
    store: { profile: (id: string) => profiles[id] ?? null },
    i18n: { t: (k: string) => k },
    media: { avatarPath: (id: string) => `/data/avatars/${id}.png`, emotes: [] },
    games: new Map([['quiz', { id: 'quiz', icon: '🔢', minPlayers: 1, maxPlayers: 24 }]]),
  } as unknown as Deps;
  const room = new Room(deps, 'ABCDE', null);
  room.owner = 'a';
  room.socks.set('a', new Set());
  room.participants.add('b');
  room.discordHidden = true;
  let s = room.discordSnapshot();
  assert.equal(s.joinBase, null, 'no TV, no PUBLIC_URL');
  assert.equal(s.hidden, true);
  assert.equal(s.host, 'Anna');
  assert.deepEqual(s.game, {
    id: 'quiz',
    icon: '🔢',
    name: 'quiz.name',
    tagline: 'quiz.tagline',
    minPlayers: 1,
    maxPlayers: 24,
  });
  assert.deepEqual(
    s.players.map((p) => [p.id, p.avatar, p.avatarV, p.online, p.playing]),
    [
      ['a', '/data/avatars/a.png', 3, true, false],
      ['b', null, 0, false, true],
    ],
  );
  (deps.config as { publicUrl: string }).publicUrl = 'https://party.example.com';
  s = room.discordSnapshot();
  assert.equal(s.joinBase, 'https://party.example.com');
});

// ------------------------------------------------------------------ server

let off: TestServer;
let noToken: TestServer;
before(async () => {
  [off, noToken] = await Promise.all([
    startServer(),
    startServer({ env: { DISCORD: '1', DISCORD_TOKEN: '' } }),
  ]);
});
after(async () => {
  await Promise.all([off?.stop(), noToken?.stop()]);
});

test('server: bot off → no Discord status; switched on without token → error, games still work', async () => {
  const a = await adminReq(off, 'GET', '/api/admin/overview');
  assert.equal(a.json.discord, null);
  assert.equal(
    (await adminReq(off, 'POST', '/api/admin/discord/unsubscribe', { channelId: 'x' })).status,
    404,
  );

  const b = await adminReq(noToken, 'GET', '/api/admin/overview');
  assert.equal(b.json.discord.state, 'error');
  assert.equal(b.json.discord.publicUrlMissing, true);
  assert.deepEqual(b.json.discord.channels, []);
  assert.match(noToken.logs(), /DISCORD_TOKEN fehlt/);
  assert.equal(
    (await adminReq(noToken, 'POST', '/api/admin/discord/unsubscribe', { channelId: 'x' })).json
      .error,
    'not_found',
  );

  // the lobby works; the "Auf Discord" switch only shows while the bot is online
  const host = await openHost(noToken);
  const room = await host.wait((m) => m.t === 'room');
  assert.equal(room.discord, undefined);
  host.send({ t: 'discord', hidden: true });
  host.send({ t: 'select', gameId: 'price' });
  const again = await host.wait((m) => m.t === 'room' && m.selectedGame === 'price');
  assert.equal(again.discord, undefined);
  host.close();
});

// ------------------------------------------------------------------ PUBLIC_URL without scheme

test('PUBLIC_URL without scheme gets https://, invalid links never reach a Discord button', async () => {
  const { publicUrl } = await import('../server/config.ts');
  assert.equal(publicUrl('partyslop.home.example.org'), 'https://partyslop.home.example.org');
  assert.equal(publicUrl('partyslop.example.org/'), 'https://partyslop.example.org');
  assert.equal(publicUrl('http://192.168.1.10:8080/'), 'http://192.168.1.10:8080');
  assert.equal(publicUrl(' https://party.example.com '), 'https://party.example.com');
  assert.equal(publicUrl(''), '');
  assert.equal(publicUrl(undefined), '');

  // a link Discord would refuse: the card is posted without the button (code only)
  const card = buildCard(snap({ joinBase: 'party.example.com' }), t);
  const json = texts(card.components);
  assert.doesNotMatch(json, /"style":5/);
  assert.doesNotMatch(json, /discord\.watch/);
  assert.match(json, /discord\.noLink code=ABCDE/);
  assert.match(texts(buildCard(snap(), t).components), /"style":5/);
});

test('status: the bot shows the image version – release, PR branch or beta commit', () => {
  const sha = '0123456789abcdef';
  assert.equal(
    statusText(appVersion({ APP_VERSION: '0.4.0', GIT_SHA: sha, RELEASE_CHANNEL: 'stable' })),
    'v0.4.0',
  );
  assert.equal(
    statusText(appVersion({ IMAGE_TAG: 'feat-xyz', GIT_SHA: sha, RELEASE_CHANNEL: 'beta' })),
    'feat-xyz',
  );
  assert.equal(statusText(appVersion({ GIT_SHA: sha, RELEASE_CHANNEL: 'beta' })), 'beta-0123456');
  assert.match(statusText(appVersion({})), /^v\d+\.\d+\.\d+-dev$/);
});
