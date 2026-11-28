#!/usr/bin/env node
// Dev helper: simulated players for testing without a pile of phones.
//   node scripts/bots.js <ROOMCODE> [count=3] [playerUrl=http://localhost:8080]
// Bots join, create a profile, answer every quiz question with a random guess after a
// random delay and spam a few emotes now and then. They also play (badly) Quiz Poker, Song Quiz,
// "Wer bin ich?", Lügenbaron, Preisfieber, Kritzeln, Wortverbot, Kartenraten and Dummkopf.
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
    if (game === 'bluff') return bluff(d, m.view.audience);
    if (game === 'draw') return draw(d);
    if (game === 'taboo') return taboo(d);
    if (game === 'geo') return geo(d);
    if (game === 'durak') return durak(d);
    // Schätzomat and Preisfieber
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
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const once = (key, fn, min, max) => {
    if (lastKey === key) return;
    lastKey = key;
    later(fn, min, max);
  };
  const LIES = ['Ein rostiger Löffel', 'Linkshänder', 'Gummistiefel', 'Im Jahr 1873', 'Ein Hamster namens Kurt', 'Sauerkraut', 'Grönland', 'Mit Zahnseide'];
  function bluff(d, audience) {
    if (d.screen === 'write' && !audience && !d.lie) once(`w${d.round}`, () => send({ a: 'lie', text: `${pick(LIES)} ${Math.floor(Math.random() * 99)}` }), 2000, 12000);
    if (d.screen === 'vote' && d.vote == null) {
      const opts = d.options.filter((o) => !o.mine);
      if (opts.length) once(`v${d.round}`, () => send({ a: 'vote', id: pick(opts).id }), 2000, 10000);
    }
  }
  // Kritzeln: draw a few random scribbles, guess random words
  const WORDS = ['Haus', 'Katze', 'Auto', 'Baum', 'Pizza', 'Sonne', 'Hund', 'Rakete', 'Giraffe', 'Banane'];
  function draw(d) {
    if (d.screen !== 'turn') return;
    if (d.role === 'drawer' && d.phase === 'choose' && d.choices) once(`c${d.key}`, () => send({ a: 'choose', key: pick(d.choices).key }), 1500, 4000);
    if (d.role === 'drawer' && d.phase === 'draw' && lastKey !== `d${d.key}`) {
      lastKey = `d${d.key}`;
      let g = 0;
      const iv = setInterval(() => {
        if (g++ > 12) return clearInterval(iv);
        const p = [];
        let x = 20 + Math.floor(Math.random() * 150);
        let y = 20 + Math.floor(Math.random() * 100);
        for (let i = 0; i < 8; i++) {
          x = Math.max(0, Math.min(191, x + Math.floor(Math.random() * 21) - 10));
          y = Math.max(0, Math.min(143, y + Math.floor(Math.random() * 21) - 10));
          p.push(x, y);
        }
        send({ a: 'draw', ops: [{ t: 'l', c: 1 + Math.floor(Math.random() * 15), s: pick([1, 2, 4]), g, p }] });
      }, 900);
    }
    if (d.role !== 'drawer' && d.phase === 'draw' && !d.solved && Math.random() < 0.5) {
      once(`g${d.key}-${d.feed.length}`, () => send({ a: 'guess', text: pick(WORDS) }), 3000, 9000);
    }
  }
  function taboo(d) {
    if (d.screen !== 'turn') return;
    if (d.role === 'explainer' && d.phase === 'ready') once(`r${d.key}`, () => send({ a: 'go' }), 1500, 3000);
    if (d.role === 'explainer' && d.phase === 'play' && d.card) once(`p${d.card.key}`, () => send({ a: Math.random() < 0.75 ? 'ok' : 'skip', key: d.card.key }), 3000, 8000);
    if (d.role === 'watcher' && d.phase === 'play' && d.card && Math.random() < 0.1) once(`b${d.card.key}`, () => send({ a: 'buzz', key: d.card.key }), 1000, 4000);
  }
  function geo(d) {
    if (d.screen === 'guess' && !d.pin) once(`g${d.key}`, () => send({ a: 'pin', x: 0.2 + Math.random() * 0.6, y: 0.2 + Math.random() * 0.6 }), 2000, 12000);
  }
  // Dummkopf: plays the lowest legal card; defender takes when it can't beat
  function durak(d) {
    if (d.screen !== 'table') return;
    const sig = `${d.bout}|${d.table.map((t) => `${t.a}${t.d || ''}`).join()}|${d.taking}|${d.hand.length}`;
    if (sig === lastKey) return;
    const open = d.table.map((t, i) => (!t.d ? i : -1)).filter((i) => i >= 0);
    // canTake is only offered to the defender
    if (d.canTake && open.length) {
      lastKey = sig;
      // defender
      later(() => {
        if (!d.legal.length) return send({ a: 'take' });
        const i = open[0];
        const card = d.legal.find((c) => beats(d.table[i].a, c, d.trump));
        return card ? send({ a: 'defend', i, card }) : send({ a: 'take' });
      }, 1200, 3500);
    } else if (d.canAttack && d.legal.length && (!d.table.length || Math.random() < 0.5)) {
      lastKey = sig;
      later(() => send({ a: 'attack', cards: [d.legal[0]] }), 1200, 3500);
    } else if (d.canPass) {
      lastKey = sig;
      later(() => send({ a: 'pass' }), 1500, 4000);
    }
  }
  const beats = (a, c, trump) => (c.slice(-1) === a.slice(-1) ? parseInt(c, 10) > parseInt(a, 10) : c.slice(-1) === trump);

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
