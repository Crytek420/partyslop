// Custom emotes: pictures from the (read-only) NAS folder and admin uploads, edited on the admin
// page (name, emotion, hidden, crop, order); animated GIFs stay animated, pixelated to 32×32.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { startServer, adminReq, setupTable, type TestServer, type Msg } from './helpers.ts';
import { EmoteLibrary, fitCrop } from '../server/emotelib.ts';

/** A solid PNG. */
const png = (color: string, w = 64, h = 64) =>
  sharp({ create: { width: w, height: h, channels: 4, background: color } })
    .png()
    .toBuffer();

/** An animated GIF: `frames` frames of w×h, each a different colour. */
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

const dataUrl = (buf: Buffer, type: string) => `data:${type};base64,${buf.toString('base64')}`;

function tmpDirs() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-emotes-'));
  const nas = path.join(root, 'nas');
  const data = path.join(root, 'data');
  fs.mkdirSync(path.join(nas, 'laughing'), { recursive: true });
  fs.mkdirSync(data);
  return { root, nas, data };
}

const lib = (d: { nas: string; data: string }) =>
  new EmoteLibrary({
    emojis: ['😂', '🔥=none'],
    nasDir: d.nas,
    dataDir: d.data,
    cacheDir: path.join(d.data, 'cache'),
  });

test('fitCrop: clamps into the picture, the whole picture is no crop', () => {
  assert.deepEqual(fitCrop({ x: 10, y: 5, w: 20, h: 20 }, 100, 50), { x: 10, y: 5, w: 20, h: 20 });
  assert.deepEqual(fitCrop({ x: -5, y: 40, w: 500, h: 500 }, 100, 50), {
    x: 0,
    y: 40,
    w: 100,
    h: 10,
  });
  assert.equal(fitCrop({ x: 0, y: 0, w: 100, h: 50 }, 100, 50), null);
  assert.equal(fitCrop(null, 100, 50), null);
  assert.equal(fitCrop({ x: 'a', y: 0, w: 1, h: 1 }, 100, 50), null);
});

test('library: NAS pictures, animated GIFs, edits survive a restart, NAS files untouched', async () => {
  const d = tmpDirs();
  fs.writeFileSync(path.join(d.nas, 'party parrot.png'), await png('#00ff00'));
  fs.writeFileSync(path.join(d.nas, 'laughing', 'dance.gif'), await gif(5));
  const before = fs.readdirSync(d.nas, { recursive: true }).sort();
  const nasBytes = fs.readFileSync(path.join(d.nas, 'laughing', 'dance.gif'));

  const a = lib(d);
  await a.load();
  assert.deepEqual(
    a.list.map((e) => e.id),
    ['e0', 'e1', 'img-laughing-dance', 'img-party-parrot'],
  );
  const dance = a.list.find((e) => e.id === 'img-laughing-dance')!;
  assert.equal(dance.emotion, 'laughing', 'emotion from the NAS folder');
  assert.equal(dance.animated, true);
  assert.match(dance.url!, /^\/media\/emotes\/img-laughing-dance\.gif\?v=\d+$/);
  // the animated emote: 32×32 per frame, every frame kept
  const out = await sharp(a.cached('img-laughing-dance', 'gif')!, { animated: true }).metadata();
  assert.equal(out.format, 'gif');
  assert.equal(out.width, 32);
  assert.equal(out.pageHeight, 32);
  assert.equal(out.pages, 5);

  // edit: name, emotion, crop, still – and the parrot hidden
  const edited = await a.edit('img-laughing-dance', {
    name: 'Tanz',
    emotion: 'happy',
    crop: { x: 10, y: 10, w: 40, h: 40 },
    still: true,
  });
  assert.equal(edited.name, 'Tanz');
  assert.equal(edited.emotionSet, true);
  assert.deepEqual(edited.crop, { x: 10, y: 10, w: 40, h: 40 });
  assert.match(edited.url!, /\.png\?v=/, 'still: a PNG');
  await a.edit('img-party-parrot', { hidden: true });
  await a.reorder(['img-party-parrot', 'img-laughing-dance']);

  // a new server start reads the edits from emotes.json
  const b = lib(d);
  await b.load();
  assert.deepEqual(
    b.list.map((e) => [e.id, e.name, e.emotion]),
    [
      ['e0', undefined, 'laughing'],
      ['e1', undefined, null],
      ['img-laughing-dance', 'Tanz', 'happy'],
    ],
    'hidden parrot left out',
  );
  assert.deepEqual(
    b.admin().emotes.map((e) => e.id),
    ['img-party-parrot', 'img-laughing-dance'],
    'admin order',
  );
  const still = await sharp(b.cached('img-laughing-dance', 'png')!).metadata();
  assert.equal(still.width, 32);
  assert.equal(still.pages ?? 1, 1);

  // NAS emotes can't be deleted – "remove" resets them to the file
  await b.remove('img-laughing-dance');
  const reset = b.admin().emotes.find((e) => e.id === 'img-laughing-dance')!;
  assert.equal(reset.name, 'dance');
  assert.equal(reset.emotion, 'laughing');
  assert.equal(reset.crop, null);
  assert.match(reset.url!, /\.gif\?v=/);

  assert.deepEqual(fs.readdirSync(d.nas, { recursive: true }).sort(), before, 'NAS untouched');
  assert.ok(fs.readFileSync(path.join(d.nas, 'laughing', 'dance.gif')).equals(nasBytes));
  fs.rmSync(d.root, { recursive: true, force: true });
});

test('library: uploads (cropped GIF), bad pictures, rescan picks up new NAS files', async () => {
  const d = tmpDirs();
  const a = lib(d);
  await a.load();
  let changes = 0;
  a.onChange = () => changes++;

  const up = await a.upload({
    data: dataUrl(await gif(3, 120, 40), 'image/gif'),
    filename: 'wave.gif',
    crop: { x: 40, y: 0, w: 40, h: 40 },
    emotion: 'proud',
  });
  assert.match(up.id, /^up-[0-9a-f]{12}$/);
  assert.equal(up.source, 'upload');
  assert.equal(up.name, 'wave');
  assert.equal(up.frames, 3);
  assert.deepEqual(up.crop, { x: 40, y: 0, w: 40, h: 40 });
  assert.match(up.url!, /\.gif\?v=/);
  assert.ok(changes >= 1, 'lobbies are told');
  const meta = await sharp(a.cached(up.id, 'gif')!, { animated: true }).metadata();
  assert.equal(meta.pages, 3);
  assert.equal(meta.width, 32);

  await assert.rejects(a.upload({ data: 'bm90IGFuIGltYWdl', filename: 'x.png' }), /bad_image/);
  await assert.rejects(a.upload({ data: '' }), /bad_image/);
  await assert.rejects(a.edit(up.id, { emotion: 'dancing' }), /bad_emotion/);
  await assert.rejects(a.edit('nope', {}), /not_found/);

  // a new picture on the NAS appears with a rescan, the upload stays
  fs.writeFileSync(path.join(d.nas, 'new.png'), await png('#ff0000'));
  await a.load();
  assert.deepEqual(
    a.admin().emotes.map((e) => e.id),
    ['img-new', up.id],
  );

  // deleting an upload removes its file
  const file = path.join(d.data, 'emote-uploads', `${up.id}.gif`);
  assert.ok(fs.existsSync(file));
  await a.remove(up.id);
  assert.ok(!fs.existsSync(file));
  assert.deepEqual(
    a.admin().emotes.map((e) => e.id),
    ['img-new'],
  );
  fs.rmSync(d.root, { recursive: true, force: true });
});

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

test('admin API: upload a GIF, edit, hide, order – TVs and phones get the new emote bar', async () => {
  const { host, phones } = await setupTable(srv, ['Emo']);
  const phone = phones[0].ws;

  const list = await adminReq(srv, 'GET', '/api/admin/emotes');
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.json.emojis.map((e: Msg) => e.value),
    ['😂', '🔥'],
  );
  assert.equal(list.json.emotes.length, 1);
  assert.equal(list.json.emotes[0].source, 'nas');
  assert.equal(list.json.emotes[0].emotion, 'laughing');
  assert.equal(list.json.size, 32);

  // the original picture for the crop editor
  const src = await fetch(`${srv.H}${list.json.emotes[0].sourceUrl}`);
  assert.equal(src.status, 200);
  assert.equal(src.headers.get('content-type'), 'image/png');

  // upload an animated GIF
  const up = await adminReq(srv, 'POST', '/api/admin/emotes', {
    data: dataUrl(await gif(4), 'image/gif'),
    filename: 'party.gif',
    crop: { x: 0, y: 0, w: 60, h: 60 },
  });
  assert.equal(up.status, 200, up.text);
  const id = up.json.emote.id;
  const tv = await host.wait(
    (m) => m.t === 'room' && m.emotes.some((e: Msg) => e.id === id),
    3000,
    'room with the new emote',
  );
  const emote = tv.emotes.find((e: Msg) => e.id === id);
  assert.equal(emote.animated, true);
  const pushed = await phone.wait(
    (m) => m.t === 'emotes' && m.emotes.some((e: Msg) => e.id === id),
    3000,
    'phone emote bar',
  );
  assert.equal(pushed.emotes.length, 4);

  // the GIF is served on both ports, animated and 32×32
  for (const base of [srv.P, srv.H]) {
    const res = await fetch(`${base}${emote.url}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/gif');
    const m = await sharp(Buffer.from(await res.arrayBuffer()), { animated: true }).metadata();
    assert.equal(m.pages, 4);
    assert.equal(m.pageHeight, 32);
  }
  assert.equal((await fetch(`${srv.P}/media/emotes/${id}.png`)).status, 404, 'no png of a gif');

  // phones may send it
  phone.send({ t: 'emote', id });
  assert.equal((await host.wait((m) => m.t === 'emote')).id, id);

  // edit: rename + emotion, then hide
  const ed = await adminReq(srv, 'POST', `/api/admin/emotes/${id}`, {
    name: 'Party!',
    emotion: 'happy',
  });
  assert.equal(ed.status, 200, ed.text);
  assert.equal(ed.json.emote.name, 'Party!');
  await phone.wait(
    (m) =>
      m.t === 'emotes' && m.emotes.some((e: Msg) => e.name === 'Party!' && e.emotion === 'happy'),
    3000,
    'renamed',
  );
  await adminReq(srv, 'POST', `/api/admin/emotes/${id}`, { hidden: true });
  await phone.wait(
    (m) => m.t === 'emotes' && !m.emotes.some((e: Msg) => e.id === id),
    3000,
    'hidden',
  );
  // a hidden emote can't be sent
  host.msgs = [];
  phone.send({ t: 'emote', id });
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(!host.msgs.some((m) => m.t === 'emote'), 'hidden emote ignored');
  await adminReq(srv, 'POST', `/api/admin/emotes/${id}`, { hidden: false });

  // order: the upload first
  const nasId = list.json.emotes[0].id;
  assert.equal(
    (await adminReq(srv, 'POST', '/api/admin/emotes/order', { ids: [id, nasId] })).status,
    200,
  );
  const ordered = await adminReq(srv, 'GET', '/api/admin/emotes');
  assert.deepEqual(
    ordered.json.emotes.map((e: Msg) => e.id),
    [id, nasId],
  );

  // errors
  const bad = await adminReq(srv, 'POST', '/api/admin/emotes', { data: 'aGVsbG8=' });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, 'bad_image');
  assert.equal((await adminReq(srv, 'POST', '/api/admin/emotes/nope', {})).status, 404);
  const xsite = await fetch(`${srv.H}/api/admin/emotes/${id}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'text/plain' },
  });
  assert.equal(xsite.status, 403, 'changing requests must be JSON (same origin)');

  // delete the upload
  assert.equal((await adminReq(srv, 'DELETE', `/api/admin/emotes/${id}`)).status, 200);
  await phone.wait(
    (m) => m.t === 'emotes' && !m.emotes.some((e: Msg) => e.id === id) && m.emotes.length === 3,
    3000,
    'deleted',
  );
  assert.equal((await fetch(`${srv.P}${emote.url}`)).status, 404);

  // rescan: a new NAS picture without a restart
  fs.writeFileSync(path.join(srv.tmp, 'emotes', 'neu.png'), await png('#ff00ff'));
  const rescan = await adminReq(srv, 'POST', '/api/admin/emotes/rescan');
  assert.equal(rescan.status, 200);
  assert.ok(rescan.json.emotes.some((e: Msg) => e.id === 'img-neu'));
  await host.wait(
    (m) => m.t === 'room' && m.emotes.some((e: Msg) => e.id === 'img-neu'),
    3000,
    'rescanned emote on the TV',
  );
  host.close();
  phone.close();
});
