#!/usr/bin/env node
// Dev helper: simulated players for testing without a pile of phones.
//   node scripts/bots.js <ROOMCODE> [count=3] [playerUrl=http://localhost:8080]
// Bots join, create a profile, answer every quiz question with a random guess after a
// random delay and spam a few emotes now and then.
import WebSocket from 'ws';

const [code, countArg = '3', base = 'http://localhost:8080'] = process.argv.slice(2);
if (!code) {
  console.error('Usage: node scripts/bots.js <ROOMCODE> [count] [playerUrl]');
  process.exit(1);
}
const NAMES = ['Bärbel', 'Kalle', 'Uschi', 'Detlef', 'Gertrud', 'Horst', 'Moni', 'Jürgen', 'Heike', 'Ralf'];
const COLORS = ['#ff4f9a', '#ffd23f', '#3ee0d0', '#6fdc4a', '#4a8cff', '#ff9a3c', '#b36bff'];

async function bot(i) {
  const auth = await fetch(`${base}/api/auth`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
  if (!auth.ok) throw new Error(`auth failed: ${auth.status}`);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const me = await (await fetch(`${base}/api/me`, { headers: { Cookie: cookie } })).json();
  const name = `${NAMES[i % NAMES.length]}${i >= NAMES.length ? i : ''}-${Math.floor(Math.random() * 90 + 10)}`;
  const res = await fetch(`${base}/api/profiles`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ name, color: COLORS[i % COLORS.length] }),
  });
  if (!res.ok) throw new Error(`profile failed: ${res.status}`);
  const emotes = me.emotes || [];
  const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws`, { headers: { Cookie: cookie } });
  let lastKey = null;
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t !== 'view' || m.view?.screen !== 'game') return;
    const d = m.view.data;
    const game = m.view.game;
    if (game === 'poker') return poker(d);
    if (game === 'songs') return songs(d);
    if (game === 'whoami') return whoami(d);
    if (d.screen === 'question' && !d.submitted && `${d.key}${d.endsAt}` !== lastKey) {
      lastKey = `${d.key}${d.endsAt}`;
      const delay = 1000 + Math.random() * 6000;
      const guess = Math.round(10 ** (Math.random() * 4)) * (Math.random() < 0.1 ? 10 : 1);
      setTimeout(() => ws.send(JSON.stringify({ t: 'game', a: 'answer', value: guess })), delay);
    }
  });
  const later = (fn, min = 800, max = 4000) => setTimeout(fn, min + Math.random() * (max - min));
  const send = (o) => ws.send(JSON.stringify({ t: 'game', ...o }));
  function poker(d) {
    if (d.screen === 'guess' && d.guess == null && lastKey !== d.key) {
      lastKey = d.key;
      later(() => send({ a: 'guess', value: Math.round(10 ** (Math.random() * 4)) }));
    }
    if (d.screen === 'bet' && d.myTurn && d.options && lastKey !== d.seq) {
      lastKey = d.seq;
      const o = d.options;
      const r = Math.random();
      later(() => {
        if (r < 0.12 && !o.canCheck) send({ a: 'act', action: 'fold' });
        else if (r < 0.25 && o.canRaise) send({ a: 'act', action: 'raise', amount: o.minTarget });
        else if (r < 0.28) send({ a: 'act', action: 'allin' });
        else send({ a: 'act', action: o.canCheck ? 'check' : 'call' });
      });
    }
  }
  function songs(d) {
    if (d.screen === 'place' && !d.placed && lastKey !== d.key) {
      lastKey = d.key;
      later(() => send({ a: 'place', slot: Math.floor(Math.random() * ((d.timeline?.length || 0) + 1)) }), 2000, 9000);
    }
    if (d.screen === 'year' && d.guess == null && lastKey !== d.key) {
      lastKey = d.key;
      later(() => send({ a: 'year', value: 1960 + Math.floor(Math.random() * 64) }), 2000, 9000);
    }
  }
  // "Wer bin ich?": bots don't know the answer, they just throw in a famous name now and then
  const FAMOUS = ['Helene Fischer', 'Albert Einstein', 'Homer Simpson', 'Angela Merkel', 'Elvis', 'Napoleon', 'Pippi Langstrumpf', 'Bud Spencer', 'Heidi Klum', 'Michael Jordan', 'Kleopatra', 'Mario'];
  function whoami(d) {
    if (d.screen === 'play' && !d.tried && lastKey !== `${d.key}-${d.step}`) {
      lastKey = `${d.key}-${d.step}`;
      if (Math.random() < 0.45) later(() => send({ a: 'guess', text: FAMOUS[Math.floor(Math.random() * FAMOUS.length)] }), 1500, 9000);
    }
  }
  setInterval(() => {
    if (Math.random() < 0.3 && emotes.length) {
      const e = emotes[Math.floor(Math.random() * emotes.length)];
      for (let k = 0; k < 1 + Math.random() * 4; k++) setTimeout(() => ws.send(JSON.stringify({ t: 'emote', id: e.id })), k * 150);
    }
  }, 2500);
  ws.on('open', () => console.log(`[bot] ${name} ist beigetreten`));
  ws.on('close', (c) => console.log(`[bot] ${name} getrennt (${c})`));
}

const n = Number(countArg);
for (let i = 0; i < n; i++) bot(i).catch((e) => console.error(`[bot ${i}]`, e.message));
