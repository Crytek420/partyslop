import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, type SubScreen } from '/js/common/ui.js';
import { chipStack } from '/js/common/pixel.js';
import { fmtAnswer } from '/js/common/i18n.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type { PokerHostView, PokerTypes } from '/shared/games/poker.js';

type Api = HostApi<PokerTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<PokerTypes, 'hostEvent'>;
type View = PokerHostView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;
/** The table view plus when the current countdown started (kept on the TV). */
type TableData = V<'table'> & { _start?: number };

useCss('/games/poker/poker.css');

export function mount(root: HTMLElement, api: Api) {
  // both screens get their data right away through update()
  const withUpdate =
    <D extends View>(f: (r: HTMLElement, d: D, a: Api) => SubScreen<D, Ev>) =>
    (r: HTMLElement, d: D, a: Api) => {
      const s = f(r, d, a);
      s.update?.(d);
      return s;
    };
  // the table is the fallback: every view but the intro is the table
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro: withUpdate(intro) },
    {
      cls: 'poker',
      fallback: withUpdate((r, d, a) => table(r, d as V<'table'>, a)),
      onDestroy: () => api.audio.setIntensity(0),
    },
  );
}

// --------------------------------------------------------------------- intro

function intro(root: HTMLElement, data: V<'intro'>, api: Api) {
  const { t, emojiImg, audio, fmt } = api;
  audio.playMusic('casino');
  const bar = h('div.intro-bar-fill');
  root.append(
    h(
      'div.pk-intro',
      h('div.pk-logo', api.gameIcon('poker', 72), h('h1', t('poker.name'))),
      h('div.tagline', t('poker.tagline')),
      h(
        'div.panel.rules',
        h('h2', t('poker.intro.title')),
        h(
          'ol',
          [1, 2, 3, 4].map((n, i) =>
            h(
              'li.slide-up',
              { style: { animationDelay: `${i * 0.7}s` } },
              t(`poker.intro.rule${n}`),
            ),
          ),
        ),
      ),
      h(
        'div.chip.info',
        t('poker.intro.info', {
          chips: fmt(data.s.startChips),
          sb: fmt(Math.floor(data.s.bigBlind / 2)),
          bb: fmt(data.s.bigBlind),
          hands: data.s.maxHands,
        }),
      ),
      h('div.intro-bar', bar),
    ),
  );
  const total = data.endsAt - api.serverNow();
  let raf = 0;
  const loop = () => {
    const left = Math.max(0, data.endsAt - api.serverNow());
    bar.style.width = `${100 - (left / total) * 100}%`;
    if (left > 0) raf = requestAnimationFrame(loop);
  };
  loop();
  return { destroy: () => cancelAnimationFrame(raf) };
}

// --------------------------------------------------------------------- table

function seatPos(i: number, n: number) {
  // seats around an ellipse, starting at the bottom centre, clockwise
  const a = Math.PI / 2 + (i / n) * Math.PI * 2;
  return { x: Math.cos(a), y: Math.sin(a) };
}

/** A seat on the TV: its elements and what it shows right now. */
interface SeatEl {
  pid: string;
  el: HTMLElement;
  chips: HTMLElement;
  /** the seat's chips on the felt in front of it */
  stack: HTMLElement;
  tags: HTMLElement;
  guess: HTMLElement;
  timer: HTMLElement;
  bubble: HTMLElement;
  betEl: HTMLElement;
  face: HTMLElement;
  lastBet: number;
  shown: number | null;
  wonShown?: boolean;
}

function table(root: HTMLElement, first: TableData, api: Api) {
  const { t, fmt, audio, faceEl, emojiImg } = api;
  const n = first.seats.length;

  const handEl = h('div.chip.round');
  const blindsEl = h('div.chip');
  const nextBlindsEl = h('div.muted.pk-next');
  const qText = h('div.pk-q-text');
  const qSet = h('div.chip.set');
  const qUnit = h('div.pk-q-unit');
  const felt = h('div.pk-felt', h('div.pk-felt-line'));
  const rail = h('div.pk-rail');
  const tableEl = h('div.pk-table', rail, felt);
  // the hints lie open on the left, below the question; the table keeps the middle for the pot
  const hintsEl = h('div.pk-hints');
  const mainEl = h('div.pk-main', hintsEl, tableEl);
  const status = h('div.pk-status');
  const statusBar = h('div.pk-status-fill');
  root.append(
    h('div.pk-header', handEl, blindsEl, nextBlindsEl),
    h('div.panel.pk-question', h('div.row', qSet, qUnit), qText),
    mainEl,
    h('div.pk-status-row', status, h('div.pk-status-bar', statusBar)),
  );

  // --- community "cards": hint 1, hint 2 (left of the table), answer (on the felt)
  const cards = [0, 1, 2].map((i) => {
    const base = i < 2 ? 'pk-card pk-hint' : 'pk-card';
    const label = i < 2 ? t('poker.hint', { n: i + 1 }) : t('poker.answer');
    const title = h('div.pk-card-title', label);
    const body = h('div.pk-card-body');
    // the backs say what is coming: "Tipp 1", "Tipp 2", "Antwort"
    const el = h(
      `div.${base} down`,
      h('div.pk-card-back', h('span', label)),
      h('div.pk-card-front', title, body),
    );
    return { el, body, base, up: false };
  });
  hintsEl.append(cards[0].el, cards[1].el);
  const potNum = h('div.pk-pot-num');
  const potChips = h('div.pk-pot-chips');
  const potEl = h('div.pk-pot', potChips, h('div', h('div.pk-pot-label', t('poker.pot')), potNum));
  const centre = h('div.pk-centre', h('div.pk-cards', cards[2].el), potEl);
  felt.append(centre);
  const banner = h('div.pk-banner.hidden');
  // flying chips (bets, pot collection, winnings)
  const fx = h('div.pk-fx');
  tableEl.append(banner, fx);
  let potShown = first.pot;

  /** Chips fly from one element to another; count grows with the amount. Resolves when they landed. */
  function flyChips(
    fromEl: HTMLElement,
    toEl: HTMLElement,
    amount: number,
    { delay = 0, dur = 650 } = {},
  ): Promise<unknown> {
    const box = tableEl.getBoundingClientRect();
    const a = fromEl.getBoundingClientRect();
    const b = toEl.getBoundingClientRect();
    if (!box.width || !a.width || !b.width) return Promise.resolve();
    const n = Math.max(
      2,
      Math.min(14, Math.round(Math.log2(amount / Math.max(1, data.bb) + 1) * 3)),
    );
    const ax = a.left + a.width / 2 - box.left;
    const ay = a.top + a.height / 2 - box.top;
    const bx = b.left + b.width / 2 - box.left;
    const by = b.top + b.height / 2 - box.top;
    const done: Promise<void>[] = [];
    for (let i = 0; i < n; i++) {
      const chip = chipStack(1, 4, 1);
      chip.classList.add('pk-fly');
      chip.style.left = `${ax + (Math.random() - 0.5) * 24}px`;
      chip.style.top = `${ay + (Math.random() - 0.5) * 16}px`;
      fx.append(chip);
      const wait = delay + i * Math.min(70, 600 / n);
      done.push(
        new Promise<void>((resolve) =>
          setTimeout(() => {
            // a little arc: up first, then into the target
            chip
              .animate(
                [
                  { transform: 'translate(0, 0)' },
                  {
                    transform: `translate(${(bx - ax) * 0.5}px, ${(by - ay) * 0.5 - 40}px)`,
                    offset: 0.5,
                  },
                  {
                    transform: `translate(${bx - ax + (Math.random() - 0.5) * 18}px, ${by - ay + (Math.random() - 0.5) * 10}px)`,
                  },
                ],
                { duration: dur, easing: 'steps(10, end)', fill: 'forwards' },
              )
              .finished.then(
                () => {
                  chip.remove();
                  resolve();
                },
                () => resolve(),
              );
          }, wait),
        ),
      );
    }
    return Promise.all(done);
  }

  /** value of the smallest chip on the table: a tenth of the first small blind */
  const chipUnit = Math.max(1, Math.round((first.sb || first.bb / 2) / 10));

  function setPot(n: number) {
    potShown = n;
    potNum.textContent = fmt(n);
    clear(potChips).append(n > 0 ? chipStack(n, 4, chipUnit) : '');
  }

  function setStack(seat: SeatEl, chips: number, out: boolean) {
    seat.shown = chips;
    seat.chips.textContent = out ? t('poker.tags.out') : `${fmt(chips)}`;
    clear(seat.stack).append(out ? '' : chipStack(chips, 4, chipUnit));
  }

  // --- seats
  const seats = first.seats.map((s, i): SeatEl => {
    const p = api.player(s.pid);
    const pos = seatPos(i, n);
    const face = faceEl(p, 64);
    const name = h('div.pk-name', p.name);
    const chips = h('div.pk-chips');
    const tags = h('div.pk-tags');
    const guess = h('div.pk-guess.hidden');
    const timer = h('div.pk-timer', h('div'));
    const bubble = h('div.pk-bubble.hidden');
    const el = h(
      'div.pk-seat',
      { style: { left: `${50 + pos.x * 47}%`, top: `${50 + pos.y * 44}%` } },
      h('div.pk-face', face, tags),
      name,
      chips,
      guess,
      timer,
      bubble,
    );
    // the chips lie on the felt: the stack in front of the seat, bets further in
    // (seats at the top and bottom: the bet goes next to the stack, the cards need the room)
    const vertical = Math.abs(pos.y) > 0.6;
    const stack = h('div.pk-stack', {
      style: { left: `${50 + pos.x * 36}%`, top: `${50 + pos.y * (vertical ? 27 : 33)}%` },
    });
    const betEl = h('div.pk-bet', {
      style: vertical
        ? { left: `${50 + pos.x * 36 + (pos.x < -0.05 ? -13 : 13)}%`, top: `${50 + pos.y * 25}%` }
        : { left: `${50 + pos.x * 24}%`, top: `${50 + pos.y * 18}%` },
    });
    tableEl.append(stack, betEl, el);
    return {
      pid: s.pid,
      el,
      chips,
      stack,
      tags,
      guess,
      timer,
      bubble,
      betEl,
      face,
      lastBet: 0,
      shown: null,
    };
  });

  /** Do the hints on the left touch the table (the rail's ellipse or a seat)? */
  function hintsOverlap() {
    const gap = innerWidth * 0.008;
    const r = hintsEl.getBoundingClientRect();
    const left = r.left - gap,
      right = r.right + gap,
      top = r.top - gap,
      bottom = r.bottom + gap;
    const e = rail.getBoundingClientRect();
    const rx = e.width / 2,
      ry = e.height / 2,
      cx = e.left + rx,
      cy = e.top + ry;
    // closest point of the hint box to the ellipse's centre, in coordinates where the ellipse is the unit circle
    const nx = (Math.min(Math.max(cx, left), right) - cx) / rx;
    const ny = (Math.min(Math.max(cy, top), bottom) - cy) / ry;
    if (rx && ry && nx * nx + ny * ny < 1) return true;
    return seats.some(({ el }) => {
      const b = el.getBoundingClientRect();
      return b.left < right && b.right > left && b.top < bottom && b.bottom > top;
    });
  }

  /** The table stays centred (the 16:9 layout leaves room for the hints); only if they would overlap does it move right. */
  function placeTable() {
    tableEl.style.marginLeft = tableEl.style.marginRight = '';
    const w = mainEl.clientWidth;
    if (!w || !hintsEl.offsetHeight) return;
    const m = parseFloat(getComputedStyle(tableEl).marginLeft);
    const step = Math.max(4, w * 0.005);
    for (let dx = step; dx <= w * 0.35 && hintsOverlap(); dx += step) {
      // first use up the margin on the right, then the table gets narrower
      tableEl.style.marginLeft = `${m + dx}px`;
      tableEl.style.marginRight = `${Math.max(w * 0.01, m - dx)}px`;
    }
  }
  // re-place when the screen changes size or a hint is turned up (the hint column grows)
  const ro = new ResizeObserver(() => placeTable());
  ro.observe(mainEl);
  ro.observe(hintsEl);

  let data: TableData = first;
  let raf = 0;
  let lastLogKey: string | null = null;
  let lastPhase: string | null = null;
  let lastHand: number | null = null;
  const bubbleTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let paidOut = false;
  let holdWinners = new Set();

  function showBubble(seat: SeatEl | undefined, text: string, cls = '') {
    if (!seat) return;
    seat.bubble.textContent = text;
    seat.bubble.className = `pk-bubble pop-in ${cls}`;
    clearTimeout(bubbleTimers.get(seat.pid));
    bubbleTimers.set(
      seat.pid,
      setTimeout(() => seat.bubble.classList.add('hidden'), 2600),
    );
  }

  function showBanner(text: string, cls = '') {
    banner.textContent = text;
    banner.className = `pk-banner pop-in ${cls}`;
  }

  function render(d: TableData) {
    const newHand = d.hand !== lastHand;
    handEl.textContent = t('poker.hand', { n: d.hand, total: d.maxHands });
    blindsEl.textContent = t('poker.blinds', { sb: fmt(d.sb), bb: fmt(d.bb) });
    nextBlindsEl.textContent =
      d.nextBlindsIn == null
        ? ''
        : d.nextBlindsIn <= 1
          ? t('poker.nextBlindsOne')
          : t('poker.nextBlinds', { n: d.nextBlindsIn });
    qText.textContent = d.question.text;
    clear(qSet).append(emojiImg(d.question.set.icon, 24), d.question.set.title);
    qUnit.textContent = d.question.unit ? t('quiz.answerIn', { unit: d.question.unit }) : '';

    // cards
    const texts = [
      d.hints[0],
      d.hints[1],
      d.answer != null
        ? `${fmtAnswer(d.answer, d.question.year)}${d.question.unit ? ` ${d.question.unit}` : ''}`
        : null,
    ];
    cards.forEach((c, i) => {
      const text = texts[i];
      const up = text != null;
      if (newHand) {
        c.up = false;
        c.el.className = `${c.base} down`;
      }
      if (text != null && !c.up) {
        c.body.textContent = text;
        c.el.className = `${c.base} up flip${i === 2 ? ' answer' : ''}`;
        // hand-written hints can be a full sentence – shrink the text until it fits the card
        c.body.style.fontSize = '';
        for (let k = 0; k < 8 && c.body.scrollHeight > c.body.clientHeight + 1; k++) {
          c.body.style.fontSize = `${parseFloat(getComputedStyle(c.body).fontSize) * 0.88}px`;
        }
        if (!newHand) audio.flip();
      }
      c.up = up;
    });

    // ------------------------------------------------ chips on the move
    // bets go in front of the seat, collected bets fly into the pot, the pot flies to the winners
    // (after a result the server still reports the full pot – the TV empties it with the animation)
    const collecting = !newHand && !d.result && d.pot > potShown;
    const winners0 = Object.entries(d.result?.won || {}) as [string, number][];
    const paying = winners0.length && !paidOut;
    if (newHand) paidOut = false;
    for (const [i, s] of d.seats.entries()) {
      const seat = seats[i];
      if (newHand) seat.lastBet = 0;
      if (s.bet > seat.lastBet) {
        flyChips(seat.stack, seat.betEl, s.bet - seat.lastBet);
        audio.chips(2);
      } else if (s.bet < seat.lastBet && collecting)
        flyChips(seat.betEl, potEl, seat.lastBet, { delay: 150 });
      seat.lastBet = s.bet;
    }
    if (paying) {
      paidOut = true;
      const total = winners0.reduce((a, [, n]) => a + n, 0);
      // the pot empties into the winners' stacks, their counters tick up when the chips arrive
      const flights = winners0.map(([pid, n], k) => {
        const seat = seats.find((x) => x.pid === pid);
        return seat
          ? flyChips(potEl, seat.stack, n, { delay: 500 + k * 250, dur: 800 }).then(() => {
              const sd = d.seats.find((x) => x.pid === pid);
              if (sd) setStack(seat, sd.chips, sd.out);
              seat.el.classList.add('pk-cashin');
              setTimeout(() => seat.el.classList.remove('pk-cashin'), 900);
            })
          : null;
      });
      setTimeout(() => audio.cashIn(total, d.bb), 700);
      Promise.all(flights).then(() => setPot(0));
      holdWinners = new Set(winners0.map(([pid]) => pid));
      setTimeout(() => {
        holdWinners = new Set();
      }, 3000);
    } else if (!d.result && (collecting || newHand || d.pot < potShown || !potNum.textContent))
      setTimeout(() => setPot(d.pot), collecting ? 750 : 0);

    // seats
    const winners = new Set(Object.keys(d.result?.won || {}));
    for (const [i, s] of d.seats.entries()) {
      const seat = seats[i];
      // a winner's stack updates when the flying chips arrive
      if (!holdWinners.has(s.pid) || newHand) setStack(seat, s.chips, s.out);
      clear(seat.tags);
      if (s.dealer) seat.tags.append(h('span.pk-tag.d', t('poker.tags.dealer')));
      if (s.sb && !s.out) seat.tags.append(h('span.pk-tag.sb', t('poker.tags.sb')));
      if (s.bb && !s.out) seat.tags.append(h('span.pk-tag.bb', t('poker.tags.bb')));
      if (s.allIn && !s.folded && !s.bet && !s.out)
        seat.tags.append(h('span.pk-tag.allin', t('poker.tags.allin')));
      if (d.phase === 'guess' && s.inHand)
        seat.tags.append(h(`span.pk-tag.${s.guessed ? 'ok' : 'wait'}`, s.guessed ? '✔' : '…'));
      seat.el.classList.toggle('folded', s.folded || !s.inHand);
      seat.el.classList.toggle('out', s.out);
      seat.el.classList.toggle('allin', s.allIn && !s.folded);
      seat.el.classList.toggle('turn', s.turn);
      seat.el.classList.toggle('winner', winners.has(s.pid));
      // bet in front of the seat
      clear(seat.betEl);
      if (newHand) seat.betEl.style.opacity = '';
      if (s.bet > 0) seat.betEl.append(chipStack(s.bet, 4, chipUnit), h('span', fmt(s.bet)));
      if (s.allIn && !s.folded && s.bet > 0)
        seat.betEl.append(h('span.pk-allin-tag', t('poker.tags.allin')));
      // guess card at showdown
      if (s.guess != null) {
        seat.guess.textContent = fmtAnswer(s.guess, d.question.year);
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
    const log = d.log;
    if (log && logKey !== lastLogKey) {
      const seat = seats.find((x) => x.pid === log.pid);
      const a = log.action;
      const text =
        a === 'raise' ? t('poker.actions.raise', { n: fmt(log.amount) }) : t(`poker.actions.${a}`);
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
    } else if (d.phase === 'showdown' && d.result) {
      const res = d.result;
      const won = Object.keys(res.won);
      status.textContent =
        won.length > 1
          ? t('poker.split')
          : t('poker.wins', { name: api.player(won[0]).name, n: fmt(res.won[won[0]]) });
      showBanner(t('poker.showdown'));
    } else if (d.phase === 'win' && d.result) {
      const pid = Object.keys(d.result.won)[0];
      clear(status).append(...api.iconText(t('poker.noShowdown', { name: api.player(pid).name })));
    } else status.textContent = '';

    // music & sounds on phase changes
    if (d.phase !== lastPhase || newHand) {
      // no background music at the table: poker lives from the silence (and the sound effects)
      if (d.phase === 'guess') {
        audio.stopMusic();
        audio.setIntensity(0);
        if (newHand) audio.flip();
      } else if (d.phase === 'bet' || d.phase === 'reveal') {
        audio.stopMusic();
        audio.setIntensity(0);
      } else if (d.phase === 'showdown') {
        audio.stopMusic();
        audio.drumroll(1.2);
        setTimeout(() => audio.fanfare(), 1300);
      } else if (d.phase === 'win') {
        audio.stopMusic();
        audio.coin();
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
    let frac: number | null = null;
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
        const bar = seat.timer.firstChild as HTMLElement;
        if (seat.pid === d.turn.pid) {
          bar.style.width = `${frac * 100}%`;
          bar.style.background =
            frac < 0.25 ? 'var(--red)' : frac < 0.5 ? 'var(--yellow)' : 'var(--green)';
        } else bar.style.width = '0';
      }
    }
    if (frac === null) {
      statusBar.style.width = '0';
      for (const seat of seats) (seat.timer.firstChild as HTMLElement).style.width = '0';
    } else {
      statusBar.style.width = `${frac * 100}%`;
    }
    raf = requestAnimationFrame(loop);
  }
  loop();

  return {
    update(d: TableData) {
      // keep the timer start of the same turn
      if (data && d.turn && data.turn && d.turn.endsAt === data.turn.endsAt) d._start = data._start;
      if (data && d.guessEndsAt && d.guessEndsAt === data.guessEndsAt) d._start = data._start;
      data = d;
      render(d);
    },
    onEvent(e: Ev) {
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
      ro.disconnect();
      for (const tmr of bubbleTimers.values()) clearTimeout(tmr);
      audio.setIntensity(0);
    },
  };
}
