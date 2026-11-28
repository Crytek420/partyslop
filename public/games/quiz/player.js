import { h, clear } from '/js/common/dom.js';

const CSS = '/games/quiz/quiz.css';
if (!document.querySelector(`link[href="${CSS}"]`)) document.head.append(h('link', { rel: 'stylesheet', href: CSS }));

/** Phone controller for the Schätzomat. */
export function mount(root, api) {
  let sub = null;
  return {
    update(data) {
      if (sub && sub.key === data.key) {
        sub.update?.(data);
        return;
      }
      sub?.destroy?.();
      clear(root);
      const f = SCREENS[data.screen] || SCREENS.wait;
      sub = { key: data.key, ...f(root, data, api) };
    },
    destroy() {
      sub?.destroy?.();
    },
  };
}

function intro(root, data, api) {
  const { t, emojiImg } = api;
  const ns = data.ns || 'quiz';
  root.append(h('div.p-center.qp',
    emojiImg(data.icon || '🔢', 80),
    h('div.qp-big', t('quiz.player.getReady')),
    h('div.panel', h('ol.qp-rules',
      h('li', t(`${ns}.intro.rule1`)),
      h('li', t(`${ns}.intro.rule3`, { closest: data.points.closest, second: data.points.second })),
      h('li', t(`${ns}.intro.rule4`, { exact: data.points.exactBonus })))),
    h('div.muted', t('quiz.player.watchScreen'))));
  return {};
}

const MAX_LEN = 14;

function question(root, data, api) {
  const { t, fmt, vibrate } = api;
  let input = '';
  let negative = false;
  let submitted = data.submitted;
  const valEl = h('span.val');
  const display = h('div.qp-display', valEl, h('span.cursor'), data.unit ? h('span.unit', data.unit) : null);
  const timerFill = h('div');
  const keypad = h('div.keypad');
  const wrap = h('div.qp');
  root.append(wrap);

  const value = () => {
    if (!input) return null;
    const n = Number((negative ? '-' : '') + input.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };
  const pretty = () => {
    if (!input) return '';
    const [int, dec] = input.split(',');
    const intFmt = fmt(Number(int || '0'));
    return `${negative ? '−' : ''}${intFmt}${dec !== undefined ? `,${dec}` : ''}`;
  };
  const press = (k) => {
    if (submitted) return;
    vibrate(6);
    if (k === '⌫') input = input.slice(0, -1);
    else if (k === '±') negative = !negative;
    else if (k === ',') {
      if (!input.includes(',')) input = `${input || '0'},`;
    } else if (input.length < MAX_LEN) {
      if (input === '0') input = k;
      else input += k;
    }
    draw();
  };
  const send = () => {
    const v = value();
    if (v === null || submitted) return;
    submitted = true;
    vibrate([30, 30, 60]);
    api.send({ a: 'answer', value: v });
    draw();
  };

  function draw() {
    clear(wrap);
    wrap.append(
      h('div.qp-round', h('span', t('quiz.round', { n: data.round, total: data.rounds }))),
      h('div.qp-timer', timerFill),
      h('div.qp-question', data.text));
    if (submitted) {
      const shown = data.submitted && data.value != null ? fmt(data.value) : pretty();
      wrap.append(h('div.p-center.qp-sent',
        h('div.qp-big.pop-in', t('quiz.player.sent')),
        h('div.panel.center', h('div.muted', t('quiz.player.yourGuess')), h('div.title', `${shown}${data.unit ? ` ${data.unit}` : ''}`)),
        h('div.muted.blink', t('quiz.player.waitOthers'))));
      return;
    }
    valEl.textContent = pretty();
    wrap.append(display);
    clear(keypad);
    for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '±', '0', ',']) {
      keypad.append(h(`button.btn${k === '±' || k === ',' ? '.fn' : ''}`, { onclick: () => press(k) }, k));
    }
    keypad.append(h('button.btn.fn', { onclick: () => press('⌫'), style: { gridColumn: '1 / 2' } }, '⌫'));
    keypad.append(h('button.btn.send', { onclick: send, disabled: value() === null, style: { gridColumn: '2 / 4' } }, t('quiz.player.send')));
    wrap.append(keypad);
  }
  draw();

  let raf;
  const total = Math.max(1, data.endsAt - api.serverNow());
  const loop = () => {
    const left = Math.max(0, data.endsAt - api.serverNow());
    timerFill.style.width = `${(left / total) * 100}%`;
    timerFill.style.background = left / total < 0.2 ? 'var(--red)' : left / total < 0.5 ? 'var(--yellow)' : 'var(--cyan)';
    if (left > 0) raf = requestAnimationFrame(loop);
    else if (!submitted) {
      clear(wrap).append(h('div.p-center', h('div.qp-big', t('quiz.player.tooLate'))));
    }
  };
  loop();

  return {
    update(d) {
      data = d;
      if (d.submitted && !submitted) submitted = true;
      draw();
    },
    destroy() {
      cancelAnimationFrame(raf);
    },
  };
}

function reveal(root, data, api) {
  const { t, fmt, points, vibrate } = api;
  const unit = data.unit ? ` ${data.unit}` : '';
  const m = data.mine;
  const box = h('div.p-center.qp');
  if (!m) {
    box.append(h('div.qp-big', t('quiz.player.noAnswer')), h('div.panel.qp-result',
      h('div', t('quiz.player.correct')), h('div.v', `${fmt(data.correct)}${unit}`)));
  } else {
    if (m.exact) {
      vibrate([80, 40, 80, 40, 200]);
      box.append(h('div.qp-big.pop-in', t('quiz.exact')));
    }
    if (m.points > 0 && !m.exact) vibrate([50, 30, 50]);
    box.append(
      h(`div.qp-points.pop-in${m.points ? '' : '.zero'}`, `+${m.points}`),
      h('div.muted', points(m.points)),
      h('div.panel.qp-result',
        h('div', t('quiz.player.correct')), h('div.v', `${fmt(data.correct)}${unit}`),
        h('div', t('quiz.player.yourAnswer')), h('div.v', `${fmt(m.value)}${unit}`),
        h('div', ''), h('div.muted', { style: { textAlign: 'right' } }, m.exact ? '' : t(m.over ? 'quiz.over' : 'quiz.off', { n: fmt(m.diff) }))),
      h('div.chip', m.over ? t('quiz.player.tooHigh') : t('quiz.player.placeRound', { n: m.place })));
  }
  root.append(box);
  return {};
}

function scores(root, data, api) {
  const { t } = api;
  root.append(h('div.p-center.qp',
    data.rank ? h('div.qp-big', t('quiz.player.rank', { rank: data.rank, total: data.players })) : null,
    h('div.title', t('quiz.player.total', { n: data.score })),
    data.delta ? h('div.qp-points.pop-in', `+${data.delta}`) : null,
    h('div.muted.blink', t('quiz.player.wait'))));
  return {};
}

function wait(root, data, api) {
  root.append(h('div.p-center', h('div.muted.blink', api.t('quiz.player.wait'))));
  return {};
}

const SCREENS = { intro, question, reveal, scores, wait };
