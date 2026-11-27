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

const SONGS = [
  { artist: 'Alpha', title: 'Erster Song', year: 1965, file: 'a.wav' },
  { artist: 'Beta', title: 'Zweiter Song', year: 1978, file: 'b.wav' },
  { artist: 'Gamma', title: 'Dritter Song', year: 1984, file: 'c.wav' },
  { artist: 'Delta', title: 'Vierter Song', year: 1999, file: 'd.wav' },
  { artist: 'Epsilon', title: 'Fünfter Song', year: 2008, file: 'e.wav' },
  { artist: 'Zeta', title: 'Sechster Song', year: 2015, file: 'f.wav' },
  { artist: 'Eta', title: 'Siebter Song', year: 2021, file: 'g.wav' },
  { artist: 'Theta', title: 'Achter Song', year: 1955, file: 'h.wav' },
];

/** 8 kHz mono 8-bit WAV with a square wave */
function wav(sec) {
  const n = Math.floor(8000 * sec);
  const b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) b[44 + i] = (i >> 4) & 1 ? 160 : 96;
  return b;
}

const png = (color) => sharp({ create: { width: 300, height: 200, channels: 4, background: color } }).png().toBuffer();

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-e2e-'));
  for (const d of ['data', 'avatars', 'emotes', 'music', 'songs', 'figures']) fs.mkdirSync(path.join(tmp, d));
  // "Wer bin ich?": one figure with a local picture, one without
  fs.writeFileSync(path.join(tmp, 'figures', 'gesicht.png'), await sharp({ create: { width: 200, height: 300, channels: 3, background: '#3366ff' } }).png().toBuffer());
  fs.writeFileSync(path.join(tmp, 'figures', 'a.txt'), '@titel: Testfiguren A\n= Zorro Testmann\nauch: Zorro\nbild: gesicht.png\n- Hinweis eins\n- Hinweis zwei\n- Hinweis drei\n');
  fs.writeFileSync(path.join(tmp, 'figures', 'b.txt'), '@titel: Testfiguren B\n= Ida Ix\nbild: keins\n- Erster Hinweis\n- Zweiter Hinweis\n');
  // a tiny song library with local WAV files (no YouTube needed in tests)
  for (const s of SONGS) fs.writeFileSync(path.join(tmp, 'music', s.file), wav(0.5));
  fs.writeFileSync(path.join(tmp, 'songs', 'test.txt'), `@titel: Testliste\n${SONGS.map((s) => `${s.artist} | ${s.title} | ${s.year} | ${s.file}`).join('\n')}\n`);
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
      MUSIC_DIR: path.join(tmp, 'music'),
      SONGS_DIR: path.join(tmp, 'songs'),
      FIGURES_DIR: path.join(tmp, 'figures'),
      FACE_LOOKUP: '0',
      YTDLP_PATH: '/nonexistent/yt-dlp',
      MUSIC_PRELOAD: '0',
      AUTH_LIMIT: '40',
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
  if (process.env.E2E_LOGS) console.log(logs);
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

async function setupTable(names) {
  const host = new Client(`ws://127.0.0.1:${HP}/ws`);
  await host.opened;
  const room = await host.wait((m) => m.t === 'room');
  const phones = [];
  for (const name of names) {
    const cookie = await newDevice(room.code);
    const prof = (await req('POST', `${P}/api/profiles`, { cookie, body: { name } })).json.profile;
    const ws = new Client(`ws://127.0.0.1:${PP}/ws`, cookie);
    await ws.opened;
    phones.push({ name, cookie, prof, ws, pid: prof.id });
  }
  await host.wait((m) => m.t === 'room' && names.every((n) => m.players.some((p) => p.name === n && p.online)), 3000, 'all online');
  return { host, phones, by: (pid) => phones.find((x) => x.pid === pid) };
}

test('quiz poker: showdown, fold-out win, side effects', { timeout: 90_000 }, async () => {
  const { host, phones, by } = await setupTable(['Pia', 'Ole', 'Ute']);
  host.send({ t: 'settings', gameId: 'poker' });
  const settings = await host.wait((m) => m.t === 'settings' && m.gameId === 'poker');
  const sets = settings.schema.find((f) => f.key === 'sets').options.map((o) => o.value);
  host.send({ t: 'start', gameId: 'poker', settings: { startChips: 1000, bigBlind: 50, blindEvery: 1, maxHands: 3, guessTime: 15, actionTime: 10, sets } });
  await host.view('intro');
  host.send({ t: 'next' });

  const table = (pred, label) => host.wait((m) => m.t === 'view' && m.view?.data?.screen === 'table' && pred(m.view.data), 15000, label);

  /** plays one hand; policy(phone, view) → action */
  async function playHand(handNo, guessFor, policy) {
    const g = await table((d) => d.hand === handNo && d.phase === 'guess', `guess ${handNo}`);
    const answer = answers.get(g.view.data.question.text);
    assert.ok(answer !== undefined);
    for (const ph of phones) ph.ws.send({ t: 'game', a: 'guess', value: guessFor(ph, answer) });
    const done = new Set();
    for (;;) {
      const m = await table((d) => d.hand === handNo && ((d.phase === 'bet' && d.turn && !done.has(`${d.turn.pid}${d.turn.endsAt}`)) || d.phase === 'showdown' || d.phase === 'win'), 'turn or result');
      const d = m.view.data;
      if (d.phase === 'showdown' || d.phase === 'win') return { d, answer };
      done.add(`${d.turn.pid}${d.turn.endsAt}`);
      const ph = by(d.turn.pid);
      ph.ws.send({ t: 'game', a: 'act', ...policy(ph, d) });
    }
  }

  // hand 1: everybody calls/checks down → showdown, Pia guessed exactly
  const h1 = await playHand(1, (ph, a) => (ph.name === 'Pia' ? a : a * 3 + 7), () => ({ action: 'call' }));
  assert.equal(h1.d.phase, 'showdown');
  assert.equal(h1.d.answer, h1.answer);
  assert.equal(h1.d.hints.length, 2);
  const pia = phones[0];
  assert.deepEqual(Object.keys(h1.d.result.won), [pia.pid]);
  assert.equal(h1.d.result.won[pia.pid], 150);
  assert.ok(h1.d.seats.every((s) => s.guess != null), 'guesses revealed at showdown');
  const total = h1.d.seats.reduce((a, s) => a + s.chips, 0);
  assert.equal(total, 3000, 'chips are conserved');
  const ach = await pia.ws.wait((m) => m.t === 'achievement' && m.ach.key === 'poker:bullseye', 3000, 'bullseye');
  assert.ok(ach);
  host.send({ t: 'next' }); // skip showdown pause

  // hand 2 (blinds went up): Ole raises, everybody else folds → wins without showdown
  const h2 = await playHand(2, (ph, a) => (ph.name === 'Ole' ? a * 10 + 100 : a), (ph) => (ph.name === 'Ole' ? { action: 'raise', amount: 400 } : { action: 'fold' }));
  assert.equal(h2.d.phase, 'win');
  assert.equal(h2.d.bb, 80, 'blinds increased ×1.5 (rounded to 10)');
  assert.ok(h2.d.seats.every((s) => s.guess == null), 'no guesses shown without showdown');
  const ole = phones[1];
  assert.deepEqual(Object.keys(h2.d.result.won), [ole.pid]);
  await ole.ws.wait((m) => m.t === 'achievement' && m.ach.key === 'poker:bluff', 3000, 'bluff achievement');
  host.send({ t: 'next' });

  // hand 3: nobody guesses, host skips the guess phase → everyone stays in, pot is split
  await table((d) => d.hand === 3 && d.phase === 'guess', 'guess 3');
  host.send({ t: 'next' });
  const done3 = new Set();
  let d3;
  for (;;) {
    const m = await table((d) => d.hand === 3 && ((d.phase === 'bet' && d.turn && !done3.has(`${d.turn.pid}${d.turn.endsAt}`)) || d.phase === 'showdown'), 'hand 3');
    d3 = m.view.data;
    if (d3.phase === 'showdown') break;
    done3.add(`${d3.turn.pid}${d3.turn.endsAt}`);
    by(d3.turn.pid).ws.send({ t: 'game', a: 'act', action: 'call' });
  }
  assert.equal(Object.keys(d3.result.won).length, 3, 'split between all');
  host.send({ t: 'next' });

  const pod = await host.view('podium', 15000);
  const ranking = pod.view.ranking;
  assert.equal(ranking.length, 3);
  assert.match(ranking[0].label, /Chips/);
  assert.equal(ranking.reduce((a, r) => a + r.score, 0), 3000);
  const det = (await req('GET', `${P}/api/profile/details`, { cookie: pia.cookie })).json;
  assert.equal(det.stats.find((l) => l.label === 'Hände gespielt').value, 3);
  host.send({ t: 'lobby' });
  for (const ph of phones) ph.ws.close();
  host.close();
});

test('song quiz: timeline mode with local files, tokens, buying', { timeout: 90_000 }, async () => {
  const { host, phones } = await setupTable(['Lia', 'Max', 'Nia']);
  host.send({ t: 'settings', gameId: 'songs' });
  const settings = await host.wait((m) => m.t === 'settings' && m.gameId === 'songs');
  const lib = settings.schema.find((f) => f.key === 'library');
  assert.match(lib.text, /yt-dlp nicht gefunden/);
  const setsField = settings.schema.find((f) => f.key === 'sets');
  const custom = setsField.options.find((o) => o.custom);
  assert.equal(custom.badge, '8/8', 'local files are playable without yt-dlp');
  assert.ok(setsField.options.filter((o) => !o.custom).every((o) => o.badge.startsWith('0/')), 'nothing downloaded');
  // starting with only unplayable lists fails nicely
  host.send({ t: 'start', gameId: 'songs', settings: { sets: setsField.options.filter((o) => !o.custom).map((o) => o.value) } });
  const err = await host.wait((m) => m.t === 'error');
  assert.equal(err.key, 'songs.errors.notEnough');

  host.send({ t: 'start', gameId: 'songs', settings: { mode: 'timeline', rounds: 5, target: 3, clipTime: 10, startAt: 'start', sets: [custom.value] } });
  const first = await host.wait((m) => m.t === 'error' || (m.t === 'view' && m.view?.data?.screen === 'intro'), 5000, 'intro or error');
  assert.notEqual(first.t, 'error', JSON.stringify(first));
  const intro = first;
  assert.equal(intro.view.data.mode, 'timeline');
  const pi = await phones[0].ws.view('intro');
  assert.equal(pi.view.data.timeline.length, 1, 'starting card');
  host.send({ t: 'next' });

  const byFile = new Map(SONGS.map((s) => [s.file, s]));
  for (let round = 1; round <= 5; round++) {
    const l = await host.wait((m) => m.t === 'view' && m.view?.data?.screen === 'listen' && m.view.data.round === round, 8000, `listen ${round}`);
    const d = l.view.data;
    assert.equal(d.source.type, 'file');
    assert.equal(d.startAt, 0);
    const song = byFile.get(decodeURIComponent(d.source.url.split('/').pop()));
    if (round === 1) {
      const audio = await fetch(`${H}${d.source.url}`, { headers: { Range: 'bytes=0-99' } });
      assert.equal(audio.status, 206);
      assert.equal(audio.headers.get('content-type'), 'audio/wav');
      assert.equal((await audio.arrayBuffer()).byteLength, 100);
      assert.equal((await fetch(`${P}${d.source.url}`)).status, 404, 'songs are not served on the player port');
      assert.equal((await fetch(`${H}/media/songs/..%2F..%2Fetc%2Fpasswd`)).status, 404);
    }
    for (const [i, ph] of phones.entries()) {
      const v = (await ph.ws.wait((m) => m.t === 'view' && m.view?.data?.screen === 'place' && m.view.data.round === round, 5000, 'place')).view.data;
      const correct = v.timeline.findIndex((c) => c.year > song.year);
      const slot = correct < 0 ? v.timeline.length : correct;
      if (i === 0) {
        // Lia knows everything and names the song (→ token)
        ph.ws.send({ t: 'game', a: 'name', title: song.title.toLowerCase(), artist: song.artist });
        ph.ws.send({ t: 'game', a: 'place', slot });
      } else if (i === 1) {
        // Max always places at the wrong end
        ph.ws.send({ t: 'game', a: 'place', slot: slot === 0 ? v.timeline.length : 0 });
      } else if (round === 1) {
        ph.ws.send({ t: 'game', a: 'decade' });
        const dv = await ph.ws.wait((m) => m.t === 'view' && m.view?.data?.decade != null, 3000, 'decade');
        assert.equal(dv.view.data.decade, Math.floor(song.year / 10) * 10);
        assert.equal(dv.view.data.tokens, 1);
        ph.ws.send({ t: 'game', a: 'buy' }); // only 1 token left → ignored
        ph.ws.send({ t: 'game', a: 'place', slot });
      } else {
        ph.ws.send({ t: 'game', a: 'place', slot });
      }
    }
    const r = await host.wait((m) => m.t === 'view' && m.view?.data?.screen === 'reveal' && m.view.data.round === round, 8000, `reveal ${round}`);
    const res = r.view.data;
    assert.equal(res.song.year, song.year);
    const lia = res.players.find((p) => p.pid === phones[0].pid);
    const max = res.players.find((p) => p.pid === phones[1].pid);
    assert.equal(lia.result.correct, true);
    assert.equal(lia.result.token, lia.tokens <= 5 && round <= 3);
    assert.equal(max.result.correct, false);
    assert.equal(lia.cards, round + 1);
    if (lia.cards >= 3) {
      assert.deepEqual(res.winners.sort(), [phones[0].pid, phones[2].pid].sort().filter((pid) => res.players.find((p) => p.pid === pid).cards >= 3));
      break;
    }
    host.send({ t: 'next' });
  }
  const pod = await host.view('podium', 15000);
  assert.equal(pod.view.ranking[0].id, phones[0].pid);
  assert.match(pod.view.ranking[0].label, /3 Karten/);
  const res0 = await phones[0].ws.view('result');
  assert.ok(res0.view.earned.some((a) => a.key === 'songs:name_that_tune'));
  assert.ok(res0.view.earned.some((a) => a.key === 'songs:historian'));
  host.send({ t: 'lobby' });
  for (const ph of phones) ph.ws.close();
  host.close();
});

test('wer bin ich: one guess per hint, first correct guess wins, letters, no winner', { timeout: 90_000 }, async () => {
  const { host, phones } = await setupTable(['Rea', 'Sam', 'Tom']);
  host.send({ t: 'settings', gameId: 'whoami' });
  const settings = await host.wait((m) => m.t === 'settings' && m.gameId === 'whoami');
  const opts = settings.schema.find((f) => f.key === 'sets').options;
  const setA = opts.find((o) => o.label === 'Testfiguren A');
  const setB = opts.find((o) => o.label === 'Testfiguren B');
  assert.ok(setA && setB && opts.some((o) => !o.custom && o.count >= 10), 'built-in and custom sets');
  const play = (ph, pred, label) => ph.ws.wait((m) => m.t === 'view' && m.view?.data?.screen === 'play' && pred(m.view.data), 8000, label);
  const hostPlay = (pred, label) => host.wait((m) => m.t === 'view' && m.view?.data?.screen === 'play' && pred(m.view.data), 8000, label);

  // ---- game 1: Rea guesses wrong in round 1, right (alias) in round 2
  host.send({ t: 'start', gameId: 'whoami', settings: { figures: 1, hintTime: 60, letterTime: 1, sets: [setA.value] } });
  await host.view('intro');
  host.send({ t: 'next' });
  const h1 = (await hostPlay((d) => d.step === 1, 'hint 1')).view.data;
  assert.deepEqual(h1.hints, ['Hinweis eins']);
  assert.equal(h1.mask, null);
  assert.equal(h1.points, 4);
  assert.ok(!JSON.stringify(h1).includes('Zorro'), 'the answer is not sent to the host before the reveal');
  const [rea, sam] = phones;
  await play(rea, (d) => d.step === 1, 'rea hint 1');
  rea.ws.send({ t: 'game', a: 'guess', text: 'Zorrino Falschmann' });
  const tried = (await play(rea, (d) => d.tried, 'rea tried')).view.data;
  assert.equal(tried.mine.length, 1);
  assert.ok(!JSON.stringify(tried).includes('Testmann'), 'phones never see the answer either');
  rea.ws.send({ t: 'game', a: 'guess', text: 'Zorro' }); // second try in the same round → ignored
  const hw = (await hostPlay((d) => d.feed.length === 1, 'feed')).view.data;
  assert.equal(hw.feed[0].ok, false);
  assert.deepEqual(hw.tried, [rea.pid]);
  host.send({ t: 'next' });
  await play(rea, (d) => d.step === 2 && !d.tried, 'rea hint 2');
  rea.ws.send({ t: 'game', a: 'guess', text: 'zoro' });
  // the figure keeps running – and the answer stays secret for the others
  const after = (await hostPlay((d) => d.solved.length === 1, 'rea solved')).view.data;
  assert.equal(after.step, 2);
  assert.deepEqual(after.solved, [{ pid: rea.pid, step: 2, points: 3 + 3, order: 0 }]);
  assert.ok(!JSON.stringify(after).includes('zoro'), 'correct answers are hidden on the TV');
  const reaView = (await play(rea, (d) => d.solved, 'rea solved view')).view.data;
  assert.equal(reaView.solved.points, 6);
  rea.ws.send({ t: 'game', a: 'guess', text: 'nochmal' }); // solved players can't guess anymore
  sam.ws.send({ t: 'game', a: 'guess', text: 'Zorro Testman' });
  const two = (await hostPlay((d) => d.solved.length === 2, 'sam solved')).view.data;
  assert.equal(two.solved[1].points, 3 + 2, 'second correct answer: smaller speed bonus');
  assert.equal(two.feed.length, 3);
  // Tom never gets it: hint 3, then the letters run until the name is complete
  const tom = phones[2];
  host.send({ t: 'next' });
  await play(tom, (d) => d.step === 3, 'tom hint 3');
  host.send({ t: 'next' });
  await play(tom, (d) => d.phase === 'letters', 'tom letters');
  tom.ws.send({ t: 'game', a: 'guess', text: 'Zebra' }); // last try used → letters speed up
  const rv = (await host.view('reveal', 15000)).view.data;
  assert.equal(rv.name, 'Zorro Testmann');
  assert.deepEqual(rv.solvers.map((r) => r.pid), [rea.pid, sam.pid]);
  assert.equal(rv.winner, rea.pid);
  assert.match(rv.face, /^\/media\/faces\/[0-9a-f]+\.png$/);
  const face = await fetch(`${P}${rv.face}`);
  assert.equal(face.status, 200);
  assert.equal(face.headers.get('content-type'), 'image/png');
  const pr = (await tom.ws.view('reveal')).view.data;
  assert.equal(pr.won, false);
  assert.equal(pr.solvers, 2);
  host.send({ t: 'next' });
  const pod1 = await host.view('podium', 10000);
  assert.deepEqual(pod1.view.ranking.map((r) => r.score), [6, 5, 0]);
  assert.equal(pod1.view.ranking[0].id, rea.pid);
  assert.equal(pod1.view.noWinner, false);
  host.send({ t: 'lobby' });

  // ---- game 2: nobody gets it – hints run out, letters pop in, nobody wins
  host.send({ t: 'start', gameId: 'whoami', settings: { figures: 1, hintTime: 5, letterTime: 1, sets: [setB.value] } });
  await host.view('intro');
  host.send({ t: 'next' });
  await hostPlay((d) => d.step === 1, 'B hint 1');
  host.send({ t: 'next' });
  await hostPlay((d) => d.step === 2, 'B hint 2');
  host.send({ t: 'next' });
  const lt = (await hostPlay((d) => d.phase === 'letters', 'letters')).view.data;
  assert.deepEqual(lt.mask, ['I', null, null, ' ', 'I', null]);
  assert.equal(lt.points, 1);
  // everybody uses the last try → the remaining letters come quickly
  for (const ph of phones) ph.ws.send({ t: 'game', a: 'guess', text: 'Irgendwer' });
  const full = (await hostPlay((d) => d.phase === 'letters' && d.lettersLeft === 0, 'all letters')).view.data;
  assert.deepEqual(full.mask, [...'Ida Ix']);
  const rv2 = (await host.view('reveal', 5000)).view.data;
  assert.equal(rv2.winner, null);
  assert.equal(rv2.face, null);
  const pod2 = await host.view('podium', 15000);
  assert.equal(pod2.view.noWinner, true);
  assert.ok(pod2.view.ranking.every((r) => r.pose === 'disappointed'));
  // (game 1 left an older result view in the phone's buffer)
  const res = (await phones[0].ws.wait((m) => m.t === 'view' && m.view?.screen === 'result' && m.view.noWinner, 5000, 'no-winner result')).view;
  assert.ok(!res.earned.some((a) => a.key === 'core:first_win'));
  host.send({ t: 'lobby' });
  for (const ph of phones) ph.ws.close();
  host.close();
});

test('auth is rate limited', async () => {
  let last;
  for (let i = 0; i < 45 && last?.status !== 429; i++) last = await req('POST', `${P}/api/auth`, { body: { code: 'ZZZZZ' } });
  assert.equal(last.status, 429);
});
