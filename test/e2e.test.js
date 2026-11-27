// End-to-end test: boots the real server, then plays a complete Schätzomat game with a host
// and three simulated phones over HTTP + WebSockets.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import sharp from 'sharp';
import { loadSets } from '../server/games/quiz/questions.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PP = 20000 + Math.floor(Math.random() * 20000);
const HP = PP + 1;
const P = `http://127.0.0.1:${PP}`;
const H = `http://127.0.0.1:${HP}`;
let tmp;
let proc;
let logs = '';

const answers = new Map(loadSets(path.join(ROOT, 'questions'), path.join(ROOT, 'mounts/questions'))
  .flatMap((s) => s.questions.map((q) => [q.q, q.a])));

const png = (color) => sharp({ create: { width: 300, height: 200, channels: 4, background: color } }).png().toBuffer();

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-e2e-'));
  for (const d of ['data', 'avatars', 'emotes']) fs.mkdirSync(path.join(tmp, d));
  fs.writeFileSync(path.join(tmp, 'avatars', 'Katze.jpg'), await sharp({ create: { width: 400, height: 400, channels: 3, background: '#ff8800' } }).jpeg().toBuffer());
  fs.writeFileSync(path.join(tmp, 'emotes', 'party parrot.png'), await png('#00ff00'));
  fs.writeFileSync(path.join(tmp, 'emotes', 'broken.png'), 'not an image');
  proc = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PLAYER_PORT: String(PP),
      HOST_PORT: String(HP),
      DATA_DIR: path.join(tmp, 'data'),
      QUESTIONS_DIR: path.join(ROOT, 'mounts/questions'),
      AVATARS_DIR: path.join(tmp, 'avatars'),
      EMOTES_DIR: path.join(tmp, 'emotes'),
      EMOTES: '😂,🔥',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout.on('data', (d) => { logs += d; });
  proc.stderr.on('data', (d) => { logs += d; });
  const t0 = Date.now();
  while (!(logs.includes(`Port ${PP}`) && logs.includes(`Port ${HP}`))) {
    if (Date.now() - t0 > 15000) throw new Error(`server did not start:\n${logs}`);
    await new Promise((r) => setTimeout(r, 50));
  }
});

after(() => {
  proc?.kill('SIGTERM');
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ------------------------------------------------------------------ helpers

class Client {
  constructor(url, cookie) {
    this.msgs = [];
    this.waiters = [];
    this.ws = new WebSocket(url, { headers: cookie ? { Cookie: cookie } : {} });
    this.ws.on('message', (d) => {
      const m = JSON.parse(d);
      this.msgs.push(m);
      this.waiters = this.waiters.filter((w) => {
        if (w.pred(m)) {
          w.resolve(m);
          return false;
        }
        return true;
      });
    });
    this.closed = new Promise((r) => this.ws.on('close', (code) => r(code)));
    this.opened = new Promise((r, j) => { this.ws.on('open', r); this.ws.on('error', j); });
  }

  /** Wait for a message (searching already received ones first, then consuming). */
  wait(pred, ms = 5000, label = 'message') {
    const i = this.msgs.findIndex(pred);
    if (i >= 0) {
      const [m] = this.msgs.splice(0, i + 1).slice(-1);
      return Promise.resolve(m);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${label}`)), ms);
      this.waiters.push({ pred, resolve: (m) => { clearTimeout(timer); this.msgs = []; resolve(m); } });
    });
  }

  view(screen, ms) {
    return this.wait((m) => m.t === 'view' && (m.view?.data?.screen === screen || m.view?.screen === screen), ms, `view ${screen}`);
  }

  send(o) { this.ws.send(JSON.stringify(o)); }
  close() { this.ws.close(); }
}

async function req(method, url, { body, cookie, raw } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined && !raw) headers['Content-Type'] = 'application/json';
  if (raw) headers['Content-Type'] = 'image/png';
  const res = await fetch(url, { method, headers, body: raw ? body : body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text, headers: res.headers };
}

async function newDevice(code) {
  const r = await req('POST', `${P}/api/auth`, { body: { code } });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  assert.match(cookie, /^pp_token=/);
  return cookie;
}

// -------------------------------------------------------------------- tests

test('static files & i18n are served', async () => {
  const player = await req('GET', `${P}/`);
  assert.equal(player.status, 200);
  assert.match(player.text, /js\/player\/main\.js/);
  const host = await req('GET', `${H}/`);
  assert.match(host.text, /js\/host\/main\.js/);
  assert.equal((await req('GET', `${P}/fonts/press-start-2p-latin-400-normal.woff2`)).status, 200);
  assert.equal((await req('GET', `${P}/host.html`)).status, 404, 'host page not on player port');
  assert.equal((await req('GET', `${P}/js/host/main.js`)).status, 404);
  assert.equal((await req('GET', `${H}/js/host/main.js`)).status, 200);
  assert.equal((await req('GET', `${P}/games/quiz/player.js`)).status, 200);
  assert.equal((await req('GET', `${P}/../package.json`)).status, 404);
  assert.equal((await req('GET', `${P}/%2e%2e/package.json`)).status, 404);
  const i18n = (await req('GET', `${P}/i18n.json`)).json;
  assert.equal(i18n.quiz.name, 'Schätzomat');
  assert.equal(i18n.app.name, 'PARTYPACK');
  // host-only API must not exist on the player port
  assert.notEqual((await req('GET', `${P}/api/host/qr.svg?url=x`)).status, 200);
  const qr = await req('GET', `${H}/api/host/qr.svg?url=${encodeURIComponent('http://x:8080/?k=ABCDE')}`);
  assert.match(qr.text, /<svg/);
});

test('full game flow', { timeout: 60_000 }, async () => {
  const host = new Client(`ws://127.0.0.1:${HP}/ws`);
  await host.opened;
  const room = await host.wait((m) => m.t === 'room');
  assert.match(room.code, /^[A-Z]{5}$/);
  assert.match(room.joinUrl, new RegExp(`:${PP}$`));
  assert.ok(room.emotes.some((e) => e.type === 'img'), 'image emote prepared');
  assert.equal(room.emotes.length, 3, '2 emoji + 1 valid image (broken one skipped)');
  assert.equal(room.games[0].id, 'quiz');

  // --- auth
  assert.equal((await req('GET', `${P}/api/me`)).json.authed, false);
  assert.equal((await req('POST', `${P}/api/auth`, { body: { code: 'WRONG' } })).status, 403);
  assert.equal((await req('GET', `${P}/api/profiles/free`)).status, 401);
  const c1 = await newDevice(room.code.toLowerCase());
  const c2 = await newDevice(room.code);
  const c3 = await newDevice(room.code);
  const me1 = (await req('GET', `${P}/api/me`, { cookie: c1 })).json;
  assert.equal(me1.authed, true);
  assert.equal(me1.profile, null);

  // websocket without profile is rejected with 4001, without cookie with 4002
  assert.equal(await new Client(`ws://127.0.0.1:${PP}/ws`, c1).closed, 4001);
  assert.equal(await new Client(`ws://127.0.0.1:${PP}/ws`).closed, 4002);

  // --- profiles
  const p1 = (await req('POST', `${P}/api/profiles`, { cookie: c1, body: { name: '  Anna  ', color: '#3ee0d0' } })).json.profile;
  assert.equal(p1.name, 'Anna');
  assert.equal(p1.color, '#3ee0d0');
  assert.equal((await req('POST', `${P}/api/profiles`, { cookie: c2, body: { name: 'anna' } })).status, 409, 'names unique, case-insensitive');
  assert.equal((await req('POST', `${P}/api/profiles`, { cookie: c2, body: { name: '   ' } })).status, 400);
  const p2 = (await req('POST', `${P}/api/profiles`, { cookie: c2, body: { name: 'Ben' } })).json.profile;
  const p3 = (await req('POST', `${P}/api/profiles`, { cookie: c3, body: { name: 'Cleo' } })).json.profile;

  // avatar upload + gallery
  const up = await req('POST', `${P}/api/profile/image`, { cookie: c1, raw: true, body: await png('#ff0000') });
  assert.equal(up.status, 200);
  assert.match(up.json.profile.avatar, /\/media\/avatars\/.+\.png\?v=1/);
  const img = await fetch(`${P}${up.json.profile.avatar}`);
  assert.equal(img.headers.get('content-type'), 'image/png');
  const meta = await sharp(Buffer.from(await img.arrayBuffer())).metadata();
  assert.equal(meta.width, 128);
  assert.equal((await req('POST', `${P}/api/profile/image`, { cookie: c1, raw: true, body: Buffer.from('garbage') })).status, 400);
  const gal = (await req('GET', `${P}/api/gallery`, { cookie: c2 })).json.gallery;
  assert.equal(gal.length, 1);
  assert.equal(gal[0].name, 'Katze');
  const g2 = await req('POST', `${P}/api/profile/gallery`, { cookie: c2, body: { id: gal[0].id } });
  assert.match(g2.json.profile.avatar, /v=1/);
  assert.equal((await req('POST', `${P}/api/profile/gallery`, { cookie: c2, body: { id: '../../etc/passwd' } })).status, 404);
  const ren = await req('PATCH', `${P}/api/profile`, { cookie: c3, body: { name: 'Cleo<script>' } });
  assert.equal(ren.json.profile.name, 'Cleoscript');

  // --- connect phones
  const ws1 = new Client(`ws://127.0.0.1:${PP}/ws`, c1);
  const ws2 = new Client(`ws://127.0.0.1:${PP}/ws`, c2);
  const ws3 = new Client(`ws://127.0.0.1:${PP}/ws`, c3);
  await Promise.all([ws1.opened, ws2.opened, ws3.opened]);
  await ws1.view('lobby');
  const r3 = await host.wait((m) => m.t === 'room' && m.players.filter((p) => p.online).length === 3, 3000, 'room with 3');
  assert.deepEqual(new Set(r3.players.map((p) => p.name)), new Set(['Anna', 'Ben', 'Cleoscript']));

  // --- emotes (with rate limit)
  ws1.send({ t: 'emote', id: 'e1' });
  const em = await host.wait((m) => m.t === 'emote');
  assert.equal(em.pid, p1.id);
  host.msgs = [];
  for (let i = 0; i < 40; i++) ws2.send({ t: 'emote', id: 'e0' });
  ws2.send({ t: 'emote', id: 'does-not-exist' });
  await new Promise((r) => setTimeout(r, 400));
  const got = host.msgs.filter((m) => m.t === 'emote').length;
  assert.ok(got >= 8 && got <= 13, `rate limited emotes: ${got}`);

  // --- start game
  host.send({ t: 'settings', gameId: 'quiz' });
  const settings = await host.wait((m) => m.t === 'settings');
  const setsField = settings.schema.find((f) => f.key === 'sets');
  assert.ok(setsField.options.length >= 7);
  assert.ok(setsField.options.some((o) => o.custom));
  host.send({ t: 'start', gameId: 'quiz', settings: { rounds: 3, answerTime: 1, sets: setsField.options.map((o) => o.value) } });
  const intro = await host.view('intro');
  assert.equal(intro.view.data.answerTime, 10, 'answerTime clamped to min');
  assert.equal(intro.view.data.rounds, 3);
  await ws1.view('intro');
  host.send({ t: 'next' });

  const perfect = { done: false };
  for (let round = 1; round <= 3; round++) {
    const hq = await host.view('question');
    const q = hq.view.data;
    assert.equal(q.round, round);
    const correct = answers.get(q.text);
    assert.ok(correct !== undefined, `unknown question ${q.text}`);
    await ws1.view('question');
    // Anna answers exactly in round 1, Ben far away, Cleo does not answer in round 2
    ws1.send({ t: 'game', a: 'answer', value: round === 1 ? correct : correct + 1 });
    ws1.send({ t: 'game', a: 'answer', value: 0 }); // second answer is ignored
    ws2.send({ t: 'game', a: 'answer', value: correct * 50 + 1000 });
    ws2.send({ t: 'game', a: 'answer', value: 'NaN' });
    if (round !== 2) ws3.send({ t: 'game', a: 'answer', value: correct + 2 });
    const sub = await ws1.wait((m) => m.t === 'view' && m.view.data?.submitted === true, 3000, 'submitted');
    assert.equal(sub.view.data.value, round === 1 ? correct : correct + 1);

    if (round === 2) {
      // waiting for Cleo → reveal only after time runs out (10 s) – skip with host 'next'
      await new Promise((r) => setTimeout(r, 300));
      host.send({ t: 'next' });
    }
    const rev = await host.view('reveal', 12000);
    const d = rev.view.data;
    assert.equal(d.correct, correct);
    assert.equal(d.guesses[0].pid, p1.id);
    assert.equal(d.guesses[0].points, round === 1 ? 5 : 3);
    if (round === 2) assert.deepEqual(d.missing, [p3.id]);
    else assert.equal(d.guesses.find((g) => g.pid === p3.id).points, 1);
    if (round === 1 && !perfect.done) {
      const ach = await ws1.wait((m) => m.t === 'achievement' && m.ach.key === 'quiz:perfect_answer', 3000, 'achievement');
      assert.equal(ach.ach.first, true);
      perfect.done = true;
    }
    const pr = await ws2.view('reveal');
    assert.equal(pr.view.data.mine.points, 0);
    host.send({ t: 'next' });
    const sc = await host.view('scores');
    assert.equal(sc.view.data.standings[0].pid, p1.id);
    host.send({ t: 'next' });
  }

  // --- podium & results
  const pod = await host.view('podium');
  const ranking = pod.view.data ?? pod.view;
  assert.equal(ranking.ranking[0].id, p1.id);
  assert.equal(ranking.ranking[0].score, 5 + 3 + 3);
  assert.equal(ranking.ranking[0].pose, 'happy');
  assert.equal(ranking.ranking[1].pose, 'proud');
  assert.equal(ranking.ranking[2].pose, 'sad');
  const res1 = await ws1.view('result');
  assert.equal(res1.view.rank, 1);
  assert.ok(res1.view.earned.some((a) => a.key === 'quiz:perfect_answer'));
  assert.ok(res1.view.earned.some((a) => a.key === 'core:first_win'));
  assert.ok(res1.view.earned.some((a) => a.key === 'quiz:quiz_master'));
  const res2 = await ws2.view('result');
  assert.ok(res2.view.earned.some((a) => a.key === 'quiz:way_off'));
  host.send({ t: 'next' });
  const st = await host.view('stats');
  assert.equal(st.view.cards.length, 3);

  const det = (await req('GET', `${P}/api/profile/details`, { cookie: c1 })).json;
  const line = (label) => det.stats.find((l) => l.label === label)?.value;
  assert.equal(line('Spiele gespielt'), 1);
  assert.equal(line('Spiele gewonnen'), 1);
  assert.equal(line('Volltreffer'), 1);
  assert.ok(det.achievements.find((a) => a.key === 'quiz:perfect_answer').unlocked);
  assert.ok(!det.achievements.find((a) => a.key === 'core:games_10').unlocked);

  // --- play again, then abort to lobby
  host.send({ t: 'again' });
  await host.view('intro');
  host.send({ t: 'abort' });
  await ws1.view('lobby');

  // --- lost cookie: new device sees only offline profiles and can claim one
  const c4 = await newDevice(room.code);
  let free = (await req('GET', `${P}/api/profiles/free`, { cookie: c4 })).json.profiles;
  assert.equal(free.length, 0, 'all profiles online');
  ws3.close();
  await host.wait((m) => m.t === 'room' && m.players.filter((p) => p.online).length === 2, 3000, 'cleo offline');
  free = (await req('GET', `${P}/api/profiles/free`, { cookie: c4 })).json.profiles;
  assert.deepEqual(free.map((p) => p.id), [p3.id]);
  const claim = await req('POST', `${P}/api/profile/claim`, { cookie: c4, body: { id: p3.id } });
  assert.equal(claim.json.profile.name, 'Cleoscript');
  assert.equal((await req('POST', `${P}/api/profile/claim`, { cookie: c4, body: { id: p1.id } })).status, 409, 'online profile cannot be claimed');
  // old device was unbound from Cleo
  assert.equal((await req('GET', `${P}/api/me`, { cookie: c3 })).json.profile, null);

  // --- kick: device must re-authenticate
  host.send({ t: 'kick', id: p2.id });
  assert.equal(await ws2.closed, 4002);
  assert.equal((await req('GET', `${P}/api/me`, { cookie: c2 })).json.authed, false);

  // --- new code invalidates the old one for new devices
  host.send({ t: 'newCode' });
  const r2 = await host.wait((m) => m.t === 'room' && m.code !== room.code);
  assert.equal((await req('POST', `${P}/api/auth`, { body: { code: room.code } })).status, 403);
  await newDevice(r2.code);

  ws1.close();
  host.close();
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(fs.existsSync(path.join(tmp, 'data', 'db.json')), 'db persisted');
  assert.doesNotMatch(logs, /Error/, logs);
});

test('auth is rate limited', async () => {
  let last;
  for (let i = 0; i < 12; i++) last = await req('POST', `${P}/api/auth`, { body: { code: 'ZZZZZ' } });
  assert.equal(last.status, 429);
});
