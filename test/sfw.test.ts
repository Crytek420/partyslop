// SFW lobbies: 18+ content sets and shop items disappear, worn 18+ items come off, player texts are
// only censored in SFW lobbies, the moderator keeps it clean, and the admin can lock a VIP to SFW.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startServer,
  openHost,
  newDevice,
  newHost,
  req,
  adminReq,
  setupTable,
  schemaOf,
  Client,
  type TestServer,
  type Msg,
} from './helpers.ts';
import { playerText } from '../server/text.ts';
import { systemPrompt, DEFAULT_PREFS } from '../server/moderator/persona.ts';
import { BUILTIN_ITEMS } from '../shared/items.ts';
import { loadPromptSets } from '../server/games/quip/index.ts';

let srv: TestServer;
before(async () => {
  srv = await startServer({ env: { START_GOLD: '10000' } });
});
after(async () => {
  await srv?.stop();
});

const NSFW_ITEM = 'glasses-mustache';
const sfwOf = (m: Msg) => m.t === 'room' && typeof m.sfw === 'boolean';

test('player texts: censored only when asked to (SFW lobbies)', () => {
  assert.match(playerText('so ein Wichser!'), /★/, 'censored by default');
  assert.match(playerText('so ein Wichser!', 80, true), /★/);
  assert.equal(playerText('so ein Wichser!', 80, false), 'so ein Wichser!');
});

test('moderator: clean in SFW lobbies, may swear in 18+ lobbies', () => {
  const sfw = systemPrompt(DEFAULT_PREFS, 'Kritzeln', 'draw', { sfw: true });
  const adult = systemPrompt(DEFAULT_PREFS, 'Kritzeln', 'draw', { sfw: false });
  assert.match(sfw, /keine Schimpfwörter/);
  assert.doesNotMatch(sfw, /ab 18/);
  assert.match(adult, /ab 18/);
  assert.match(adult, /Flüche/);
  assert.match(
    systemPrompt(DEFAULT_PREFS, 'Kritzeln', 'draw'),
    /keine Schimpfwörter/,
    'SFW unless told otherwise',
  );
});

test('built-in 18+ content and items are marked', () => {
  assert.ok(BUILTIN_ITEMS.find((it) => it.id === NSFW_ITEM)?.nsfw);
  assert.ok(!BUILTIN_ITEMS.find((it) => it.id === 'hat-party')?.nsfw);
  assert.ok(
    loadPromptSets(null).some((s) => s.nsfw),
    'Pointen Duell has an 18+ set',
  );
});

test('SFW switch: 18+ sets and shop items vanish, worn items come off', async () => {
  const { host, phones, room } = await setupTable(srv, ['Sa']);
  const [a] = phones;
  assert.equal(room.sfw, false, '18+ is the default');
  assert.equal(room.sfwLocked, false);

  // 18+ lobby: the sets are offered (and selected), the item can be bought and worn
  let sets = (await schemaOf(host, 'quip')).find((f: Msg) => f.key === 'sets');
  const adultSet = sets.options.find((o: Msg) => o.nsfw);
  assert.ok(adultSet, 'the 18+ set is offered');
  assert.ok(sets.default.includes(adultSet.value));
  let shop = (await req('GET', `${srv.P}/api/shop`, { cookie: a.cookie })).json;
  assert.ok(shop.items.some((it: Msg) => it.id === NSFW_ITEM));
  assert.equal(
    (await req('POST', `${srv.P}/api/shop/buy`, { cookie: a.cookie, body: { id: NSFW_ITEM } }))
      .status,
    200,
  );
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/equip`, {
        cookie: a.cookie,
        body: { slot: 'glasses', id: NSFW_ITEM },
      })
    ).status,
    200,
  );
  await host.wait(
    (m) =>
      m.t === 'room' && m.players.find((p: Msg) => p.id === a.pid)?.equip.glasses === NSFW_ITEM,
    3000,
    'worn',
  );

  // the host switches to SFW: the item comes off, the set and the item are gone
  host.send({ t: 'sfw', on: true });
  const r = await host.wait((m) => sfwOf(m) && m.sfw, 3000, 'sfw on');
  assert.equal(r.players.find((p: Msg) => p.id === a.pid).equip.glasses, undefined, 'taken off');
  await host.wait((m) => m.t === 'settingsChanged', 3000, 'settings reload');
  sets = (await schemaOf(host, 'quip')).find((f: Msg) => f.key === 'sets');
  assert.ok(!sets.options.some((o: Msg) => o.nsfw), 'no 18+ sets in SFW lobbies');
  assert.ok(!sets.default.includes(adultSet.value));
  shop = (await req('GET', `${srv.P}/api/shop`, { cookie: a.cookie })).json;
  assert.ok(!shop.items.some((it: Msg) => it.id === NSFW_ITEM), 'hidden completely');
  assert.equal(shop.equip.glasses, undefined);
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/equip`, {
        cookie: a.cookie,
        body: { slot: 'glasses', id: NSFW_ITEM },
      })
    ).status,
    400,
    'cannot be worn here',
  );
  const me = (await req('GET', `${srv.P}/api/me`, { cookie: a.cookie })).json;
  assert.equal(me.profile.equip.glasses, undefined);

  // back to 18+: still owned, can be worn again
  host.send({ t: 'sfw', on: false });
  await host.wait((m) => sfwOf(m) && !m.sfw, 3000, 'sfw off');
  shop = (await req('GET', `${srv.P}/api/shop`, { cookie: a.cookie })).json;
  assert.ok(shop.items.find((it: Msg) => it.id === NSFW_ITEM)?.owned, 'still owned');
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/equip`, {
        cookie: a.cookie,
        body: { slot: 'glasses', id: NSFW_ITEM },
      })
    ).status,
    200,
  );
  host.send({ t: 'closeLobby' });
});

test('joining a SFW lobby takes 18+ items off', async () => {
  const { host, phones } = await setupTable(srv, ['Sj']);
  const [a] = phones;
  await req('POST', `${srv.P}/api/shop/buy`, { cookie: a.cookie, body: { id: NSFW_ITEM } });
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/equip`, {
        cookie: a.cookie,
        body: { slot: 'glasses', id: NSFW_ITEM },
      })
    ).status,
    200,
  );
  a.ws.close();
  await host.wait(
    (m) => m.t === 'room' && !m.players.find((p: Msg) => p.id === a.pid)?.online,
    3000,
    'offline',
  );

  // another lobby, already SFW
  const host2 = await openHost(srv);
  const room2 = await host2.wait((m) => m.t === 'room');
  host2.send({ t: 'sfw', on: true });
  await host2.wait((m) => sfwOf(m) && m.sfw);
  assert.equal(
    (await req('POST', `${srv.P}/api/auth`, { cookie: a.cookie, body: { code: room2.code } }))
      .status,
    200,
  );
  await req('POST', `${srv.P}/api/profile/claim`, { cookie: a.cookie, body: { id: a.pid } });
  const ws = new Client(`ws://127.0.0.1:${srv.PP}/ws`, a.cookie);
  await ws.opened;
  const r = await host2.wait(
    (m) => m.t === 'room' && m.players.some((p: Msg) => p.id === a.pid && p.online),
    3000,
    'joined',
  );
  assert.equal(r.players.find((p: Msg) => p.id === a.pid).equip.glasses, undefined);
  const me = (await req('GET', `${srv.P}/api/me`, { cookie: a.cookie })).json;
  assert.equal(me.profile.equip.glasses, undefined, 'unequipped for good');
  ws.close();
  host.send({ t: 'closeLobby' });
  host2.send({ t: 'closeLobby' });
});

test(
  'SFW: an 18+ set sent with start is dropped, player answers are censored',
  { timeout: 30_000 },
  async () => {
    const { host, phones } = await setupTable(srv, ['Ca', 'Cb', 'Cc']);
    const all = (await schemaOf(host, 'quip')).find((f: Msg) => f.key === 'sets').options;
    const adult = all.filter((o: Msg) => o.nsfw).map((o: Msg) => o.value);
    const clean = all.filter((o: Msg) => !o.nsfw).map((o: Msg) => o.value);

    const play = async (sfw: boolean) => {
      host.send({ t: 'sfw', on: sfw });
      await host.wait((m) => sfwOf(m) && m.sfw === sfw);
      // the TV still has the 18+ sets selected from before
      host.send({
        t: 'start',
        gameId: 'quip',
        settings: {
          rounds: 1,
          writeTime: 60,
          voteTime: 60,
          finalRound: false,
          sets: [...adult, clean[0]],
        },
      });
      await host.game('intro');
      host.send({ t: 'next' });
      for (const ph of phones) {
        for (let k = 0; k < 2; k++) {
          const v = await ph.ws.game(
            'write',
            (d: Msg) => d.current && d.answered === k,
            5000,
            `${ph.name} prompt ${k}`,
          );
          ph.ws.send({ t: 'game', a: 'answer', i: v.current.i, text: `du Arschloch ${ph.name}` });
        }
      }
      const v = await host.game('vote', (d: Msg) => d.duel === 1, 8000, 'duel 1');
      host.send({ t: 'abort' });
      await host.wait((m) => m.t === 'room' && m.phase === 'lobby');
      return v;
    };

    const adultPrompts = new Set(
      loadPromptSets(null)
        .filter((x) => x.nsfw)
        .flatMap((x) => x.prompts.map((q) => q.prompt)),
    );
    const sfwVote = await play(true);
    assert.ok(
      sfwVote.prompt && !adultPrompts.has(sfwVote.prompt),
      'SFW: no 18+ prompt although the TV asked for the set',
    );
    assert.ok(
      sfwVote.options.every((o: Msg) => /★/.test(o.text) && !/Arschloch/.test(o.text)),
      'SFW: censored',
    );
    const adultVote = await play(false);
    assert.ok(
      adultVote.options.every((o: Msg) => /Arschloch/.test(o.text)),
      '18+: not censored',
    );
    host.send({ t: 'closeLobby' });
  },
);

test('admin: a VIP limited to SFW has no switch', async () => {
  const vip = await newHost(srv, 'Familie');
  const host = await openHost(srv, null, vip.cookie);
  let room = await host.wait((m) => m.t === 'room');
  assert.equal(room.sfw, false);

  const r = await adminReq(srv, 'POST', '/api/admin/sfw', { id: vip.id, on: true });
  assert.equal(r.status, 200, r.text);
  room = await host.wait((m) => sfwOf(m) && m.sfwLocked, 3000, 'locked');
  assert.equal(room.sfw, true, 'the open lobby follows at once');
  const overview = await adminReq(srv, 'GET', '/api/admin/overview');
  assert.equal(overview.json.profiles.find((p: Msg) => p.id === vip.id).sfwOnly, true);

  // the switch does nothing
  host.send({ t: 'sfw', on: false });
  host.send({ t: 'settings', gameId: 'quip' });
  const s = await host.wait((m) => m.t === 'settings' && m.gameId === 'quip');
  assert.ok(!s.schema.find((f: Msg) => f.key === 'sets').options.some((o: Msg) => o.nsfw));
  const cookie = await newDevice(srv, room.code);
  await req('POST', `${srv.P}/api/profiles`, { cookie, body: { name: 'Kind' } });
  assert.ok(
    !(await req('GET', `${srv.P}/api/shop`, { cookie })).json.items.some((it: Msg) => it.nsfw),
  );

  // a new lobby of that VIP is SFW right away
  host.send({ t: 'closeLobby' });
  const host2 = await openHost(srv, null, vip.cookie);
  const room2 = await host2.wait((m) => m.t === 'room');
  assert.equal(room2.sfw, true);
  assert.equal(room2.sfwLocked, true);

  // lifted again
  await adminReq(srv, 'POST', '/api/admin/sfw', { id: vip.id, on: false });
  const free = await host2.wait((m) => sfwOf(m) && !m.sfwLocked, 3000, 'unlocked');
  assert.equal(free.sfw, false);
  assert.equal(
    (await adminReq(srv, 'POST', '/api/admin/sfw', { id: 'nope', on: true })).status,
    404,
  );
  host2.send({ t: 'closeLobby' });
});
