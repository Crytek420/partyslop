// End-to-end tests of the platform features: VIP profiles (PIN, remote control), teams, audience.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  startServer,
  setupTable,
  Client,
  req,
  newDevice,
  schemaOf,
  openHost,
  setVip,
} from './helpers.ts';
import { balanceTeams, shuffleTeams } from '../server/teams.ts';
import { hashPin, verifyPin } from '../server/auth.ts';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  BUILTIN_ITEMS,
  SLOTS,
  FACE_EMOTIONS,
  ITEM_PRICE,
  RARE_PRICE,
  TIERS,
  TIER_PRICE,
  isAnimated,
} from '../shared/items.ts';
import { tvFavicon, tvFrame, tvSvg, TV_FRAMES, TV_PALETTE } from '../shared/tvbuddy.ts';
import { socialPreviewSvg, SVG_FILE } from '../scripts/social-preview.ts';
import { parseEmojiEmote, imageEmoteEmotion, imageEmoteName } from '../server/emotes.ts';

let srv;
before(async () => {
  srv = await startServer({
    async prepare(tmp) {
      // a custom shop item (hat) – scaled down to pixel size by the server
      const dir = path.join(tmp, 'content', 'shop', 'hut');
      fs.mkdirSync(dir, { recursive: true });
      await sharp({ create: { width: 120, height: 60, channels: 4, background: '#ffd23f' } })
        .png()
        .toFile(path.join(dir, 'Goldene Krone.png'));
      // its back side (seen from behind)
      await sharp({ create: { width: 120, height: 60, channels: 4, background: '#ff0000' } })
        .png()
        .toFile(path.join(dir, 'Goldene Krone.back.png'));
      fs.writeFileSync(path.join(dir, 'kaputt.png'), 'not an image');
      // glasses without a back side: invisible from behind
      const glasses = path.join(tmp, 'content', 'shop', 'brille');
      fs.mkdirSync(glasses, { recursive: true });
      await sharp({ create: { width: 36, height: 8, channels: 4, background: '#3366ff' } })
        .png()
        .toFile(path.join(glasses, 'Lupe.png'));
    },
  });
});
after(() => srv?.stop());

test('team balancing keeps choices and evens out sizes', () => {
  const pids = ['a', 'b', 'c', 'd', 'e'];
  const of = balanceTeams(
    pids,
    new Map([
      ['a', 0],
      ['b', 0],
      ['c', 0],
      ['d', 0],
    ]),
    2,
  );
  const sizes = [0, 1].map((t) => [...of.values()].filter((x) => x === t).length);
  assert.deepEqual(sizes.sort(), [2, 3]);
  assert.equal(of.get('a'), 0, 'early choices are kept');
  const sh = shuffleTeams(pids, 3);
  assert.equal(sh.size, 5);
  assert.ok([0, 1, 2].every((t) => [...sh.values()].includes(t)));
  assert.equal(balanceTeams(['x'], new Map(), 4).get('x'), 0, 'fewer players than teams');
});

test('PIN hashing', () => {
  const rec = hashPin('4711');
  assert.ok(verifyPin('4711', rec));
  assert.ok(!verifyPin('4712', rec));
  assert.ok(!verifyPin('47', rec));
  assert.ok(!verifyPin(null, rec));
  assert.ok(!JSON.stringify(rec).includes('4711'));
});

test('VIP profiles: hidden, PIN login, remote control', { timeout: 30_000 }, async () => {
  const { host, phones, room } = await setupTable(srv, ['Vera', 'Nils']);
  const [vera, nils] = phones;
  // VIPs are made on the admin page
  assert.equal((await setVip(srv, vera.pid, '12')).status, 400, 'PIN too short');
  assert.equal((await setVip(srv, 'nobody', '2468')).status, 404);
  assert.equal((await setVip(srv, vera.pid, '2468')).status, 200);
  const r = await host.wait(
    (m) => m.t === 'room' && m.players.find((p) => p.id === vera.pid)?.vip,
    3000,
    'vip flag',
  );
  assert.ok(r.players.find((p) => p.id === vera.pid).vip);
  // the VIP phone gets the remote data (code, games), normal phones don't
  const vr = await vera.ws.wait((m) => m.t === 'room' && m.vip, 3000, 'vip room');
  assert.equal(vr.vip.code, room.code);
  assert.ok(vr.vip.games.some((g) => g.id === 'bluff'));
  const nr = await nils.ws.wait((m) => m.t === 'room');
  assert.equal(nr.vip, undefined);
  assert.equal(nr.code, undefined, 'normal phones never see the room code');

  // 🚩 problem report in the lobby: display issue with the phone's context
  const client = { screen: 'lobby', ua: 'TestPhone/1.0', size: '390×844 @3x' };
  vera.ws.send({ t: 'vip', cmd: { t: 'report', kind: 'ui', client } });
  const ui = new URL(
    (await vera.ws.wait((m) => m.t === 'report' && m.kind === 'ui', 3000, 'ui report')).url,
  );
  assert.equal(ui.searchParams.get('labels'), 'darstellung');
  assert.match(ui.searchParams.get('title') || '', /^\[Darstellung\] Lobby/);
  const uiBody = ui.searchParams.get('body') || '';
  assert.ok(
    uiBody.includes('TestPhone/1.0') &&
      uiBody.includes('390×844') &&
      uiBody.includes('### Was sieht falsch aus?'),
  );
  // content in the lobby: nothing to report
  vera.ws.send({ t: 'vip', cmd: { t: 'report', kind: 'content', client } });
  assert.equal(
    (await vera.ws.wait((m) => m.t === 'report' && m.kind === 'content', 3000, 'lobby content'))
      .problem,
    'nothing',
  );

  // the remote: select a game and start it
  vera.ws.send({ t: 'vip', cmd: { t: 'select', gameId: 'quiz' } });
  await host.wait((m) => m.t === 'remote' && m.cmd === 'wake', 3000, 'wake');
  vera.ws.send({ t: 'vip', cmd: { t: 'music' } });
  await host.wait((m) => m.t === 'remote' && m.cmd === 'music', 3000, 'music toggle');
  // the music volume slider: clamped and forwarded to the TV – only from VIP phones
  nils.ws.send({ t: 'vip', cmd: { t: 'musicVol', vol: 10 } });
  vera.ws.send({ t: 'vip', cmd: { t: 'musicVol', vol: 140 } });
  const mv = await host.wait((m) => m.t === 'remote' && m.cmd === 'musicVol', 3000, 'music volume');
  assert.equal(mv.vol, 100, "clamped, and nils' command was dropped");
  // the TV reports its music: the VIP remote shows volume and track, normal phones get nothing
  host.send({ t: 'audio', music: { vol: 40, muted: false, track: 'sunny' } });
  const vm = await vera.ws.wait(
    (m) => m.t === 'room' && m.vip?.music,
    3000,
    'music state on the remote',
  );
  assert.deepEqual(vm.vip.music, { vol: 40, muted: false, track: 'sunny' });
  // a VIP phone can't fake the TV's report
  vera.ws.send({ t: 'vip', cmd: { t: 'audio', music: { vol: 1, muted: true, track: 'x' } } });
  await new Promise((res) => setTimeout(res, 200));
  assert.ok(
    !vera.ws.msgs.some((m) => m.t === 'room' && m.vip?.music?.track === 'x'),
    'not taken from a phone',
  );
  vera.ws.send({ t: 'vip', cmd: { t: 'settings', gameId: 'quiz' } });
  const s = await vera.ws.wait(
    (m) => m.t === 'settings' && m.gameId === 'quiz',
    3000,
    'settings on phone',
  );
  const sets = s.schema.find((f) => f.key === 'sets').options.map((o) => o.value);
  // non-VIPs can't use the remote
  nils.ws.send({
    t: 'vip',
    cmd: { t: 'start', gameId: 'quiz', settings: { rounds: 1, answerTime: 10, sets } },
  });
  vera.ws.send({ t: 'vip', cmd: { t: 'deleteProfile', id: nils.pid } }); // not a remote command
  await new Promise((res) => setTimeout(res, 300));
  assert.ok(
    !host.msgs.some((m) => m.t === 'view' && m.view?.screen === 'game'),
    'nils could not start',
  );
  vera.ws.send({
    t: 'vip',
    cmd: { t: 'start', gameId: 'quiz', settings: { rounds: 1, answerTime: 10, sets } },
  });
  await host.view('intro');
  assert.equal(vr.vip.canReport, true);
  // content report: nothing on screen yet during the intro
  vera.ws.send({ t: 'vip', cmd: { t: 'report', kind: 'content' } });
  assert.equal(
    (await vera.ws.wait((m) => m.t === 'report', 3000, 'nothing to report')).problem,
    'nothing',
  );
  host.send({ t: 'next' });
  const q = await host.game('question', () => true, 5000);
  // a function bug during the game names the game
  vera.ws.send({
    t: 'vip',
    cmd: { t: 'report', kind: 'bug', client: { ...client, screen: 'quiz/question' } },
  });
  const bug = new URL(
    (await vera.ws.wait((m) => m.t === 'report' && m.kind === 'bug', 3000, 'bug report')).url,
  );
  assert.equal(bug.searchParams.get('labels'), 'fehler');
  assert.match(bug.searchParams.get('title') || '', /^\[Fehler\] Schätzomat$/);
  assert.ok((bug.searchParams.get('body') || '').includes('quiz/question'));
  vera.ws.send({ t: 'vip', cmd: { t: 'report', kind: 'content' } });
  const rep = await vera.ws.wait(
    (m) => m.t === 'report' && m.kind === 'content',
    3000,
    'report link',
  );
  const url = new URL(rep.url);
  assert.equal(`${url.origin}${url.pathname}`, 'https://github.com/teasit/partyslop/issues/new');
  assert.match(url.searchParams.get('title') || '', /^\[Inhalt\] Schätzomat: /);
  const body = url.searchParams.get('body') || '';
  assert.ok(body.includes('**Antwort:**') && body.includes('### Was ist falsch?'));
  assert.ok(
    body.replace(/\\/g, '').includes(q.text.replace(/\s+/g, ' ').slice(0, 30)),
    'the question is in the issue',
  );
  nils.ws.send({ t: 'vip', cmd: { t: 'report', kind: 'bug' } });
  await new Promise((res) => setTimeout(res, 300));
  assert.ok(!nils.ws.msgs.some((m) => m.t === 'report'), 'only VIPs can report');
  vera.ws.send({ t: 'vip', cmd: { t: 'abort' } });
  await host.wait((m) => m.t === 'room' && m.phase === 'lobby', 3000, 'aborted');
  // own (mounted) question sets are not reported to GitHub
  const own = s.schema
    .find((f) => f.key === 'sets')
    .options.filter((o) => o.custom)
    .map((o) => o.value);
  assert.ok(own.length, 'the test server has a custom question set');
  vera.ws.msgs = [];
  vera.ws.send({
    t: 'vip',
    cmd: { t: 'start', gameId: 'quiz', settings: { rounds: 1, answerTime: 10, sets: own } },
  });
  await host.view('intro');
  host.send({ t: 'next' });
  await host.game('question', () => true, 5000);
  vera.ws.send({ t: 'vip', cmd: { t: 'report', kind: 'content' } });
  const refused = await vera.ws.wait((m) => m.t === 'report', 3000, 'custom report');
  assert.equal(refused.problem, 'custom');
  assert.equal(refused.url, undefined);
  // display and function reports still work with an own set
  vera.ws.send({ t: 'vip', cmd: { t: 'report', kind: 'ui' } });
  assert.ok(
    (await vera.ws.wait((m) => m.t === 'report' && m.kind === 'ui', 3000, 'ui with own set')).url,
  );
  vera.ws.send({ t: 'vip', cmd: { t: 'abort' } });
  await host.wait((m) => m.t === 'room' && m.phase === 'lobby', 3000, 'aborted');
  const left = await req('GET', `${srv.P}/api/profile/details`, { cookie: nils.cookie });
  assert.equal(left.status, 200, 'nils still exists');

  // listed in the profile picker (with the VIP flag), plain claim refused, PIN login works
  vera.ws.close();
  await host.wait(
    (m) => m.t === 'room' && !m.players.find((p) => p.id === vera.pid)?.online,
    3000,
    'vera offline',
  );
  const dev = await newDevice(srv, room.code);
  const free = (await req('GET', `${srv.P}/api/profiles/free`, { cookie: dev })).json.profiles;
  assert.equal(free.find((p) => p.id === vera.pid)?.vip, true, 'VIP listed with its flag');
  assert.equal(
    (await req('POST', `${srv.P}/api/profile/claim`, { cookie: dev, body: { id: vera.pid } }))
      .status,
    403,
  );
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/vip`, {
        cookie: dev,
        body: { id: vera.pid, pin: '1111' },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/vip`, {
        cookie: dev,
        body: { id: nils.pid, pin: '2468' },
      })
    ).status,
    404,
    'not a VIP',
  );
  const ok = await req('POST', `${srv.P}/api/profile/vip`, {
    cookie: dev,
    body: { id: vera.pid, pin: '2468' },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.profile.id, vera.pid);
  assert.equal(ok.json.profile.vip, true);
  // the VIP changes the own PIN: needs the current one and a valid new one
  const changePin = (body: unknown, cookie = dev) =>
    req('POST', `${srv.P}/api/profile/pin`, { cookie, body });
  assert.equal(
    (await changePin({ current: '1111', pin: '8642' })).status,
    403,
    'wrong current PIN',
  );
  assert.equal((await changePin({ current: '2468', pin: '12' })).json.error, 'bad_new_pin');
  assert.equal((await changePin({ current: '2468', pin: '86420' })).status, 200);
  assert.equal(
    (await changePin({ current: '1', pin: '1234' }, nils.cookie)).status,
    403,
    'only VIPs',
  );
  const dev2 = await newDevice(srv, room.code);
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/vip`, {
        cookie: dev2,
        body: { id: vera.pid, pin: '2468' },
      })
    ).status,
    403,
    'old PIN gone',
  );
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/vip`, {
        cookie: dev2,
        body: { id: vera.pid, pin: '86420' },
      })
    ).status,
    200,
    'new PIN works',
  );
  // the admin can still reset it
  assert.equal((await setVip(srv, vera.pid, '2468')).status, 200);
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/vip`, {
        cookie: dev,
        body: { id: vera.pid, pin: '2468' },
      })
    ).status,
    200,
    'admin reset',
  );
  // removing VIP makes the profile normal again
  assert.equal((await setVip(srv, vera.pid, null)).status, 200);
  await host.wait((m) => m.t === 'room' && m.players.every((p) => !p.vip), 3000, 'vip removed');
  nils.ws.close();
  host.close();
});

test('VIP PIN guessing locks the profile', async () => {
  const { host, phones } = await setupTable(srv, ['Karla']);
  const [karla] = phones;
  await setVip(srv, karla.pid, '9753');
  await host.wait(
    (m) => m.t === 'room' && m.players.find((p) => p.id === karla.pid)?.vip,
    3000,
    'vip',
  );
  karla.ws.close();
  const dev = karla.cookie;
  // five wrong PINs → the profile is locked, even the right PIN is refused for a while
  for (let i = 0; i < 5; i++)
    assert.equal(
      (
        await req('POST', `${srv.P}/api/profile/vip`, {
          cookie: dev,
          body: { id: karla.pid, pin: `000${i}` },
        })
      ).status,
      403,
    );
  const locked = await req('POST', `${srv.P}/api/profile/vip`, {
    cookie: dev,
    body: { id: karla.pid, pin: '9753' },
  });
  assert.equal(locked.status, 429);
  assert.equal(locked.json.error, 'locked');
  assert.ok(locked.json.retry > 800, 'about 15 minutes');
  host.close();
});

test('teams in the lobby and audience mode', { timeout: 30_000 }, async () => {
  const { host, phones } = await setupTable(srv, ['T1', 'T2', 'T3', 'T4', 'T5']);
  host.send({ t: 'select', gameId: 'taboo' });
  const r = await host.wait(
    (m) => m.t === 'room' && m.selectedGame === 'taboo' && m.teams.enabled,
    3000,
    'team game selected',
  );
  assert.equal(r.teams.count, 2);
  phones[0].ws.send({ t: 'team', team: 1 });
  phones[1].ws.send({ t: 'team', team: 1 });
  phones[2].ws.send({ t: 'team', team: 7 }); // invalid
  await host.wait((m) => m.t === 'room' && m.teams.of[phones[1].pid] === 1, 3000, 'teams picked');
  host.send({ t: 'teamCount', n: 3 });
  await host.wait((m) => m.t === 'room' && m.teams.count === 3, 3000, 'three teams');
  host.send({ t: 'teamCount', n: 2 });
  // T5 only wants to watch
  phones[4].ws.send({ t: 'watch', on: true });
  await host.wait(
    (m) => m.t === 'room' && m.players.find((p) => p.id === phones[4].pid)?.watching,
    3000,
    'watching',
  );
  host.send({ t: 'settings', gameId: 'taboo' });
  const s = await host.wait((m) => m.t === 'settings' && m.gameId === 'taboo');
  host.send({
    t: 'start',
    gameId: 'taboo',
    settings: {
      rounds: 1,
      turnTime: 30,
      skipPenalty: false,
      sets: s.schema.find((f) => f.key === 'sets').options.map((o) => o.value),
    },
  });
  const intro = await host.game('intro');
  assert.equal(intro.teams.length, 2);
  assert.deepEqual(intro.teams.map((tm) => tm.members.length).sort(), [2, 2]);
  assert.ok(
    !intro.teams.some((tm) => tm.members.includes(phones[4].pid)),
    'the watcher is not in a team',
  );
  assert.ok(intro.teams.find((tm) => tm.id === 1).members.includes(phones[0].pid), 'choice kept');
  const aud = await phones[4].ws.wait(
    (m) => m.t === 'view' && m.view?.audience,
    3000,
    'audience view',
  );
  assert.equal(aud.view.screen, 'spectate', 'taboo has no audience view');
  host.send({ t: 'abort' });
  await host.wait((m) => m.t === 'room' && m.phase === 'lobby');
  for (const ph of phones) ph.ws.close();
  host.close();
});

test('web app manifest: linked from the pages, served, icons exist', async () => {
  for (const page of ['/', '/join/ABCDE', '/host/ABCDE']) {
    const html = await (await fetch(`${srv.P}${page}`)).text();
    assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest"\s*\/?>/, page);
    assert.match(
      html,
      /<link rel="apple-touch-icon" href="\/img\/apple-touch-icon\.png"\s*\/?>/,
      page,
    );
  }
  const res = await fetch(`${srv.P}/manifest.webmanifest`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/manifest+json');
  type Icon = { src: string; sizes: string; type: string; purpose?: string };
  const manifest = (await res.json()) as { start_url: string; display: string; icons: Icon[] };
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
  const icons: Icon[] = [
    ...manifest.icons,
    { src: '/img/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
  ];
  for (const icon of icons) {
    const img = await fetch(`${srv.P}${icon.src}`);
    assert.equal(img.status, 200, icon.src);
    assert.equal(img.headers.get('content-type'), icon.type, icon.src);
    if (icon.type !== 'image/png') continue;
    const meta = await sharp(Buffer.from(await img.arrayBuffer())).metadata();
    assert.equal(`${meta.width}x${meta.height}`, icon.sizes, icon.src);
  }
});

test('social preview: docs/partyslop.svg is up to date (branding, tagline, game count)', () => {
  assert.equal(
    fs.readFileSync(SVG_FILE, 'utf8'),
    socialPreviewSvg(),
    'stale docs/partyslop.svg: run node scripts/social-preview.ts',
  );
});

test('TV buddy logo: favicon.svg is up to date, every frame uses the palette', () => {
  const file = path.join(import.meta.dirname, '..', 'public/img/favicon.svg');
  assert.equal(
    fs.readFileSync(file, 'utf8'),
    tvSvg(tvFavicon()),
    'stale favicon.svg: run node scripts/app-icons.ts',
  );
  for (let t = 0; t < TV_FRAMES; t++) {
    const g = tvFrame(t);
    assert.equal(g.px.length, 32 * 32);
    for (const c of g.px) assert.ok(c === '' || c in TV_PALETTE, `frame ${t}: colour ${c}`);
  }
});

test('built-in items are valid pixel art', () => {
  const ids = new Set();
  for (const it of BUILTIN_ITEMS) {
    assert.ok(SLOTS.includes(it.slot), it.id);
    assert.ok(!ids.has(it.id), `duplicate ${it.id}`);
    ids.add(it.id);
    // achievement rewards are never for sale, rare/epic/legendary items cost their tier's price, the rest the same
    assert.equal(it.price, it.unlock ? 0 : it.tier ? TIER_PRICE[it.tier] : ITEM_PRICE, it.id);
    if (it.tier) assert.ok(TIERS.includes(it.tier), `${it.id}: tier`);
    if (isAnimated(it)) assert.ok(it.tier, `${it.id}: animated items are at least rare`);
    if (it.frameMs) assert.ok(it.art?.frames?.length, `${it.id}: frameMs without frames`);
    // arm skins may come without art: then they recolor or pattern the arms
    if (!it.art) {
      assert.equal(it.slot, 'arms', `${it.id}: art missing`);
      assert.ok(
        it.arm?.sleeve || it.arm?.pattern,
        `${it.id}: an arm skin without art needs a sleeve or pattern`,
      );
      continue;
    }
    if (it.slot === 'pants') assert.ok(it.pants?.legs, `${it.id}: trousers need a leg color`);
    if (it.arm?.place === 'gadget') assert.ok(it.arm.grip, `${it.id}: where is it held?`);
    // outfits are generated for every torso width (slim 16, normal 24, fat 36 + wrap columns)
    const variants = it.art.torso
      ? [16, 24, 36].map((w) => it.art!.torso!(w + 2 * (it.wrap || 0)))
      : [it.art.rows, ...(it.art.frames || [])];
    for (const rows of variants) {
      if (it.art.torso && it.slot === 'outfit') assert.equal(rows!.length, 28, `${it.id}: 28 rows`);
      for (const row of rows!) {
        for (const ch of row)
          if (ch !== '.' && ch !== 'C' && ch !== 'D' && ch !== 'E')
            assert.ok(it.art.colors[ch], `${it.id}: color for "${ch}"`);
      }
    }
    // all frames of an animation have the same size
    for (const f of it.art.frames || [])
      assert.deepEqual(
        [f.length, f[0].length],
        [it.art.rows!.length, it.art.rows![0].length],
        `${it.id}: frame size`,
      );
    // hats must fit into the 16 art rows above the head
    if (it.slot === 'hat') assert.ok(it.art!.rows!.length - it.sink! <= 16, `${it.id} too tall`);
    // every item has a back side (null: can't be seen from behind – only glasses)
    assert.ok(it.back !== undefined, `${it.id}: back side missing`);
    if (it.back === null)
      assert.equal(it.slot, 'glasses', `${it.id}: only glasses may be invisible from behind`);
    else {
      const backs = it.back.torso
        ? [16, 24, 36].map((w) => it.back!.torso!(w + 2 * (it.wrap || 0)))
        : [it.back.rows];
      for (const rows of [...backs, ...(it.back.frames || [])]) {
        assert.ok(rows && rows.length, `${it.id}: back rows`);
        if (it.back.torso && it.slot === 'outfit')
          assert.equal(rows!.length, 28, `${it.id}: back 28 rows`);
        for (const row of rows!)
          for (const ch of row)
            if (ch !== '.' && ch !== 'C' && ch !== 'D' && ch !== 'E')
              assert.ok(it.back.colors[ch], `${it.id}: back color for "${ch}"`);
      }
      // hair and hats keep their anchor: same height, so the back sits where the front does
      if ((it.slot === 'hair' || it.slot === 'hat') && it.art!.rows)
        assert.equal(it.back.rows!.length, it.art!.rows.length, `${it.id}: back as tall as front`);
      if (it.slot === 'hair')
        assert.notDeepEqual(
          it.back.rows,
          it.art!.rows,
          `${it.id}: hair looks different from behind`,
        );
    }
  }
  for (const slot of SLOTS)
    assert.ok(BUILTIN_ITEMS.filter((it) => it.slot === slot).length >= 4, slot);
});

test('emotion selfies, accessory shop, custom items and titles', { timeout: 30_000 }, async () => {
  const { host, phones } = await setupTable(srv, ['Mode']);
  const [ph] = phones;
  const png = await sharp({
    create: { width: 200, height: 200, channels: 3, background: '#33aa55' },
  })
    .png()
    .toBuffer();
  // a selfie for "laughing" only
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/image?face=evil`, {
        cookie: ph.cookie,
        raw: true,
        body: png,
      })
    ).status,
    400,
  );
  const up = await req('POST', `${srv.P}/api/profile/image?face=laughing`, {
    cookie: ph.cookie,
    raw: true,
    body: png,
  });
  assert.equal(up.status, 200);
  assert.match(up.json.profile.faces.laughing, /\/media\/avatars\/.+-laughing\.png\?v=\d+$/);
  assert.equal(up.json.profile.avatar, null, 'the normal face is untouched');
  assert.equal((await fetch(`${srv.P}${up.json.profile.faces.laughing}`)).status, 200);
  assert.ok(FACE_EMOTIONS.includes('laughing'));
  const del = await req('DELETE', `${srv.P}/api/profile/image?face=laughing`, {
    cookie: ph.cookie,
  });
  assert.deepEqual(del.json.profile.faces, {});
  const again = await req('POST', `${srv.P}/api/profile/image?face=laughing`, {
    cookie: ph.cookie,
    raw: true,
    body: png,
  });
  assert.notEqual(
    again.json.profile.faces.laughing,
    up.json.profile.faces.laughing,
    'no cached URL reused after removal',
  );
  await req('DELETE', `${srv.P}/api/profile/image?face=laughing`, { cookie: ph.cookie });

  // the shop: built-in + custom items for gold, the propeller hat is a secret achievement reward
  const shop = (await req('GET', `${srv.P}/api/shop`, { cookie: ph.cookie })).json;
  assert.deepEqual(shop.slots, SLOTS);
  assert.equal(shop.gold, 100, 'START_GOLD');
  const prop = shop.items.find((it) => it.id === 'hat-propeller');
  assert.equal(prop.kind, 'achievement');
  assert.equal(prop.hidden, true);
  assert.equal(prop.name, '', 'name is a secret');
  assert.ok(
    shop.items
      .filter((it) => it.kind !== 'achievement')
      .every(
        (it) =>
          it.kind === 'gold' &&
          it.price === (it.tier ? TIER_PRICE[it.tier] : ITEM_PRICE) &&
          !it.owned,
      ),
  );
  assert.ok(
    shop.items.some((it) => it.tier === 'rare' && it.price === RARE_PRICE),
    'animated items are rare',
  );
  assert.equal(
    shop.items.find((it) => it.id === 'arms-cat').arm,
    undefined,
    'drawing details stay on the client',
  );
  assert.equal(
    (
      await req('POST', `${srv.P}/api/shop/buy`, {
        cookie: ph.cookie,
        body: { id: 'hat-propeller' },
      })
    ).json.error,
    'not_for_sale',
  );
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/equip`, {
        cookie: ph.cookie,
        body: { slot: 'hat', id: 'hat-propeller' },
      })
    ).status,
    403,
  );
  const custom = shop.items.find((it) => it.custom && it.slot === 'hat');
  assert.equal(custom.id, 'c-hat-goldene-krone');
  assert.deepEqual(
    shop.items
      .filter((it) => it.custom)
      .map((it) => it.id)
      .sort(),
    ['c-glasses-lupe', 'c-hat-goldene-krone'],
    'broken image skipped, the back side is no item',
  );
  const img = await fetch(`${srv.P}${custom.url}`);
  const meta = await sharp(Buffer.from(await img.arrayBuffer())).metadata();
  assert.ok(meta.width <= 48 && meta.height <= 20, `pixel size ${meta.width}x${meta.height}`);
  // back sides: the own picture for the crown, nothing (1×1 transparent) for the glasses
  const back = await fetch(`${srv.P}/media/items/c-hat-goldene-krone--back.png`);
  assert.equal(back.status, 200);
  const px = await sharp(Buffer.from(await back.arrayBuffer()))
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.deepEqual([...px.data.subarray(0, 3)], [255, 0, 0], 'the red back picture');
  const gBack = await sharp(
    Buffer.from(await (await fetch(`${srv.P}/media/items/c-glasses-lupe--back.png`)).arrayBuffer()),
  ).metadata();
  assert.equal(gBack.width, 1);
  // equip
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/equip`, {
        cookie: ph.cookie,
        body: { slot: 'hat', id: 'boots-clown' },
      })
    ).status,
    400,
    'wrong slot',
  );
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/equip`, {
        cookie: ph.cookie,
        body: { slot: 'hat', id: 'nope' },
      })
    ).status,
    400,
  );
  // not bought yet → can't wear it; buying costs ITEM_PRICE once
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/equip`, {
        cookie: ph.cookie,
        body: { slot: 'hat', id: custom.id },
      })
    ).status,
    403,
  );
  const bought = await req('POST', `${srv.P}/api/shop/buy`, {
    cookie: ph.cookie,
    body: { id: custom.id },
  });
  assert.equal(bought.status, 200);
  assert.equal(bought.json.shop.gold, 100 - ITEM_PRICE);
  assert.equal(bought.json.shop.items.find((it) => it.id === custom.id).owned, true);
  assert.equal(
    (await req('POST', `${srv.P}/api/shop/buy`, { cookie: ph.cookie, body: { id: custom.id } }))
      .json.error,
    'owned',
  );
  const eq = await req('POST', `${srv.P}/api/profile/equip`, {
    cookie: ph.cookie,
    body: { slot: 'hat', id: custom.id },
  });
  assert.equal(eq.json.profile.equip.hat, custom.id);
  assert.equal(
    (await req('POST', `${srv.P}/api/shop/buy`, { cookie: ph.cookie, body: { id: 'boots-clown' } }))
      .status,
    200,
  );
  assert.equal(
    (await req('POST', `${srv.P}/api/shop/buy`, { cookie: ph.cookie, body: { id: 'boots-gold' } }))
      .status,
    200,
  );
  const broke = await req('POST', `${srv.P}/api/shop/buy`, {
    cookie: ph.cookie,
    body: { id: 'hat-top' },
  });
  assert.equal(broke.json.error, 'not_enough', '100 gold = three items');
  await req('POST', `${srv.P}/api/profile/equip`, {
    cookie: ph.cookie,
    body: { slot: 'boots', id: 'boots-clown' },
  });
  const r = await host.wait(
    (m) => m.t === 'room' && m.players.find((p) => p.id === ph.pid)?.equip?.boots === 'boots-clown',
    3000,
    'equip on TV',
  );
  assert.equal(r.players.find((p) => p.id === ph.pid).equip.hat, custom.id);
  const off = await req('POST', `${srv.P}/api/profile/equip`, {
    cookie: ph.cookie,
    body: { slot: 'hat', id: null },
  });
  assert.deepEqual(off.json.profile.equip, { boots: 'boots-clown' });
  // titles: only unlocked achievements
  assert.equal(
    (
      await req('POST', `${srv.P}/api/profile/title`, {
        cookie: ph.cookie,
        body: { key: 'core:first_win' },
      })
    ).status,
    403,
  );
  host.send({ t: 'settings', gameId: 'quiz' });
  const s = await host.wait((m) => m.t === 'settings' && m.gameId === 'quiz');
  host.send({
    t: 'start',
    gameId: 'quiz',
    settings: {
      rounds: 1,
      answerTime: 10,
      sets: s.schema.find((f) => f.key === 'sets').options.map((o) => o.value),
    },
  });
  await host.game('intro');
  host.send({ t: 'next' });
  await host.game('question');
  host.send({ t: 'next' }); // reveal
  host.send({ t: 'next' }); // scores
  await host.game('scores', () => true, 8000);
  host.send({ t: 'next' });
  await host.view('podium', 8000); // first game → "Frischling"
  host.send({ t: 'lobby' });
  const shop2 = (await req('GET', `${srv.P}/api/shop`, { cookie: ph.cookie })).json;
  assert.ok(shop2.titles.some((x) => x.key === 'core:first_game'));
  const tt = await req('POST', `${srv.P}/api/profile/title`, {
    cookie: ph.cookie,
    body: { key: 'core:first_game' },
  });
  assert.equal(tt.json.profile.title.key, 'core:first_game');
  assert.ok(tt.json.profile.title.text.length > 2);
  ph.ws.close();
  host.close();
});

test('emotes carry emotions for the avatars', async () => {
  assert.deepEqual(parseEmojiEmote('😂'), { value: '😂', emotion: 'laughing' });
  assert.deepEqual(parseEmojiEmote('❤️'), { value: '❤️', emotion: 'happy' });
  assert.deepEqual(
    parseEmojiEmote('🦄'),
    { value: '🦄', emotion: null },
    'unknown emoji: no reaction',
  );
  assert.deepEqual(parseEmojiEmote('🦄=angry'), { value: '🦄', emotion: 'angry' });
  assert.deepEqual(parseEmojiEmote('😂=none'), { value: '😂', emotion: null });
  assert.equal(parseEmojiEmote('😂=dancing').emotion, null, 'unknown emotions are ignored');
  assert.equal(imageEmoteEmotion('lol@laughing'), 'laughing');
  assert.equal(imageEmoteEmotion('angry/grr'), 'angry');
  assert.equal(imageEmoteEmotion('party parrot'), null);
  assert.equal(imageEmoteName('angry/grr@angry'), 'grr');
  // the room sends them to the TV (the tests' emotes.json: 😂,🔥)
  const host = await openHost(srv);
  await host.opened;
  const room = await host.wait((m) => m.t === 'room');
  assert.deepEqual(
    room.emotes.map((e) => e.emotion),
    ['laughing', 'proud'],
  );
  host.close();
});

test(
  'changing the look mid-game (e.g. while waiting in Quiz Poker)',
  { timeout: 60_000 },
  async () => {
    const { host, phones } = await setupTable(srv, ['Pokerface', 'Zocker']);
    const [a, b] = phones;
    const sets = (await schemaOf(host, 'poker'))
      .find((f) => f.key === 'sets')
      .options.map((o) => o.value);
    host.send({
      t: 'start',
      gameId: 'poker',
      settings: {
        startChips: 1000,
        bigBlind: 50,
        blindEvery: 1,
        maxHands: 1,
        guessTime: 30,
        actionTime: 30,
        sets,
      },
    });
    await host.game('intro');
    host.send({ t: 'next' });
    await host.game('table', (d) => d.phase === 'guess', 10000, 'guess phase');
    // Pokerface waits for the others: new selfie, a laughing selfie, a hat and boots
    const png = await sharp({
      create: { width: 160, height: 160, channels: 3, background: '#aa3366' },
    })
      .png()
      .toBuffer();
    assert.equal(
      (await req('POST', `${srv.P}/api/profile/image`, { cookie: a.cookie, raw: true, body: png }))
        .status,
      200,
    );
    assert.equal(
      (
        await req('POST', `${srv.P}/api/profile/image?face=laughing`, {
          cookie: a.cookie,
          raw: true,
          body: png,
        })
      ).status,
      200,
    );
    for (const id of ['hat-top', 'boots-gold'])
      assert.equal(
        (await req('POST', `${srv.P}/api/shop/buy`, { cookie: a.cookie, body: { id } })).status,
        200,
      );
    assert.equal(
      (
        await req('POST', `${srv.P}/api/profile/equip`, {
          cookie: a.cookie,
          body: { slot: 'hat', id: 'hat-top' },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await req('POST', `${srv.P}/api/profile/equip`, {
          cookie: a.cookie,
          body: { slot: 'boots', id: 'boots-gold' },
        })
      ).status,
      200,
    );
    const upd = await host.wait(
      (m) =>
        m.t === 'room' &&
        m.phase === 'game' &&
        m.players.find((p) => p.id === a.pid)?.equip?.boots === 'boots-gold',
      3000,
      'looks on the TV mid-game',
    );
    const me = upd.players.find((p) => p.id === a.pid);
    assert.equal(me.equip.hat, 'hat-top');
    assert.match(me.avatar, /v=\d+$/);
    assert.match(me.faces.laughing, /laughing\.png/);
    assert.ok(me.playing, 'still a participant');
    // the hand goes on as usual: both guess and call down to the showdown
    a.ws.send({ t: 'game', a: 'guess', value: 10 });
    b.ws.send({ t: 'game', a: 'guess', value: 20 });
    const done = new Set();
    for (;;) {
      const d = await host.game(
        'table',
        (x) =>
          (x.phase === 'bet' && x.turn && !done.has(`${x.turn.pid}${x.turn.endsAt}`)) ||
          x.phase === 'showdown' ||
          x.phase === 'win',
        15000,
        'turn or result',
      );
      if (d.phase === 'showdown' || d.phase === 'win') break;
      done.add(`${d.turn.pid}${d.turn.endsAt}`);
      phones.find((p) => p.pid === d.turn.pid)!.ws.send({ t: 'game', a: 'act', action: 'call' });
    }
    // the hand was played to the end and the game carries on with the next one
    host.send({ t: 'next' });
    const next = await host.game(
      'table',
      (x) => x.hand === 2 && x.phase === 'guess',
      10000,
      'hand 2',
    );
    assert.ok(
      next.seats.every((x) => x.inHand),
      'both players are dealt in again',
    );
    host.send({ t: 'abort' });
    for (const ph of phones) ph.ws.close();
    host.close();
  },
);
