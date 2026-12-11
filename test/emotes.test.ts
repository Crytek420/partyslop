// Emotes: emojis and pictures in the emotes folder (EMOTES_DIR, e.g. a NAS share), edited on the
// admin page – order, emotion, size (S/M/L with cooldowns), 18+, sticker-editor results; everything
// stored in the folder itself. Animated GIFs stay animated, pixelated to 32×32.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { startServer, adminReq, setupTable, sleep, type TestServer, type Msg } from './helpers.ts';
import { EmoteLibrary, cleanSettings, emojiId, DEFAULT_SETTINGS } from '../server/emotelib.ts';
import { isEmoji, DEFAULT_EMOJIS } from '../server/emotes.ts';

/** A solid PNG. */
const png = (color: string, w = 64, h = 64) =>
  sharp({ create: { width: w, height: h, channels: 4, background: color } })
    .png()
    .toBuffer();

/** An animated GIF: `frames` frames of w×h, each a different colour, 120 ms each. */
function gif(frames = 4, w = 80, h = 60) {
  const buf = Buffer.alloc(w * h * frames * 4);
  for (let f = 0; f < frames; f++)
    for (let i = 0; i < w * h; i++) {
      const o = (f * w * h + i) * 4;
      buf[o] = (f * 70) % 256;
      buf[o + 1] = 200;
      buf[o + 2] = (i % w) * 3;
      buf[o + 3] = 255;
    }
  return sharp(buf, { raw: { width: w, height: h * frames, channels: 4, pageHeight: h } })
    .gif({ delay: Array(frames).fill(120), loop: 0 })
    .toBuffer();
}

/** What the sticker editor sends: square frames (each its own colour) below each other as one PNG. */
function strip(frames: number, size = 128) {
  const buf = Buffer.alloc(size * size * frames * 4);
  for (let i = 0; i < size * size * frames; i++) {
    const f = Math.floor(i / (size * size));
    buf.set([(f * 60) % 256, 40, 200, 255], i * 4);
  }
  return sharp(buf, { raw: { width: size, height: size * frames, channels: 4 } })
    .png()
    .toBuffer();
}

const dataUrl = (buf: Buffer, type: string) => `data:${type};base64,${buf.toString('base64')}`;

function tmpDirs() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-emotes-'));
  const dir = path.join(root, 'emotes');
  fs.mkdirSync(path.join(dir, 'laughing'), { recursive: true });
  return { root, dir };
}
const lib = (d: { root: string; dir: string }, legacyEmojis: string[] | null = null) =>
  new EmoteLibrary({ dir: d.dir, cacheDir: path.join(d.root, 'cache'), legacyEmojis });
const settingsOf = (d: { dir: string }) =>
  JSON.parse(fs.readFileSync(path.join(d.dir, 'emotes.json'), 'utf8'));

test('emojis: one emoji only, ids from code points, sane settings', () => {
  for (const e of ['😂', '❤️', '👍🏽', '👨‍👩‍👧', '🇩🇪']) assert.ok(isEmoji(e), e);
  for (const e of ['', 'a', '😂😂', '😂 ', 'lol', '<b>', 42]) assert.ok(!isEmoji(e), String(e));
  assert.equal(emojiId('😂'), 'emoji-1f602');
  assert.equal(emojiId('❤️'), 'emoji-2764-fe0f');
  assert.deepEqual(cleanSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(cleanSettings({ loops: 99, cooldowns: { S: -5, M: 'x', L: 2000 } }), {
    loops: 10,
    cooldowns: { S: 0, M: 5000, L: 2000 },
  });
});

test('library: defaults, NAS pictures, GIFs (size M, hold until 2 loops), edits stored in the folder', async () => {
  const d = tmpDirs();
  fs.writeFileSync(path.join(d.dir, 'party parrot.png'), await png('#00ff00'));
  fs.writeFileSync(path.join(d.dir, 'laughing', 'dance.gif'), await gif(20));

  const a = lib(d);
  await a.load();
  assert.ok(!fs.existsSync(path.join(d.dir, 'emotes.json')), 'nothing written before a change');
  const ids = a.list.map((e) => e.id);
  assert.equal(ids.length, DEFAULT_EMOJIS.length + 2);
  assert.deepEqual(ids.slice(-2), ['img-laughing-dance', 'img-party-parrot']);
  const dance = a.list.find((e) => e.id === 'img-laughing-dance')!;
  assert.equal(dance.emotion, 'laughing', 'emotion from the folder');
  assert.equal(dance.animated, true);
  assert.equal(dance.size, 'M', 'GIFs are bigger by default');
  assert.equal(dance.cooldown, 5000);
  assert.equal(dance.hold, 2 * 20 * 120, 'stays until it looped twice');
  assert.match(dance.url!, /^\/media\/emotes\/img-laughing-dance\.gif\?v=\d+$/);
  const parrot = a.list.find((e) => e.id === 'img-party-parrot')!;
  assert.deepEqual([parrot.size, parrot.cooldown, parrot.hold], ['S', 0, 2000]);
  const out = await sharp(a.cached('img-laughing-dance', 'gif')!, { animated: true }).metadata();
  // M: twice the pixels of S (32 px) – same pixel size on the TV
  assert.deepEqual([out.width, out.pageHeight, out.pages], [64, 64, 20]);
  const parrotPng = await sharp(a.cached('img-party-parrot', 'png')!).metadata();
  assert.equal(parrotPng.width, 32, 'S');

  // edits: name, emotion, size, 18+, hidden, order, settings
  await a.edit('img-laughing-dance', { name: 'Tanz', emotion: 'happy', size: 'L', nsfw: true });
  await a.edit('img-party-parrot', { hidden: true });
  await a.edit(emojiId('😂'), { emotion: 'none' });
  const big = await sharp(a.cached('img-laughing-dance', 'gif')!, { animated: true }).metadata();
  assert.deepEqual([big.width, big.pageHeight, big.pages], [128, 128, 20], 'L: rendered anew, 4×');
  await a.reorder(['img-laughing-dance', emojiId('🔥')]);
  await a.setSettings({ loops: 3, cooldowns: { S: 0, M: 1000, L: 7000 } });
  const saved = settingsOf(d);
  assert.equal(saved.settings.loops, 3);
  assert.deepEqual(saved.items[0], {
    type: 'img',
    file: 'laughing/dance.gif',
    emotion: 'happy',
    size: 'L',
    nsfw: true,
    name: 'Tanz',
  });

  // a new start (container rebuild with the same mount) has it all again
  const b = lib(d);
  await b.load();
  assert.deepEqual(
    b.list.slice(0, 2).map((e) => [e.id, e.name, e.emotion, e.size, e.nsfw, e.cooldown, e.hold]),
    [
      ['img-laughing-dance', 'Tanz', 'happy', 'L', true, 7000, 3 * 20 * 120],
      [emojiId('🔥'), undefined, 'proud', 'S', undefined, 0, 2000],
    ],
  );
  assert.equal(b.list.find((e) => e.id === emojiId('😂'))!.emotion, null);
  assert.ok(!b.list.some((e) => e.id === 'img-party-parrot'), 'hidden');
  assert.ok(fs.existsSync(path.join(d.dir, 'party parrot.png')), 'pictures stay');
  fs.rmSync(d.root, { recursive: true, force: true });
});

test('library: emoji list, uploads into the folder, sticker-editor frames, delete', async () => {
  const d = tmpDirs();
  const a = lib(d, ['🦄=angry', '😂']);
  await a.load();
  assert.deepEqual(
    a.list.map((e) => [e.value, e.emotion]),
    [
      ['🦄', 'angry'],
      ['😂', 'laughing'],
    ],
    'the old EMOTES setting fills a new emotes.json once',
  );
  let changes = 0;
  a.onChange = () => changes++;

  // emojis
  await a.addEmoji({ value: '🥳' });
  await assert.rejects(a.addEmoji({ value: '🥳' }), /duplicate/);
  await assert.rejects(a.addEmoji({ value: 'hi' }), /bad_emoji/);
  await a.remove(emojiId('🦄'));
  assert.deepEqual(
    a.list.map((e) => e.value),
    ['😂', '🥳'],
  );

  // an upload lands in the emotes folder
  const up = await a.upload({
    data: dataUrl(await gif(3, 120, 40), 'image/gif'),
    filename: 'Wave!.gif',
  });
  assert.equal(up.file, 'Wave.gif');
  assert.equal(up.frames, 3);
  assert.ok(fs.existsSync(path.join(d.dir, 'Wave.gif')));
  const twice = await a.upload({
    data: dataUrl(await png('#123456'), 'image/png'),
    filename: 'Wave.png',
  });
  assert.equal(twice.file, 'Wave-2.png', 'no file is overwritten');
  await assert.rejects(a.upload({ data: 'bm90IGFuIGltYWdl', filename: 'x.png' }), /bad_image/);
  assert.ok(changes >= 4, 'lobbies are told');

  // the sticker editor's result: 5 frames → a 5-frame GIF with its delays
  const edited = await a.edit(up.id, {
    edit: {
      data: dataUrl(await strip(5), 'image/png'),
      delays: [100, 200, 100, 200, 100],
      project: { v: 1, items: [] },
    },
  });
  assert.equal(edited.edited, true);
  const meta = await sharp(a.cached(up.id, 'gif')!, { animated: true }).metadata();
  assert.deepEqual([meta.pages, meta.width, meta.delay], [5, 64, [100, 200, 100, 200, 100]]);
  assert.ok(a.project(up.id), 'project kept for editing again');
  assert.ok(fs.existsSync(path.join(d.dir, '.edits', `${up.id}.png`)));
  // one frame: a still
  await a.edit(up.id, { edit: { data: dataUrl(await strip(1), 'image/png') } });
  assert.ok(a.cached(up.id, 'png'));
  assert.equal(a.project(up.id), null);
  await assert.rejects(
    a.edit(up.id, { edit: { data: dataUrl(await png('#000', 100, 130), 'image/png') } }),
    /bad_edit/,
    'not a strip of square frames',
  );
  // back to the original
  await a.edit(up.id, { edit: null });
  assert.ok(a.cached(up.id, 'gif'));
  assert.ok(!fs.existsSync(path.join(d.dir, '.edits', `${up.id}.png`)));

  // a rescan finds pictures put into the folder (NAS) – uploads are just files there
  fs.writeFileSync(path.join(d.dir, 'new.png'), await png('#ff0000'));
  await a.load();
  assert.deepEqual(
    a.admin().emotes.map((e) => e.id),
    [emojiId('😂'), emojiId('🥳'), up.id, twice.id, 'img-new'],
  );

  // deleting a picture deletes the file
  await a.remove(up.id);
  assert.ok(!fs.existsSync(path.join(d.dir, 'Wave.gif')));
  fs.rmSync(d.root, { recursive: true, force: true });
});

test(
  'library: a read-only folder can be shown but not changed',
  { skip: process.getuid?.() === 0 },
  async () => {
    const d = tmpDirs();
    fs.writeFileSync(path.join(d.dir, 'a.png'), await png('#00ff00'));
    fs.chmodSync(d.dir, 0o555);
    try {
      const a = lib(d);
      await a.load();
      assert.equal(a.admin().storage.writable, false);
      assert.equal(a.admin().storage.mounted, null, 'not in a container');
      assert.equal(a.list.length, DEFAULT_EMOJIS.length + 1);
      await assert.rejects(a.addEmoji({ value: '🥳' }), /read_only/);
      await assert.rejects(a.edit('img-a', { hidden: true }), /read_only/);
    } finally {
      fs.chmodSync(d.dir, 0o755);
      fs.rmSync(d.root, { recursive: true, force: true });
    }
  },
);

// ---------------------------------------------------------------- admin API + live updates

let srv: TestServer;
before(async () => {
  srv = await startServer({
    prepare: async (tmp: string) => {
      fs.writeFileSync(path.join(tmp, 'emotes', 'lol@laughing.png'), await png('#00ffff'));
    },
  });
});
after(async () => {
  await srv?.stop();
});

test('admin API: emojis, uploads, sizes with cooldowns, 18+ – TVs and phones follow', async () => {
  const { host, phones } = await setupTable(srv, ['Emo']);
  const phone = phones[0].ws;

  const list = await adminReq(srv, 'GET', '/api/admin/emotes');
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.json.emotes.map((e: Msg) => [e.type, e.value ?? e.file]),
    [
      ['emoji', '😂'],
      ['emoji', '🔥'],
      ['img', 'lol@laughing.png'],
    ],
  );
  assert.equal(list.json.storage.writable, true);
  assert.deepEqual(list.json.settings, DEFAULT_SETTINGS);
  const src = await fetch(`${srv.H}${list.json.emotes[2].sourceUrl}`);
  assert.equal(src.headers.get('content-type'), 'image/png');

  // a new emoji reaches the phone
  const added = await adminReq(srv, 'POST', '/api/admin/emotes', { type: 'emoji', value: '🥳' });
  assert.equal(added.status, 200, added.text);
  await phone.wait(
    (m) => m.t === 'emotes' && m.emotes.some((e: Msg) => e.value === '🥳'),
    3000,
    'new emoji on the phone',
  );
  assert.equal(
    (await adminReq(srv, 'POST', '/api/admin/emotes', { type: 'emoji', value: '🥳' })).status,
    409,
  );

  // upload a GIF with the sticker editor's frames
  const up = await adminReq(srv, 'POST', '/api/admin/emotes', {
    data: dataUrl(await gif(4), 'image/gif'),
    filename: 'party.gif',
    edit: { data: dataUrl(await strip(4), 'image/png'), delays: [80, 80, 80, 80] },
  });
  assert.equal(up.status, 200, up.text);
  const id = up.json.emote.id;
  assert.ok(
    fs.existsSync(path.join(srv.tmp, 'emotes', 'party.gif')),
    'stored in the emotes folder',
  );
  const tv = await host.wait(
    (m) => m.t === 'room' && m.emotes.some((e: Msg) => e.id === id),
    3000,
    'room with the new emote',
  );
  const emote = tv.emotes.find((e: Msg) => e.id === id);
  assert.deepEqual([emote.animated, emote.size, emote.cooldown], [true, 'M', 5000]);
  for (const base of [srv.P, srv.H]) {
    const res = await fetch(`${base}${emote.url}`);
    assert.equal(res.headers.get('content-type'), 'image/gif');
    const m = await sharp(Buffer.from(await res.arrayBuffer()), { animated: true }).metadata();
    assert.deepEqual([m.pages, m.pageHeight], [4, 64]);
  }

  // M: one every 5 s per player – the second one is dropped
  host.msgs = [];
  phone.send({ t: 'emote', id });
  phone.send({ t: 'emote', id });
  await sleep(300);
  assert.equal(host.msgs.filter((m) => m.t === 'emote' && m.id === id).length, 1, 'M cooldown');
  // the cooldowns come from the admin page
  await adminReq(srv, 'POST', '/api/admin/emotes/settings', {
    cooldowns: { S: 0, M: 0, L: 10000 },
  });
  await phone.wait(
    (m) => m.t === 'emotes' && m.emotes.find((e: Msg) => e.id === id)?.cooldown === 0,
    3000,
    'no M cooldown',
  );
  host.msgs = [];
  phone.send({ t: 'emote', id });
  phone.send({ t: 'emote', id });
  await sleep(300);
  assert.equal(host.msgs.filter((m) => m.t === 'emote' && m.id === id).length, 2);

  // 18+: gone from SFW lobbies (phones, TV) and can't be sent there
  const ed = await adminReq(srv, 'POST', `/api/admin/emotes/${id}`, { nsfw: true, size: 'L' });
  assert.equal(ed.status, 200, ed.text);
  assert.deepEqual([ed.json.emote.nsfw, ed.json.emote.size], [true, 'L']);
  await phone.wait(
    (m) => m.t === 'emotes' && m.emotes.some((e: Msg) => e.id === id && e.nsfw),
    3000,
    '18+ emote in an 18+ lobby',
  );
  host.send({ t: 'sfw', on: true });
  await phone.wait(
    (m) => m.t === 'emotes' && !m.emotes.some((e: Msg) => e.id === id),
    3000,
    'SFW lobby: no 18+ emote',
  );
  await host.wait((m) => m.t === 'room' && m.sfw && !m.emotes.some((e: Msg) => e.id === id));
  host.msgs = [];
  phone.send({ t: 'emote', id });
  await sleep(200);
  assert.ok(!host.msgs.some((m) => m.t === 'emote'), '18+ emote ignored in SFW lobby');
  host.send({ t: 'sfw', on: false });
  await phone.wait(
    (m) => m.t === 'emotes' && m.emotes.some((e: Msg) => e.id === id),
    3000,
    'back in the 18+ lobby',
  );

  // order, errors, delete
  assert.equal((await adminReq(srv, 'POST', '/api/admin/emotes/order', { ids: [id] })).status, 200);
  assert.equal((await adminReq(srv, 'GET', '/api/admin/emotes')).json.emotes[0].id, id);
  const bad = await adminReq(srv, 'POST', '/api/admin/emotes', { data: 'aGVsbG8=' });
  assert.equal(bad.json.error, 'bad_image');
  assert.equal((await adminReq(srv, 'POST', '/api/admin/emotes/nope', {})).status, 404);
  const xsite = await fetch(`${srv.H}/api/admin/emotes/${id}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'text/plain' },
  });
  assert.equal(xsite.status, 403, 'changing requests must be JSON (same origin)');
  assert.equal((await adminReq(srv, 'DELETE', `/api/admin/emotes/${id}`)).status, 200);
  assert.ok(!fs.existsSync(path.join(srv.tmp, 'emotes', 'party.gif')));
  await phone.wait(
    (m) => m.t === 'emotes' && !m.emotes.some((e: Msg) => e.id === id),
    3000,
    'deleted',
  );

  // the settings live in the emotes folder
  const stored = JSON.parse(fs.readFileSync(path.join(srv.tmp, 'emotes', 'emotes.json'), 'utf8'));
  assert.deepEqual(
    stored.items.map((i: Msg) => i.value ?? i.file),
    ['😂', '🔥', 'lol@laughing.png', '🥳'],
  );
  host.close();
  phone.close();
});
