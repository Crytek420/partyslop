import { h, clear } from '/js/common/dom.js';
import { chipStack } from '/js/common/pixel.js';

const CSS = '/games/poker/poker.css';
if (!document.querySelector(`link[href="${CSS}"]`)) document.head.append(h('link', { rel: 'stylesheet', href: CSS }));

export function mount(root, api) {
  let sub = null;
  return {
    update(data) {
      if (sub && sub.key === data.key) {
        sub.update(data);
        return;
      }
      sub?.destroy?.();
      clear(root);
      root.className = 'screen poker';
      sub = { key: data.key, ...(data.screen === 'intro' ? intro(root, data, api) : table(root, data, api)) };
      sub.update?.(data);
    },
    onEvent(e) {
      sub?.onEvent?.(e);
    },
    destroy() {
      sub?.destroy?.();
      api.audio.setIntensity(0);
    },
  };
}

// --------------------------------------------------------------------- intro

function intro(root, data, api) {
  const { t, emojiImg, audio, fmt } = api;
  audio.playMusic('casino');
  const bar = h('div.intro-bar-fill');
  root.append(h('div.pk-intro',
    h('div.pk-logo', emojiImg('🃏', 72), h('h1', t('poker.name'))),
    h('div.tagline', t('poker.tagline')),
    h('div.panel.rules',
      h('h2', t('poker.intro.title')),
      h('ol', [1, 2, 3, 4].map((n, i) => h('li.slide-up', { style: { animationDelay: `${i * 0.7}s` } }, t(`poker.intro.rule${n}`))))),
    h('div.chip.info', t('poker.intro.info', { chips: fmt(data.s.startChips), sb: fmt(Math.floor(data.s.bigBlind / 2)), bb: fmt(data.s.bigBlind), hands: data.s.maxHands })),
    h('div.intro-bar', bar)));
  const total = data.endsAt - api.serverNow();
  let raf;
  const loop = () => {
    const left = Math.max(0, data.endsAt - api.serverNow());
    bar.style.width = `${100 - (left / total) * 100}%`;
    if (left > 0) raf = requestAnimationFrame(loop);
  };
  loop();
  return { destroy: () => cancelAnimationFrame(raf) };
}

// --------------------------------------------------------------------- table

function seatPos(i, n) {
  // seats around an ellipse, starting at the bottom centre, clockwise
  const a = Math.PI / 2 + (i / n) * Math.PI * 2;
  return { x: Math.cos(a), y: Math.sin(a) };
}

function table(root, first, api) {
  const { t, fmt, audio, faceEl, emojiImg } = api;
  const n = first.seats.length;

  const handEl = h('div.chip.round');
  const blindsEl = h('div.chip');
  const nextBlindsEl = h('div.muted.pk-next');
  const qText = h('div.pk-q-text');
  const qSet = h('div.chip.set');
  const qUnit = h('div.pk-q-unit');
  const felt = h('div.pk-felt');
  const tableEl = h('div.pk-table', felt);
  const status = h('div.pk-status');
  const statusBar = h('div.pk-status-fill');
  root.append(
    h('div.pk-header', handEl, blindsEl, nextBlindsEl),
    h('div.panel.pk-question', h('div.row', qSet, qUnit), qText),
    tableEl,
    h('div.pk-status-row', status, h('div.pk-status-bar', statusBar)));

  // --- community "cards": hint 1, hint 2, answer
  const cards = [0, 1, 2].map((i) => {
    const title = h('div.pk-card-title', i < 2 ? t('poker.hint', { n: i + 1 }) : t('poker.answer'));
    const body = h('div.pk-card-body');
    const el = h('div.pk-card.down', h('div.pk-card-back'), h('div.pk-card-front', title, body));
    return { el, body, up: false };
  });
  const potNum = h('div.pk-pot-num');
  const potChips = h('div.pk-pot-chips');
  const centre = h('div.pk-centre', h('div.pk-cards', cards.map((c) => c.el)), h('div.pk-pot', potChips, h('div', h('div.pk-pot-label', t('poker.pot')), potNum)));
  felt.append(centre);
  const banner = h('div.pk-banner.hidden');
  tableEl.append(banner);

  // --- seats
  const seats = first.seats.map((s, i) => {
    const p = api.player(s.pid);
    const pos = seatPos(i, n);
    const face = faceEl(p, 64);
    const name = h('div.pk-name', p.name);
    const chips = h('div.pk-chips');
    const tags = h('div.pk-tags');
    const guess = h('div.pk-guess.hidden');
    const timer = h('div.pk-timer', h('div'));
    const bubble = h('div.pk-bubble.hidden');
    const el = h('div.pk-seat', { style: { left: `${50 + pos.x * 46}%`, top: `${50 + pos.y * 41}%` } },
      h('div.pk-face', face, tags), name, chips, guess, timer, bubble);
    const betEl = h('div.pk-bet', { style: { left: `${50 + pos.x * 29}%`, top: `${50 + pos.y * 24}%` } });
    tableEl.append(betEl, el);
    return { pid: s.pid, el, chips, tags, guess, timer, bubble, betEl, face, lastBet: 0 };
  });

  let data = first;
  let raf = null;
  let lastLogKey = null;
  let lastPhase = null;
  let lastHand = null;
  let bubbleTimers = new Map();

  function showBubble(seat, text, cls = '') {
    seat.bubble.textContent = text;
    seat.bubble.className = `pk-bubble pop-in ${cls}`;
    clearTimeout(bubbleTimers.get(seat.pid));
    bubbleTimers.set(seat.pid, setTimeout(() => seat.bubble.classList.add('hidden'), 2600));
  }

  function showBanner(text, cls = '') {
    banner.textContent = text;
    banner.className = `pk-banner pop-in ${cls}`;
  }

  function render(d) {
    const newHand = d.hand !== lastHand;
    handEl.textContent = t('poker.hand', { n: d.hand, total: d.maxHands });
    blindsEl.textContent = t('poker.blinds', { sb: fmt(d.sb), bb: fmt(d.bb) });
    nextBlindsEl.textContent = d.nextBlindsIn == null ? '' : d.nextBlindsIn <= 1 ? t('poker.nextBlindsOne') : t('poker.nextBlinds', { n: d.nextBlindsIn });
    qText.textContent = d.question.text;
    clear(qSet).append(emojiImg(d.question.set.icon, 24), d.question.set.title);
    qUnit.textContent = d.question.unit ? t('quiz.answerIn', { unit: d.question.unit }) : '';

    // cards
    const texts = [d.hints[0], d.hints[1], d.answer != null ? `${fmt(d.answer)}${d.question.unit ? ` ${d.question.unit}` : ''}` : null];
    cards.forEach((c, i) => {
      const up = texts[i] != null;
      if (newHand) {
        c.up = false;
        c.el.className = 'pk-card down';
      }
      if (up && !c.up) {
        c.body.textContent = texts[i];
        c.el.className = `pk-card up flip${i === 2 ? ' answer' : ''}`;
        if (!newHand) audio.flip();
      }
      c.up = up;
    });

    // pot
    potNum.textContent = fmt(d.pot);
    clear(potChips).append(chipStack(d.pot, 4, d.bb));

    // seats
    const winners = new Set(Object.keys(d.result?.won || {}));
    for (const [i, s] of d.seats.entries()) {
      const seat = seats[i];
      seat.chips.textContent = s.out ? t('poker.tags.out') : `${fmt(s.chips)}`;
      clear(seat.tags);
      if (s.dealer) seat.tags.append(h('span.pk-tag.d', 'D'));
      if (s.sb && !s.out) seat.tags.append(h('span.pk-tag.sb', 'SB'));
      if (s.bb && !s.out) seat.tags.append(h('span.pk-tag.bb', 'BB'));
      if (s.allIn && !s.folded && !s.bet && !s.out) seat.tags.append(h('span.pk-tag.allin', t('poker.tags.allin')));
      if (d.phase === 'guess' && s.inHand) seat.tags.append(h(`span.pk-tag.${s.guessed ? 'ok' : 'wait'}`, s.guessed ? '✔' : '…'));
      seat.el.classList.toggle('folded', s.folded || !s.inHand);
      seat.el.classList.toggle('out', s.out);
      seat.el.classList.toggle('allin', s.allIn && !s.folded);
      seat.el.classList.toggle('turn', s.turn);
      seat.el.classList.toggle('winner', winners.has(s.pid));
      // bet in front of the seat
      clear(seat.betEl);
      if (s.bet > 0) seat.betEl.append(chipStack(s.bet, 3, d.bb), h('span', fmt(s.bet)));
      if (s.allIn && !s.folded && s.bet > 0) seat.betEl.append(h('span.pk-allin-tag', t('poker.tags.allin')));
      // guess card at showdown
      if (s.guess != null) {
        seat.guess.textContent = `${fmt(s.guess)}`;
        seat.guess.className = `pk-guess pop-in${winners.has(s.pid) ? ' best' : ''}`;
      } else seat.guess.className = 'pk-guess hidden';
      if (winners.has(s.pid) && d.result && !seat.wonShown) {
        seat.wonShown = true;
        showBubble(seat, `+${fmt(d.result.won[s.pid])}`, 'won');
      }
      if (newHand) seat.wonShown = false;
    }

    // action log bubble
    const logKey = d.log ? `${d.hand}-${d.log.pid}-${d.log.action}-${d.log.amount}` : null;
    if (d.log && logKey !== lastLogKey) {
      const seat = seats.find((x) => x.pid === d.log.pid);
      const a = d.log.action;
      const text = a === 'raise' ? t('poker.actions.raise', { n: fmt(d.log.amount) }) : t(`poker.actions.${a}`);
      showBubble(seat, text, a);
    }
    lastLogKey = logKey;

    // status line & banner
    banner.className = 'pk-banner hidden';
    if (d.phase === 'guess') {
      const guessed = d.seats.filter((s) => s.inHand && s.guessed).length;
      const total = d.seats.filter((s) => s.inHand).length;
      status.textContent = `${t('poker.guessPhase')} ${t('poker.guessed', { n: guessed, total })}`;
    } else if (d.phase === 'bet' && d.turn) {
      status.textContent = t('poker.turn', { name: api.player(d.turn.pid).name });
    } else if (d.phase === 'runout') {
      status.textContent = t('poker.runout');
      showBanner(t('poker.runout'), 'runout');
    } else if (d.phase === 'showdown') {
      const won = Object.keys(d.result.won);
      status.textContent = won.length > 1 ? t('poker.split') : t('poker.wins', { name: api.player(won[0]).name, n: fmt(d.result.won[won[0]]) });
      showBanner(t('poker.showdown'));
    } else if (d.phase === 'win') {
      const pid = Object.keys(d.result.won)[0];
      status.textContent = t('poker.noShowdown', { name: api.player(pid).name });
    } else status.textContent = '';

    // music & sounds on phase changes
    if (d.phase !== lastPhase || newHand) {
      if (d.phase === 'guess') {
        audio.setIntensity(0);
        audio.playMusic('tension');
      } else if (d.phase === 'bet' || d.phase === 'reveal') {
        audio.setIntensity(0);
        audio.playMusic('casino');
      } else if (d.phase === 'showdown') {
        audio.stopMusic();
        audio.drumroll(1.2);
        setTimeout(() => audio.fanfare(), 1300);
      } else if (d.phase === 'win') {
        audio.stopMusic();
        audio.coin();
        audio.chips(6);
      } else if (d.phase === 'runout') {
        audio.stopMusic();
        audio.alarm();
      }
    }
    lastPhase = d.phase;
    lastHand = d.hand;
  }

  function loop() {
    const d = data;
    let frac = null;
    if (d.phase === 'guess' && d.guessEndsAt) {
      const left = d.guessEndsAt - api.serverNow();
      const totalMs = Math.max(1, d.guessEndsAt - (d._start ??= api.serverNow()));
      frac = Math.max(0, left / totalMs);
      audio.setIntensity(1 - frac);
    } else if (d.phase === 'bet' && d.turn) {
      const left = d.turn.endsAt - api.serverNow();
      const totalMs = Math.max(1, d.turn.endsAt - (d._start ??= api.serverNow()));
      frac = Math.max(0, left / totalMs);
      for (const seat of seats) {
        const bar = seat.timer.firstChild;
        if (seat.pid === d.turn.pid) {
          bar.style.width = `${frac * 100}%`;
          bar.style.background = frac < 0.25 ? 'var(--red)' : frac < 0.5 ? 'var(--yellow)' : 'var(--green)';
        } else bar.style.width = '0';
      }
    }
    if (frac === null) {
      statusBar.style.width = '0';
      for (const seat of seats) seat.timer.firstChild.style.width = '0';
    } else {
      statusBar.style.width = `${frac * 100}%`;
    }
    raf = requestAnimationFrame(loop);
  }
  loop();

  return {
    update(d) {
      // keep the timer start of the same turn
      if (data && d.turn && data.turn && d.turn.endsAt === data.turn.endsAt) d._start = data._start;
      if (data && d.guessEndsAt && d.guessEndsAt === data.guessEndsAt) d._start = data._start;
      data = d;
      render(d);
    },
    onEvent(e) {
      if (e.e === 'guessed') audio.submit();
      else if (e.e === 'action') {
        if (e.action === 'fold') audio.whoosh();
        else if (e.action === 'check') audio.knock();
        else if (e.action === 'allin') {
          audio.alarm();
          audio.chips(8);
        } else audio.chips(e.action === 'raise' ? 5 : 3);
      } else if (e.e === 'busted') {
        audio.sad();
        showBanner(t('poker.busted', { name: api.player(e.pid).name }), 'busted');
      } else if (e.e === 'blinds') {
        audio.achievement();
      }
    },
    destroy() {
      cancelAnimationFrame(raf);
      for (const tmr of bubbleTimers.values()) clearTimeout(tmr);
      audio.setIntensity(0);
    },
  };
}
