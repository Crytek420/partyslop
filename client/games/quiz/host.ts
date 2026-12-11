import { h, clear, sleep } from '/js/common/dom.js';
import { useCss, screenRouter, type Screens } from '/js/common/ui.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import { fmtAnswer } from '/js/common/i18n.js';
import type { QuizGuess, QuizHostView, QuizTypes } from '/shared/games/quiz.js';
import type { Child } from '/js/common/dom.js';

type Api = HostApi<QuizTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<QuizTypes, 'hostEvent'>;
type View = QuizHostView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/quiz/quiz.css');

/**
 * Host screen of the "Schätzomat". Receives views from server/games/quiz and renders
 * intro / question / reveal / scores.
 */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(root, api, SCREENS, {
    cls: 'quiz',
    onDestroy() {
      api.audio.setIntensity(0);
      api.audio.fadeOutMusic(0.3);
    },
  });
}

// ------------------------------------------------------------------ helpers

function header(
  api: Api,
  data: { round: number; rounds: number; set?: { icon: string; title: string } },
  extra: Child = null,
) {
  const { t, emojiImg } = api;
  return h(
    'div.q-header',
    h('div.chip.round', t('quiz.round', { n: data.round, total: data.rounds })),
    data.set ? h('div.chip.set', emojiImg(data.set.icon, 26), data.set.title) : null,
    h('div.grow'),
    extra,
  );
}

function questionSize(text: string) {
  const n = text.length;
  if (n < 50) return '2.4rem';
  if (n < 90) return '2rem';
  if (n < 140) return '1.7rem';
  return '1.4rem';
}

function animateNumber(
  el: HTMLElement,
  to: number,
  fmt: (n: number) => string,
  ms = 900,
): Promise<void> {
  const start = performance.now();
  const decimals = Math.min(3, (String(to).split('.')[1] || '').length);
  return new Promise((resolve) => {
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      const eased = 1 - (1 - p) ** 3;
      const v = to * eased;
      el.textContent = fmt(p < 1 ? Number(v.toFixed(decimals)) : to);
      if (p < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

// -------------------------------------------------------------------- intro

function intro(root: HTMLElement, data: V<'intro'>, api: Api) {
  const { t, audio, gameIcon } = api;
  audio.playMusic('thinking');
  const p = data.points;
  const ns = data.ns || 'quiz';
  const bar = h('div.intro-bar-fill');
  root.append(
    h(
      'div.intro.center-screen',
      h('div.q-logo', gameIcon(ns, 72, data.icon), h('h1', t(`${ns}.name`))),
      h('div.muted.tagline', t(`${ns}.tagline`)),
      h(
        'div.panel.rules',
        h('h2', t('quiz.intro.title')),
        h(
          'ol',
          h('li.slide-up', t(`${ns}.intro.rule1`)),
          h('li.slide-up', { style: { animationDelay: '.6s' } }, t(`${ns}.intro.rule2`)),
          h(
            'li.slide-up',
            { style: { animationDelay: '1.2s' } },
            t(`${ns}.intro.rule3`, { closest: p.closest, second: p.second }),
          ),
          h(
            'li.slide-up',
            { style: { animationDelay: '1.8s' } },
            t(`${ns}.intro.rule4`, { exact: p.exactBonus }),
          ),
        ),
      ),
      h('div.chip.info', t('quiz.intro.info', { rounds: data.rounds, time: data.answerTime })),
      h('div.intro-bar', bar),
      h('div.blink.title.ready', t('quiz.intro.ready')),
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

// ----------------------------------------------------------------- question

function question(root: HTMLElement, data: V<'question'>, api: Api) {
  const { t, audio, faceEl } = api;
  const SEGMENTS = 24;
  const numEl = h('div.timer-num');
  const segs = Array.from({ length: SEGMENTS }, () => h('div.seg'));
  const timer = h('div.timer', numEl, h('div.timer-bar', segs));
  const answeredEl = h('div.answered-count');
  const facesEl = h('div.answer-faces');
  const qText = h('div.q-text', { style: { fontSize: questionSize(data.text) } }, data.text);

  root.append(
    header(api, data),
    h(
      'div.q-main',
      h(
        'div.panel.q-panel.pop-in',
        qText,
        data.unit ? h('div.q-unit', t('quiz.answerIn', { unit: data.unit })) : null,
      ),
      timer,
    ),
    h('div.q-footer', facesEl, answeredEl),
  );

  let lastAnswered = new Set();
  function drawFaces(d: V<'question'>) {
    const answered = new Set(d.answered);
    clear(facesEl);
    for (const pid of d.waiting) {
      const p = api.player(pid);
      const done = answered.has(pid);
      facesEl.append(
        h(
          `div.answer-face${done ? '.done' : ''}${done && !lastAnswered.has(pid) ? '.pop-in' : ''}`,
          faceEl(p, 56),
          h('div.n', p.name),
          done ? h('div.tick', '✔') : null,
        ),
      );
    }
    answeredEl.textContent = t('quiz.answered', { n: answered.size, total: d.waiting.length });
    lastAnswered = answered;
  }
  drawFaces(data);

  audio.setIntensity(0);
  audio.playMusic('tension');
  document.body.classList.add('focus');
  const total = data.endsAt - data.startedAt;
  let raf = 0;
  let lastSec: number | null = null;
  let buzzed = false;
  const loop = () => {
    const left = Math.max(0, data.endsAt - api.serverNow());
    const frac = left / total;
    const sec = Math.ceil(left / 1000);
    numEl.textContent = String(sec);
    audio.setIntensity(1 - frac);
    const lit = Math.ceil(frac * SEGMENTS);
    segs.forEach((s, i) => {
      s.className = `seg${i < lit ? ' on' : ''}${frac < 0.2 ? ' red' : frac < 0.5 ? ' yellow' : ''}`;
    });
    timer.classList.toggle('urgent', sec <= 5 && left > 0);
    if (sec !== lastSec) {
      if (lastSec !== null && sec <= 10 && sec > 0) audio.tick(sec <= 5);
      lastSec = sec;
    }
    if (left <= 0 && !buzzed) {
      buzzed = true;
      audio.stopMusic();
      audio.buzzer();
    }
    if (left > 0 || !buzzed) raf = requestAnimationFrame(loop);
  };
  loop();

  return {
    update(d: V<'question'>) {
      drawFaces(d);
    },
    onEvent(e: Ev) {
      if (e.e === 'answered') audio.submit();
    },
    destroy() {
      cancelAnimationFrame(raf);
      document.body.classList.remove('focus');
      audio.setIntensity(0);
      if (!buzzed) audio.stopMusic();
    },
  };
}

// ------------------------------------------------------------------- reveal

function niceDomain(correct: number, guesses: QuizGuess[]): [number, number] {
  const diffs = guesses.map((g) => g.diff).sort((a, b) => a - b);
  const med = diffs.length ? diffs[Math.floor((diffs.length - 1) / 2)] : 0;
  const limit = Math.max(med * 4, Math.abs(correct) * 0.15, 1);
  const inliers = guesses.filter((g) => g.diff <= limit);
  let lo = Math.min(correct, ...inliers.map((g) => g.value));
  let hi = Math.max(correct, ...inliers.map((g) => g.value));
  if (hi - lo < 1e-9) {
    lo -= Math.max(1, Math.abs(correct) * 0.1);
    hi += Math.max(1, Math.abs(correct) * 0.1);
  }
  const pad = (hi - lo) * 0.08;
  return [lo - pad, hi + pad];
}

function reveal(root: HTMLElement, data: V<'reveal'>, api: Api) {
  const { t, audio, faceEl, fmt, emojiImg } = api;
  audio.fadeOutMusic(0.3);
  const unit = data.unit ? ` ${data.unit}` : '';
  const answerNum = h('span.answer-num', '?');
  const answerBox = h(
    'div.answer-box',
    h('div.correct-label', t('quiz.correctIs')),
    h('div.answer', answerNum, h('span.answer-unit', unit)),
  );
  const line = h('div.numline', h('div.numline-axis'));
  const list = h('div.guess-list');
  const info = data.info
    ? h('div.panel.info.hidden', emojiImg('💡', 32), h('span', data.info))
    : null;

  root.append(
    header(api, data),
    h('div.reveal-q', data.text),
    answerBox,
    data.guesses.length ? line : h('div.no-answers', t('quiz.noAnswers')),
    list,
    info || '',
  );

  // ------- number line
  const [lo, hi] = niceDomain(data.correct, data.guesses);
  const pos = (v: number) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
  const markers: [QuizGuess, HTMLElement][] = [];
  const levels: number[] = [];
  [...data.guesses]
    .sort((a, b) => a.value - b.value)
    .forEach((g) => {
      const x = pos(g.value);
      let lvl = 0;
      while (levels[lvl] !== undefined && x - levels[lvl] < 5.5) lvl++;
      levels[lvl] = x;
      const out = g.value < lo ? '◀' : g.value > hi ? '▶' : null;
      const m = h(
        'div.marker',
        { style: { left: `${x}%`, bottom: `${1.2 + lvl * 4.2}vh` } },
        faceEl(api.player(g.pid), 40),
        out ? h('div.out', out) : null,
      );
      markers.push([g, m]);
      line.append(m);
    });
  const flag = h(
    'div.flag',
    { style: { left: `${pos(data.correct)}%` } },
    h('div.flag-label', `★ ${fmtAnswer(data.correct, data.year)}`),
    h('div.flag-pole'),
  );

  // ------- list rows (best first, revealed worst → best)
  const rows: [QuizGuess | null, HTMLElement][] = data.guesses.map(
    (g): [QuizGuess, HTMLElement] => {
      const p = api.player(g.pid);
      return [
        g,
        h(
          `div.guess-row${g.place === 1 ? '.best' : ''}${g.exact ? '.exact' : ''}${g.over ? '.over' : ''}`,
          h('div.place', g.over ? '✕' : `${g.place}.`),
          faceEl(p, 40),
          h('div.gname', p.name),
          h('div.gval', `${fmtAnswer(g.value, data.year)}${unit}`),
          h(
            'div.gdiff',
            g.exact
              ? t('quiz.exact')
              : g.over
                ? t('quiz.over', { n: fmt(g.diff) })
                : t('quiz.off', { n: fmt(g.diff) }),
          ),
          h(`div.gpts${g.points ? '' : '.zero'}`, g.points ? `+${g.points}` : '0'),
        ),
      ];
    },
  );
  for (const pid of data.missing) {
    const p = api.player(pid);
    rows.push([
      null,
      h(
        'div.guess-row.missing',
        h('div.place', '–'),
        faceEl(p, 40),
        h('div.gname', p.name),
        h('div.gval', t('quiz.noAnswer')),
        h('div.gdiff'),
        h('div.gpts.zero', '0'),
      ),
    ]);
  }
  for (const [, r] of rows) {
    r.classList.add('hidden');
    list.append(r);
  }
  const compact = rows.length > 6;
  list.classList.toggle('compact', compact);

  let alive = true;
  (async () => {
    audio.drumroll(1.5);
    await sleep(1600);
    if (!alive) return;
    answerBox.classList.add('revealed');
    await animateNumber(answerNum, data.correct, (n) => fmtAnswer(n, data.year), 800);
    if (!alive) return;
    audio.ding();
    line.append(flag);
    flag.classList.add('pop-in');
    await sleep(500);
    for (const [, m] of markers) m.classList.add('show');
    const step = Math.max(220, Math.min(550, 4000 / Math.max(1, rows.length)));
    for (let i = rows.length - 1; i >= 0; i--) {
      if (!alive) return;
      const [g, r] = rows[i];
      r.classList.remove('hidden');
      r.classList.add('slide-up');
      if (g?.exact) audio.achievement();
      else if (g?.place === 1) audio.coin();
      else audio.blip();
      await sleep(step);
    }
    for (const [g, m] of markers) if (g.place === 1) m.classList.add('best');
    info?.classList.remove('hidden');
    info?.classList.add('slide-up');
  })();

  return {
    destroy: () => {
      alive = false;
    },
  };
}

// ------------------------------------------------------------------- scores

function scores(root: HTMLElement, data: V<'scores'>, api: Api) {
  const { t, faceEl, audio } = api;
  const max = Math.max(1, ...data.standings.map((s) => s.score));
  const list = h('div.standings');
  root.append(
    header(api, data),
    h('h1.center.standings-title', data.last ? t('quiz.finalStandings') : t('quiz.standings')),
    list,
  );
  const compact = data.standings.length > 8;
  if (compact) list.classList.add('cols2');
  data.standings.forEach((s, i) => {
    const p = api.player(s.pid);
    const fill = h('div.bar-fill', {
      style: { width: `${((s.score - s.delta) / max) * 100}%`, background: p.color },
    });
    const scoreEl = h('div.sc', String(s.score - s.delta));
    list.append(
      h(
        `div.stand-row${compact ? '.compact' : ''}.slide-up`,
        { style: { animationDelay: `${i * 0.08}s` } },
        h('div.place', `${s.rank}.`),
        faceEl(p, compact ? 36 : 48),
        h('div.sname', p.name),
        h('div.bar', fill),
        scoreEl,
        s.delta
          ? h(
              'div.delta.pop-in',
              { style: { animationDelay: `${0.8 + i * 0.08}s` } },
              `+${s.delta}`,
            )
          : h('div.delta.none'),
      ),
    );
    setTimeout(
      () => {
        fill.style.width = `${(s.score / max) * 100}%`;
        scoreEl.textContent = String(s.score);
      },
      700 + i * 80,
    );
  });
  audio.playMusic('thinking');
  return {};
}

const SCREENS = { intro, question, reveal, scores } satisfies Screens<View, Api>;
