/**
 * Bot players – used by the dev script (scripts/bots.js, real websockets) and by the demo mode
 * (server/demo.js, in-process). Bots play every game, badly but plausibly: random estimates,
 * random pins, made-up lies, scribbles, the lowest legal card …
 *
 * createBotBrain({ send, speed }) → { onMessage(msg), stop() }
 *   send(msg)  sends a game message ({ a: … }) for this bot
 *   speed      delay factor (0.3 = three times faster than a human-ish pace)
 * onMessage gets the messages the room sends to a phone ({ t: 'view', view }).
 */
const FAMOUS = ['Helene Fischer', 'Albert Einstein', 'Homer Simpson', 'Angela Merkel', 'Elvis', 'Napoleon', 'Pippi Langstrumpf', 'Bud Spencer', 'Heidi Klum', 'Michael Jordan', 'Kleopatra', 'Mario'];
const LIES = ['Ein rostiger Löffel', 'Linkshänder', 'Gummistiefel', 'Im Jahr 1873', 'Ein Hamster namens Kurt', 'Sauerkraut', 'Grönland', 'Mit Zahnseide'];
const PUNCHLINES = ['Ein nasser Socken', 'Mein Steuerberater', 'Zu viel Senf', 'Ein Hamster mit Krawatte', 'Omas Geheimrezept', 'Ein singender Kühlschrank', 'Dreißig Gartenzwerge', 'Linkshändige Pinguine'];
const WORDS = ['Haus', 'Katze', 'Auto', 'Baum', 'Pizza', 'Sonne', 'Hund', 'Rakete', 'Giraffe', 'Banane'];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const beats = (a, c, trump) => (c.slice(-1) === a.slice(-1) ? parseInt(c, 10) > parseInt(a, 10) : c.slice(-1) === trump);

export function createBotBrain({ send, speed = 1 }) {
  const timers = new Set();
  let stopped = false;
  let lastKey = null;

  const later = (fn, min = 800, max = 4000) => {
    const h = setTimeout(() => {
      timers.delete(h);
      if (!stopped) fn();
    }, (min + Math.random() * (max - min)) * speed);
    timers.add(h);
  };
  const every = (fn, ms) => {
    const h = setInterval(() => {
      if (stopped || fn() === false) {
        clearInterval(h);
        timers.delete(h);
      }
    }, ms * speed);
    timers.add(h);
  };
  const once = (key, fn, min, max) => {
    if (lastKey === key) return;
    lastKey = key;
    later(fn, min, max);
  };

  // ------------------------------------------------------------------ games

  function estimate(d) {
    // Schätzomat and Preisfieber
    if (d.screen === 'question' && !d.submitted) {
      const guess = Math.round(10 ** (Math.random() * 4)) * (Math.random() < 0.1 ? 10 : 1);
      once(`${d.key}${d.endsAt}`, () => send({ a: 'answer', value: guess }), 1000, 7000);
    }
  }

  function poker(d) {
    if (d.screen === 'guess' && d.guess == null) once(d.key, () => send({ a: 'guess', value: Math.round(10 ** (Math.random() * 4)) }));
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
    if (d.screen === 'place' && !d.placed) once(d.key, () => send({ a: 'place', slot: Math.floor(Math.random() * ((d.timeline?.length || 0) + 1)) }), 2000, 9000);
    if (d.screen === 'year' && d.guess == null) once(d.key, () => send({ a: 'year', value: 1960 + Math.floor(Math.random() * 64) }), 2000, 9000);
  }

  // "Wer bin ich?": bots don't know the answer, they just throw in a famous name now and then
  function whoami(d) {
    if (d.screen === 'play' && !d.tried && lastKey !== `${d.key}-${d.step}`) {
      lastKey = `${d.key}-${d.step}`;
      if (Math.random() < 0.45) later(() => send({ a: 'guess', text: pick(FAMOUS) }), 1500, 9000);
    }
  }

  function bluff(d, audience) {
    if (d.screen === 'write' && !audience && !d.lie) once(`w${d.round}`, () => send({ a: 'lie', text: `${pick(LIES)} ${Math.floor(Math.random() * 99)}` }), 2000, 12000);
    if (d.screen === 'vote' && d.vote == null) {
      const opts = d.options.filter((o) => !o.mine);
      if (opts.length) once(`v${d.round}`, () => send({ a: 'vote', id: pick(opts).id }), 2000, 10000);
    }
  }

  // Kritzeln: draw a few random scribbles, guess random words
  function draw(d) {
    if (d.screen !== 'turn') return;
    if (d.role === 'drawer' && d.phase === 'choose' && d.choices) once(`c${d.key}`, () => send({ a: 'choose', key: pick(d.choices).key }), 1500, 4000);
    if (d.role === 'drawer' && d.phase === 'draw' && lastKey !== `d${d.key}`) {
      lastKey = `d${d.key}`;
      let g = 0;
      every(() => {
        if (g++ > 12) return false;
        const p = [];
        let x = 20 + Math.floor(Math.random() * 150);
        let y = 20 + Math.floor(Math.random() * 100);
        for (let i = 0; i < 8; i++) {
          x = Math.max(0, Math.min(191, x + Math.floor(Math.random() * 21) - 10));
          y = Math.max(0, Math.min(143, y + Math.floor(Math.random() * 21) - 10));
          p.push(x, y);
        }
        send({ a: 'draw', ops: [{ t: 'l', c: 1 + Math.floor(Math.random() * 15), s: pick([1, 2, 4]), g, p }] });
        return true;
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

  // Dummkopf: plays the lowest legal card; the defender takes when it can't beat
  function durak(d) {
    if (d.screen !== 'table') return;
    const sig = `${d.bout}|${d.table.map((t) => `${t.a}${t.d || ''}`).join()}|${d.taking}|${d.hand.length}`;
    if (sig === lastKey) return;
    const open = d.table.map((t, i) => (!t.d ? i : -1)).filter((i) => i >= 0);
    // canTake is only offered to the defender
    if (d.canTake && open.length) {
      lastKey = sig;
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

  // Pointen Duell: random punchlines, random votes
  function quip(d, audience) {
    if (d.screen === 'write' && d.current && !audience) once(`q${d.round}-${d.current.i}`, () => send({ a: 'answer', i: d.current.i, text: pick(PUNCHLINES) }), 2000, 8000);
    if (d.screen === 'vote' && d.canVote && d.vote == null) {
      const opts = d.options.filter((o, i) => o.text && !o.censored && i !== d.mine);
      if (opts.length) once(d.key, () => send({ a: 'vote', id: pick(opts).id }), 1500, 6000);
    }
  }

  const GAMES = { poker, songs, whoami, draw, taboo, geo, durak };

  return {
    onMessage(m) {
      if (stopped || m.t !== 'view' || m.view?.screen !== 'game') return;
      const d = m.view.data;
      if (m.view.game === 'bluff') bluff(d, m.view.audience);
      else if (m.view.game === 'quip') quip(d, m.view.audience);
      else (GAMES[m.view.game] || estimate)(d);
    },
    stop() {
      stopped = true;
      for (const h of timers) {
        clearTimeout(h);
        clearInterval(h);
      }
      timers.clear();
    },
  };
}
