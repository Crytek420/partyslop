import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter } from '/js/common/ui.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type { Guess, WhoAmIHostView, WhoAmITypes } from '/shared/games/whoami.js';
import type { Child } from '/js/common/dom.js';

type Api = HostApi<WhoAmITypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<WhoAmITypes, 'hostEvent'>;
type View = WhoAmIHostView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/whoami/whoami.css');

const MYSTERY_COLOR = '#7b6cc0';

/** Host screen of "Wer bin ich?". */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, play, reveal },
    {
      cls: 'whoami',
      onDestroy: () => api.audio.setIntensity(0),
      keepOut: '.wa-figure, .wa-board-box',
    },
  );
}

// ------------------------------------------------------------------ helpers

function mysteryFigure(api: Api, scale: number) {
  return api.avatarEl(
    { color: MYSTERY_COLOR },
    { pose: 'idle', scale, hd: 4, head: 'mystery', cls: 'wa-mystery' },
  );
}

/** Letter tiles. mask: array of chars (null = hidden). */
function nameBoard(
  mask: (string | null)[],
  { revealAll = false, fresh = null }: { revealAll?: boolean; fresh?: number | null } = {},
) {
  const board = h('div.wa-board');
  // tiles as big as possible while the longest word still fits into the middle column
  const longest = Math.max(
    ...mask
      .map((ch) => ch ?? '_')
      .join('')
      .split(' ')
      .map((w) => [...w].length),
    1,
  );
  board.style.setProperty('--tile', `${Math.max(1.6, Math.min(4.2, 30 / longest))}vw`);
  let word = h('div.wa-word');
  mask.forEach((ch, i) => {
    if (ch === ' ') {
      board.append(word);
      word = h('div.wa-word');
      return;
    }
    const isLetter = ch === null || /[\p{L}\p{N}]/u.test(ch);
    if (!isLetter) {
      word.append(h('div.wa-punct', ch));
      return;
    }
    const tile = h(
      `div.wa-tile${ch === null ? '.covered' : ''}${revealAll ? '.gold' : ''}${fresh === i ? '.fresh' : ''}`,
      ch ?? '',
    );
    tile.style.animationDelay = revealAll ? `${i * 0.06}s` : '';
    word.append(tile);
  });
  board.append(word);
  return board;
}

function timer(api: Api) {
  const fill = h('div.wa-timer-fill');
  const label = h('div.wa-timer-label');
  const el = h('div.wa-timer', h('div.wa-timer-bar', fill), label);
  let raf = 0;
  let endsAt: number | null = null;
  let total = 1;
  let lastSec: number | null = null;
  const loop = () => {
    if (endsAt) {
      const left = Math.max(0, endsAt - api.serverNow());
      fill.style.width = `${(left / total) * 100}%`;
      const sec = Math.ceil(left / 1000);
      if (sec !== lastSec && sec <= 3 && sec > 0 && lastSec !== null) api.audio.tick(true);
      lastSec = sec;
    } else fill.style.width = '0%';
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return {
    el,
    set(d: { endsAt: number | null }, text: string) {
      label.textContent = text;
      if (d.endsAt !== endsAt) {
        endsAt = d.endsAt;
        total = Math.max(1, (endsAt || 0) - api.serverNow());
        lastSec = null;
      }
    },
    stop: () => cancelAnimationFrame(raf),
  };
}

function hintSize(n: number) {
  if (n <= 2) return '2.3rem';
  if (n <= 4) return '2rem';
  return '1.75rem';
}

// -------------------------------------------------------------------- intro

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t, audio } = api;
  audio.playMusic('thinking');
  const bar = h('div.intro-bar-fill');
  root.append(
    h(
      'div.center-screen.wa-intro',
      h('div.wa-logo', mysteryFigure(api, 4), h('h1', t('whoami.name'))),
      h('div.muted.tagline', t('whoami.tagline')),
      h(
        'div.panel.rules',
        h('h2', t('whoami.intro.title')),
        h(
          'ol',
          [1, 2, 3, 4].map((n, i) =>
            h(
              'li.slide-up',
              { style: { animationDelay: `${i * 0.6}s` } },
              t(`whoami.intro.rule${n}`),
            ),
          ),
        ),
      ),
      h('div.chip.info', t('whoami.intro.info', { figures: d.figures, time: d.hintTime })),
      h('div.intro-bar', bar),
    ),
  );
  const total = d.endsAt - api.serverNow();
  let raf = 0;
  const loop = () => {
    const left = Math.max(0, d.endsAt - api.serverNow());
    bar.style.width = `${100 - (left / total) * 100}%`;
    if (left > 0) raf = requestAnimationFrame(loop);
  };
  loop();
  return { destroy: () => cancelAnimationFrame(raf) };
}

// --------------------------------------------------------------------- play

function header(
  api: Api,
  d: { figure: number; figures: number; set?: { icon: string; title: string } },
  extra?: Child,
) {
  const { t, emojiImg } = api;
  return h(
    'div.wa-header',
    h('div.chip.round', t('whoami.figure', { n: d.figure, total: d.figures })),
    d.set ? h('div.chip', emojiImg(d.set.icon, 24), d.set.title) : null,
    extra,
    h('div.grow'),
  );
}

function feedItem(api: Api, g: Guess, isNew: boolean, points: number | null = null) {
  const p = api.player(g.pid);
  // correct answers stay secret until the reveal (text is null while the figure runs)
  const text = g.text ?? `${api.t('whoami.solvedIt')}${points ? ` +${points}` : ''}`;
  return h(
    `div.wa-guess${g.ok ? '.ok' : '.no'}${isNew ? '.pop-in' : ''}`,
    api.faceEl(p, 36),
    h('div.wa-guess-body', h('div.wa-guess-name', p.name), h('div.wa-guess-text', text)),
    h('div.wa-guess-mark', g.ok ? '✔' : '✘'),
  );
}

function play(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, audio, faceEl } = api;
  audio.playMusic('thinking');
  const stepChip = h('div.chip.wa-step');
  const worthChip = h('div.chip.wa-worth');
  const hintsEl = h('div.wa-hints');
  const feedEl = h('div.wa-feed');
  const figure = h(
    'div.wa-figure',
    h(
      'div.wa-qmarks',
      ['?', '?', '?'].map((q, i) => h('span', { style: { animationDelay: `${i * 0.9}s` } }, q)),
    ),
    mysteryFigure(api, 7),
    h('div.wa-pedestal'),
  );
  const boardBox = h('div.wa-board-box');
  const tm = timer(api);
  const strip = h('div.wa-strip');
  root.append(
    header(api, d, [stepChip, worthChip]),
    h(
      'div.wa-main',
      h('div.wa-col.left', hintsEl),
      h('div.wa-col.center', figure, boardBox),
      h('div.wa-col.right', h('div.wa-col-title', t('whoami.guesses')), feedEl),
    ),
    h('div.wa-bottom', tm.el, strip),
  );

  let shownHints = 0;
  let shownFeed = 0;
  let lastMask: (string | null)[] | null = null;

  function draw(x: V<'play'>) {
    const letters = x.phase === 'letters';
    stepChip.textContent = letters
      ? t('whoami.lastRound')
      : t('whoami.hintOf', { n: x.step, total: x.hintCount });
    stepChip.classList.toggle('last', letters);
    worthChip.textContent =
      x.points === 1 ? t('whoami.worth1') : t('whoami.worth', { n: x.points });

    // hints: append the new ones
    if (x.hints.length < shownHints) {
      clear(hintsEl);
      shownHints = 0;
    }
    hintsEl.style.setProperty('--hint-size', hintSize(x.hints.length));
    for (let i = shownHints; i < x.hints.length; i++) {
      hintsEl.append(
        h(
          'div.wa-hint.slide-up',
          h('div.wa-hint-n', t('whoami.hint', { n: i + 1 })),
          h('div.wa-hint-text', x.hints[i]),
        ),
      );
    }
    [...hintsEl.children].forEach((c, i) =>
      c.classList.toggle('latest', i === x.hints.length - 1 && !letters),
    );
    shownHints = x.hints.length;

    // guesses
    clear(feedEl);
    const start = Math.max(0, x.feed.length - 7);
    const pts = new Map((x.solved || []).map((r) => [r.pid, r.points]));
    x.feed
      .slice(start)
      .forEach((g, i) =>
        feedEl.append(
          feedItem(api, g, start + i >= shownFeed, g.ok ? (pts.get(g.pid) ?? null) : null),
        ),
      );
    shownFeed = x.feed.length;

    // letters
    if (letters && x.mask) {
      let fresh: number | null = null;
      const prev = lastMask;
      if (prev)
        x.mask.forEach((ch, i) => {
          if (ch !== null && prev[i] === null) fresh = i;
        });
      clear(boardBox).append(nameBoard(x.mask, { fresh }));
      lastMask = x.mask;
      figure.classList.add('small');
    }

    tm.set(
      x,
      letters
        ? t('whoami.nextLetter')
        : x.step < x.hintCount
          ? t('whoami.nextHint')
          : t('whoami.nameComing'),
    );

    // players: who used their guess for this round
    const tried = new Set(x.tried);
    const solved = new Set((x.solved || []).map((r) => r.pid));
    clear(strip);
    for (const pid of x.players) {
      const p = api.player(pid);
      const cls = solved.has(pid) ? '.solved' : tried.has(pid) ? '.tried' : '';
      strip.append(
        h(
          `div.wa-pl${cls}`,
          faceEl(p, 44),
          h('div.n', p.name),
          solved.has(pid) ? h('div.ok', '✔') : tried.has(pid) ? h('div.x', '✘') : null,
        ),
      );
    }
    strip.append(
      h(
        'div.wa-tried',
        solved.size
          ? t('whoami.solvedCount', { n: solved.size, total: x.players.length })
          : t('whoami.tried', { n: tried.size, total: x.players.length }),
      ),
    );
    audio.setIntensity(
      letters
        ? Math.min(
            1,
            0.5 +
              0.5 * (1 - x.lettersLeft / Math.max(1, x.mask?.filter((c) => c !== ' ').length || 1)),
          )
        : Math.min(0.45, (x.step - 1) * 0.1),
    );
  }
  draw(d);

  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'hint') audio.ding();
      else if (e.e === 'letters') audio.whoosh();
      else if (e.e === 'letter') audio.pop();
      else if (e.e === 'wrong') audio.buzzer();
      else if (e.e === 'solved') e.order === 0 ? audio.achievement() : audio.coin();
    },
    destroy: () => tm.stop(),
  };
}

// ------------------------------------------------------------------- reveal

function reveal(root: HTMLElement, d: V<'reveal'>, api: Api) {
  const { t, audio, avatarEl, faceEl } = api;
  audio.setIntensity(0);
  audio.stopMusic?.();
  const figBox = h(
    'div.wa-figure.reveal',
    h('div.wa-flash'),
    mysteryFigure(api, 7),
    h('div.wa-pedestal'),
  );
  const winner = d.winner ? api.player(d.winner) : null;
  const won = h('div.wa-result');
  const hintsEl = h(
    'div.wa-hints.all',
    { style: { '--hint-size': hintSize(d.hints.length) } },
    d.hints.map((x, i) =>
      h(
        'div.wa-hint',
        h('div.wa-hint-n', t('whoami.hint', { n: i + 1 })),
        h('div.wa-hint-text', x),
      ),
    ),
  );
  const right = h('div.wa-col.right');
  if (d.standings) {
    right.append(h('div.wa-col-title', t('whoami.standings')));
    for (const r of d.standings) {
      const p = api.player(r.pid);
      right.append(
        h(
          `div.wa-stand${r.pid === d.winner ? '.hl' : ''}`,
          h('span.r', `${r.rank}.`),
          faceEl(p, 32),
          h('span.n', p.name),
          h('span.s', api.points(r.score)),
        ),
      );
    }
  } else {
    right.append(
      h('div.wa-col-title', t('whoami.guesses')),
      h(
        'div.wa-feed',
        d.solvers.map((r) =>
          feedItem(api, { pid: r.pid, ok: true, text: null, step: r.step }, false, r.points),
        ),
      ),
    );
  }
  root.append(
    header(api, d, null),
    h(
      'div.wa-main',
      h('div.wa-col.left', hintsEl),
      h(
        'div.wa-col.center',
        h('div.wa-itwas', t('whoami.itWas')),
        figBox,
        h('div.wa-board-box', nameBoard([...d.name], { revealAll: true })),
        won,
      ),
      right,
    ),
  );

  // drum roll, then the mystery head is replaced by the real face
  audio.drumroll?.(1.2);
  const timers: ReturnType<typeof setTimeout>[] = [];
  timers.push(
    setTimeout(() => {
      const av = avatarEl(
        { color: d.color, avatar: d.face },
        { pose: winner ? 'happy' : 'idle', scale: 7, hd: 4 },
      );
      figBox.querySelector('.wa-mystery')?.replaceWith(av);
      figBox.classList.add('flash');
      if (winner) {
        audio.fanfare();
        // everyone who got it, quickest first
        const list = h('div.wa-solvers');
        d.solvers.slice(0, 6).forEach((r, i) => {
          const p = api.player(r.pid);
          const when =
            r.step > d.hintCount ? t('whoami.afterLetters') : t('whoami.afterHint', { n: r.step });
          list.append(
            h(
              `div.wa-solver.slide-up${i === 0 ? '.first' : ''}`,
              { style: { animationDelay: `${0.2 + i * 0.25}s` } },
              i === 0 ? avatarEl(p, { pose: 'happy', scale: 2 }) : faceEl(p, 36),
              h('div.wa-solver-name', i === 0 ? t('whoami.firstSolver', { name: p.name }) : p.name),
              h('div.wa-solver-when', when),
              h('div.wa-solver-pts', `+${r.points}`),
            ),
          );
        });
        if (d.solvers.length > 6)
          list.append(h('div.muted', t('whoami.moreSolvers', { n: d.solvers.length - 6 })));
        won.append(list);
      } else {
        audio.sad();
        won.append(h('div.wa-nobody.pop-in', t('whoami.nobody')));
      }
    }, 1300),
  );
  return { destroy: () => timers.forEach(clearTimeout) };
}
