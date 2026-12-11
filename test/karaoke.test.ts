// Karaoke: pitch detection, UltraStar files, scoring, duet pairs, HTTPS certificate and a full game.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import { startServer, setupTable, schemaOf, req, hostCookie } from './helpers.ts';
import { detectPitch, hzToMidi, pitchDistance, midiToHz } from '../shared/pitch.ts';
import {
  parseUltraStar,
  pickWindow,
  splitForDuet,
  decodeText,
} from '../server/games/karaoke/ultrastar.ts';
import {
  scoreTrack,
  bestOffset,
  duetRounds,
  cleanFrames,
  TOLERANCE,
} from '../server/games/karaoke/scoring.ts';
import { selfSignedCert } from '../server/https.ts';

const RATE = 48_000;
/** A window of a voice-like tone: harmonics with a weak fundamental (the classic octave trap). */
function voice(hz: number, amps = [0.35, 1, 0.8, 0.45, 0.25], n = 2048, noise = 0.02) {
  const buf = new Float32Array(n);
  const phase = Math.random() * 6;
  for (let i = 0; i < n; i++) {
    let s = 0;
    amps.forEach((a, h) => {
      s += a * Math.sin(phase + (2 * Math.PI * hz * (h + 1) * i) / RATE);
    });
    buf[i] = 0.15 * s + noise * (Math.random() * 2 - 1);
  }
  return buf;
}

const SONG = `#TITLE:Test
#ARTIST:Tester
#BPM:150
#GAP:1000
: 0 4 0 La
: 4 4 2  la
* 8 8 4  laa
- 16
F 16 4 0 (frei)
R 20 4 0  rap
: 24 8 7  Ende
E`;

// ---------------------------------------------------------------- unit tests

test('pitch detection: sine, voices with weak fundamental, silence and noise', () => {
  for (const hz of [82, 110, 196, 262, 440, 660, 880]) {
    const pure = detectPitch(voice(hz, [1]), RATE);
    assert.ok(Math.abs(hzToMidi(pure.hz) - hzToMidi(hz)) < 0.2, `sine ${hz} → ${pure.hz}`);
    const v = detectPitch(voice(hz), RATE);
    assert.ok(
      Math.abs(hzToMidi(v.hz) - hzToMidi(hz)) < 0.3,
      `voice ${hz} → ${v.hz} (no octave error)`,
    );
    assert.ok(v.clarity > 0.8, `clear voice ${hz}: ${v.clarity}`);
  }
  assert.equal(detectPitch(new Float32Array(2048), RATE).hz, 0, 'silence');
  const noise = new Float32Array(2048).map(() => Math.random() * 2 - 1);
  const nf = detectPitch(noise, RATE);
  assert.ok(nf.hz === 0 || nf.clarity < 0.8, `noise is not a note (clarity ${nf.clarity})`);
  assert.equal(Math.round(hzToMidi(440)), 69);
  assert.ok(Math.abs(midiToHz(60) - 261.63) < 0.01);
  assert.equal(pitchDistance(72, 60), 0, 'an octave higher is right');
  assert.equal(pitchDistance(59, 60), 1);
  assert.equal(pitchDistance(66, 60), 6);
});

test('UltraStar files: notes, timing, line breaks, duets, encodings, excerpts', () => {
  const s = parseUltraStar(SONG);
  assert.deepEqual(s.errors, []);
  assert.equal(s.title, 'Test');
  assert.equal(s.parts.length, 1);
  const [l1, l2] = s.parts[0];
  // a beat lasts 60000 / (150 * 4) = 100 ms
  assert.deepEqual(
    l1.n.map((n) => [n.t, n.d, n.p, n.k, n.s]),
    [
      [1000, 400, 60, 'n', 'La'],
      [1400, 400, 62, 'n', ' la'],
      [1800, 800, 64, 'g', ' laa'],
    ],
  );
  assert.equal(l1.e, 2600);
  assert.deepEqual(
    l2.n.map((n) => n.k),
    ['f', 'r', 'n'],
  );
  const duet = parseUltraStar(
    `#TITLE:D\n#ARTIST:A\n#BPM:100\n#P1:Anna\n#P2:Ben\nP1\n: 0 2 0 a\nP2\n: 4 2 5 b\nE`,
  );
  assert.equal(duet.parts.length, 2);
  assert.deepEqual(duet.names, ['Anna', 'Ben']);
  assert.match(parseUltraStar('#TITLE:x\n: 0 1 0 a').errors.join(), /BPM/);
  // old files are Windows-1252
  assert.equal(decodeText(Buffer.from([0x23, 0x54, 0x3a, 0xe4])), '#T:ä');
  // short songs are sung completely, long ones as an excerpt of whole lines
  assert.deepEqual(pickWindow(s, 'excerpt'), { from: 1000, to: 4200 });
  const long = {
    parts: [Array.from({ length: 60 }, (_, i) => ({ t: i * 5000, e: i * 5000 + 4000, n: [] }))],
    medley: null,
  };
  const w = pickWindow(long, 'excerpt');
  assert.ok(w.to - w.from >= 70_000 && w.to - w.from <= 90_000, `excerpt ${w.from}–${w.to}`);
  assert.ok(w.from > 0);
  const [a, b] = splitForDuet(s.parts[0].concat(s.parts[0], s.parts[0]));
  assert.equal(a.length + b.length, 7, 'lines alternate, the last line is sung together');
  assert.equal(a[a.length - 1], b[b.length - 1]);
});

test('scoring: right notes in any octave, golden notes, latency calibration', () => {
  const lines = parseUltraStar(SONG).parts[0];
  const sing = (shift: number, delay = 0, skip = () => false) => {
    const f: number[] = [];
    for (const l of lines)
      for (const n of l.n)
        for (let t = n.t; t < n.t + n.d; t += 25)
          if (!skip()) f.push(t + delay, (n.p + shift) * 10);
    return f;
  };
  const tol = TOLERANCE.medium;
  assert.equal(scoreTrack(lines, sing(0), tol).total, 10_000, 'perfect');
  assert.equal(scoreTrack(lines, sing(12), tol).total, 10_000, 'an octave higher counts');
  assert.ok(scoreTrack(lines, sing(3), tol).total < 1_500, 'three semitones off');
  assert.equal(scoreTrack(lines, [], tol).total, 0, 'silence');
  assert.ok(scoreTrack(lines, sing(1.5), TOLERANCE.easy).total > 9_000, 'easy forgives more');
  assert.ok(scoreTrack(lines, sing(1.5), tol).total < 1_500);
  // 250 ms late (Bluetooth speaker): calibration finds it
  const late = sing(0, 250);
  assert.ok(
    scoreTrack(lines, late, tol).total < 8_500,
    'late singing loses points without calibration',
  );
  const o = bestOffset(lines, late, tol);
  assert.ok(Math.abs(o - 250) <= 40, `offset ${o}`);
  assert.ok(scoreTrack(lines, late, tol, o).total > 9_000);
  assert.equal(bestOffset(lines, [], tol), 0);
  // live: only finished lines
  const live = scoreTrack(lines, sing(0), tol, 0, 2_700);
  assert.deepEqual(
    live.lines.map((x) => x != null),
    [true, false],
  );
  // junk from a phone is dropped
  assert.deepEqual(
    cleanFrames([10, 600, 5, 600, 20, 'x', 30, 5000, 40, 650], 0, 100),
    [10, 600, 30, 0, 40, 650],
  );
  assert.deepEqual(cleanFrames('nope', 0, 100), []);
});

test('duet pairs rotate, odd players sit out in turn', () => {
  for (let n = 2; n <= 8; n++) {
    const pids = Array.from({ length: n }, (_, i) => `p${i}`);
    const rounds = duetRounds(pids, n % 2 ? n : n - 1);
    const met = new Set<string>();
    const sat = new Map<string, number>();
    for (const r of rounds) {
      const inRound = r.pairs.flat();
      assert.equal(new Set(inRound).size, inRound.length, 'nobody twice in a round');
      assert.equal(inRound.length + (r.sitOut ? 1 : 0), n);
      for (const [a, b] of r.pairs) met.add([a, b].sort().join());
      if (r.sitOut) sat.set(r.sitOut, (sat.get(r.sitOut) || 0) + 1);
    }
    assert.equal(met.size, (n * (n - 1)) / 2, `${n} players: everybody sings with everybody`);
    if (n % 2)
      assert.ok(
        [...sat.values()].every((c) => c === 1) && sat.size === n,
        'everyone sits out once',
      );
  }
});

test('self-signed certificate works for an HTTPS server', async () => {
  const { key, cert } = selfSignedCert(['localhost'], ['127.0.0.1']);
  const x = new crypto.X509Certificate(cert);
  assert.match(x.subjectAltName || '', /DNS:localhost/);
  assert.match(x.subjectAltName || '', /IP Address:127\.0\.0\.1/);
  assert.ok(x.verify(x.publicKey), 'signature');
  const server = https.createServer({ key, cert }, (_q, r) => r.end('ok'));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  const body = await new Promise<string>((resolve, reject) => {
    https
      .get({ host: '127.0.0.1', port, ca: cert, servername: 'localhost' }, (res) => {
        let s = '';
        res.on('data', (d) => {
          s += d;
        });
        res.on('end', () => resolve(s));
      })
      .on('error', reject);
  });
  assert.equal(body, 'ok', 'trusted with the cert as CA');
  server.close();
});

// ---------------------------------------------------------------- a full game

let srv;
before(async () => {
  srv = await startServer({
    prepare(tmp) {
      const dir = path.join(tmp, 'content', 'karaoke', 'test');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'song.txt'), SONG.replace('#GAP', '#MP3:song.wav\n#GAP'));
      // one second of silence as WAV
      const data = Buffer.alloc(8000 * 2);
      const head = Buffer.alloc(44);
      head.write('RIFF', 0);
      head.writeUInt32LE(36 + data.length, 4);
      head.write('WAVE', 8);
      head.write('fmt ', 12);
      head.writeUInt32LE(16, 16);
      head.writeUInt16LE(1, 20);
      head.writeUInt16LE(1, 22);
      head.writeUInt32LE(8000, 24);
      head.writeUInt32LE(16000, 28);
      head.writeUInt16LE(2, 32);
      head.writeUInt16LE(16, 34);
      head.write('data', 36);
      head.writeUInt32LE(data.length, 40);
      fs.writeFileSync(path.join(dir, 'song.wav'), Buffer.concat([head, data]));
    },
  });
});
after(() => srv?.stop());

/** Pitch frames for lines, `shift` semitones off. */
function frames(lines, shift: number) {
  const f: number[] = [];
  for (const l of lines)
    for (const n of l.n)
      for (let t = n.t; t < n.t + n.d; t += 25) f.push(t, Math.round((n.p + shift) * 10));
  return f;
}
function sendFrames(ws, f: number[]) {
  for (let i = 0; i < f.length; i += 300)
    ws.send({ t: 'game', a: 'pitch', f: f.slice(i, i + 300) });
}

test(
  'karaoke: solo stage – mic check, singing, live lines, stars, points',
  { timeout: 60_000 },
  async () => {
    const { host, phones, by } = await setupTable(srv, ['Sia', 'Bo']);
    const schema = await schemaOf(host, 'karaoke');
    const sets = schema.find((f) => f.key === 'sets');
    const testSet = sets.options.find((o) => o.label === 'Test');
    assert.ok(testSet, 'custom song folder is a list');
    assert.ok(
      sets.options.some((o) => o.label === 'Kinderlieder (Demo)'),
      'demo songs',
    );
    assert.ok(
      schema.some((f) => f.key === 'mic' && f.warn),
      'warns without HTTPS',
    );
    host.send({
      t: 'start',
      gameId: 'karaoke',
      settings: {
        mode: 'stage',
        judge: 'both',
        difficulty: 'medium',
        length: 'full',
        rounds: 1,
        vocals: 80,
        sets: [testSet.value],
      },
    });
    await host.game('intro');
    host.send({ t: 'next' });
    const results = new Map<string, number>();
    for (let turn = 0; turn < 2; turn++) {
      const ready = await host.game('ready', (d) => d.turn === turn + 1);
      const singer = by(ready.singers[0].pid);
      const other = phones.find((p) => p !== singer)!;
      await other.ws.game('ready', (d) => d.role === 'wait');
      singer.ws.send({ t: 'game', a: 'ready', mic: true });
      const sing = await singer.ws.game('sing', (d) => d.role === 'singer', 8000);
      assert.equal(sing.song.title, 'Test');
      assert.equal(sing.mic, true);
      const tv = await host.game('sing');
      if (turn === 0) {
        assert.match(tv.song.audio, /^\/media\/karaoke\/\w+$/);
        // the audio is for host screens only (a VIP's host login)
        const { cookie } = await hostCookie(srv);
        const r = await fetch(`${srv.P}${tv.song.audio}`, {
          headers: { Range: 'bytes=0-3', Cookie: cookie },
        });
        assert.equal(r.status, 206);
        assert.equal(await r.text(), 'RIFF');
        assert.equal((await req('GET', `${srv.P}${tv.song.audio}`)).status, 401, 'not for phones');
      }
      // first singer: perfect (an octave up), second: a tritone off
      sendFrames(singer.ws, frames(sing.lines, turn === 0 ? 12 : 6));
      const pitch = await host.event((e) => e.e === 'pitch' && e.pid === singer.pid);
      assert.ok(pitch.f.length > 0, 'TV gets the pitch line');
      // live feedback per finished line
      const line = await singer.ws.event((e) => e.e === 'line', 8000, 'line rating');
      assert.equal(line.rating, turn === 0 ? 'perfect' : 'meh');
      host.send({ t: 'next' });
      const rate = await other.ws.game('rate', (d) => d.role === 'rater');
      assert.equal(rate.weight, 1);
      const waiting = await singer.ws.game('rate', (d) => d.role === 'wait');
      assert.ok(waiting);
      other.ws.send({ t: 'game', a: 'rate', stars: turn === 0 ? 5 : 2 });
      singer.ws.send({ t: 'game', a: 'rate', stars: 5 });
      const res = await host.game('result', () => true, 6000);
      const r = res.results[0];
      assert.equal(r.stars, turn === 0 ? 5 : 2, 'singers cannot rate themselves');
      if (turn === 0) assert.ok(r.pitch >= 9_500, `perfect pitch ${r.pitch}`);
      else assert.ok(r.pitch < 2_000, `off pitch ${r.pitch}`);
      assert.equal(r.points, Math.round((r.pitch + (r.stars / 5) * 10_000) / 2));
      results.set(singer.pid, r.points);
      host.send({ t: 'next' });
    }
    const podium = await host.wait(
      (m) => m.t === 'view' && m.view?.screen === 'podium',
      8000,
      'podium',
    );
    assert.ok(podium);
    const best = [...results].sort((a, b) => b[1] - a[1])[0][0];
    const det = (await req('GET', `${srv.P}/api/profile/details`, { cookie: by(best).cookie }))
      .json;
    assert.ok(
      det.achievements.find((a) => a.key === 'karaoke:superstar')?.unlocked,
      'superstar for > 9000',
    );
    for (const ph of phones) ph.ws.close();
    host.close();
  },
);

test(
  'karaoke: duet with three – pairs, jury chair counts double, harmony',
  { timeout: 60_000 },
  async () => {
    const { host, phones, by } = await setupTable(srv, ['D1', 'D2', 'D3']);
    const schema = await schemaOf(host, 'karaoke');
    const testSet = schema
      .find((f) => f.key === 'sets')
      .options.find((o) => o.label === 'Test').value;
    host.send({
      t: 'start',
      gameId: 'karaoke',
      settings: {
        mode: 'duet',
        judge: 'both',
        difficulty: 'easy',
        length: 'full',
        rounds: 1,
        vocals: 80,
        sets: [testSet],
      },
    });
    await host.game('intro');
    host.send({ t: 'next' });
    const ready = await host.game('ready');
    assert.equal(ready.singers.length, 2);
    assert.deepEqual(ready.singers.map((x) => x.part).sort(), [0, 1]);
    assert.ok(ready.sitOut && !ready.singers.some((x) => x.pid === ready.sitOut));
    const chair = by(ready.sitOut);
    assert.equal((await chair.ws.game('ready', (d) => d.role === 'wait')).sitOut, true);
    const duo = ready.singers.map((x) => by(x.pid));
    for (const p of duo) p.ws.send({ t: 'game', a: 'ready', mic: true });
    const views = await Promise.all(
      duo.map((p) => p.ws.game('sing', (d) => d.role === 'singer', 8000)),
    );
    // a solo song split into alternating lines
    assert.ok(views.every((v) => v.lines.length >= 1));
    for (const [i, p] of duo.entries()) sendFrames(p.ws, frames(views[i].lines, 0));
    await new Promise((r) => setTimeout(r, 300));
    host.send({ t: 'next' });
    const rate = await chair.ws.game('rate', (d) => d.role === 'rater');
    assert.equal(rate.weight, 2, 'jury chair counts double');
    chair.ws.send({ t: 'game', a: 'rate', stars: 4 });
    const res = await host.game('result', () => true, 6000);
    assert.equal(res.results.length, 2);
    assert.equal(res.results[0].points, res.results[1].points, 'partners share their points');
    assert.equal(res.results[0].stars, 4);
    assert.ok(res.results.every((r) => r.pitch >= 9_000));
    host.send({ t: 'abort' });
    for (const ph of phones) ph.ws.close();
    host.close();
  },
);
