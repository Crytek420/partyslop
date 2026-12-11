import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter } from '/js/common/ui.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import type { WhoAmIPlayerView, WhoAmITypes } from '/shared/games/whoami.js';

type Api = PlayerApi<WhoAmITypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<WhoAmITypes, 'playerEvent'>;
type View = WhoAmIPlayerView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/whoami/whoami.css');

/** Phone controller for "Wer bin ich?". */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(root, api, { intro, play, reveal }, { fallback: wait });
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  root.append(
    h(
      'div.p-center.wap',
      api.avatarEl({ color: '#7b6cc0' }, { scale: 4, hd: 4, head: 'mystery' }),
      h('div.qp-big', t('whoami.player.getReady')),
      h(
        'div.panel',
        h(
          'ol.qp-rules',
          [1, 2, 3, 4].map((n) => h('li', t(`whoami.intro.rule${n}`))),
        ),
      ),
    ),
  );
  return {};
}

function wait(root: HTMLElement, d: View, api: Api) {
  root.append(h('div.p-center', h('div.big', api.t('whoami.player.wait'))));
  return {};
}

function miniBoard(mask: (string | null)[]) {
  const el = h('div.wap-board');
  let word = h('div.wap-word');
  for (const ch of mask) {
    if (ch === ' ') {
      el.append(word);
      word = h('div.wap-word');
    } else if (ch === null || /[\p{L}\p{N}]/u.test(ch))
      word.append(h(`div.wap-tile${ch === null ? '.covered' : ''}`, ch ?? ''));
    else word.append(h('div.wap-punct', ch));
  }
  el.append(word);
  return el;
}

function play(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, vibrate } = api;
  const top = h('div.wap-top');
  const fill = h('div');
  const bar = h('div.wap-timer', fill);
  const hintsEl = h('div.wap-hints');
  const boardBox = h('div');
  const input = h('input.input.wap-input', {
    placeholder: t('whoami.player.placeholder'),
    autocomplete: 'off',
    autocapitalize: 'words',
    spellcheck: 'false',
    maxlength: '60',
    enterkeyhint: 'send',
  });
  const btn = h('button.btn.yellow.wap-send', t('whoami.player.send'));
  const status = h('div.wap-status');
  const mineEl = h('div.wap-mine');
  const form = h('form.wap-form', input, btn);
  const solvedEl = h('div.wap-solved');
  root.append(h('div.wap', top, bar, boardBox, form, solvedEl, status, hintsEl, mineEl));

  let cur = d;
  let lastStep: number | null = null;
  const send = (ev?: Event) => {
    ev?.preventDefault();
    const text = input.value.trim();
    if (!text || cur.tried) return;
    vibrate(20);
    api.send({ a: 'guess', text });
    btn.disabled = true;
    input.disabled = true;
  };
  form.addEventListener('submit', send);

  let raf = 0;
  let endsAt: number | null = null;
  let total = 1;
  const loop = () => {
    if (endsAt) {
      const left = Math.max(0, endsAt - api.serverNow());
      fill.style.width = `${(left / total) * 100}%`;
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  function draw(x: V<'play'>) {
    cur = x;
    const letters = x.phase === 'letters';
    clear(top).append(
      h('span', t('whoami.figure', { n: x.figure, total: x.figures })),
      h(
        'span',
        letters ? t('whoami.lastRound') : t('whoami.hintOf', { n: x.step, total: x.hintCount }),
      ),
      h('span.wap-worth', x.points === 1 ? t('whoami.worth1') : t('whoami.worth', { n: x.points })),
    );
    if (x.endsAt !== endsAt) {
      endsAt = x.endsAt;
      total = Math.max(1, (endsAt || 0) - api.serverNow());
    }
    // newest hint first and highlighted
    clear(hintsEl);
    [...x.hints]
      .reverse()
      .forEach((hint, i) =>
        hintsEl.append(
          h(
            `div.wap-hint${i === 0 && !letters ? '.latest' : ''}`,
            h('b', `${x.hints.length - i}. `),
            hint,
          ),
        ),
      );
    clear(boardBox);
    if (letters && x.mask) boardBox.append(miniBoard(x.mask));

    if (x.step !== lastStep) {
      if (lastStep !== null && !x.tried) {
        input.value = '';
        vibrate(15);
      }
      lastStep = x.step;
    }
    input.disabled = x.tried;
    btn.disabled = x.tried;
    // solved: no more guessing, just watch the others suffer
    form.style.display = x.solved ? 'none' : '';
    solvedEl.style.display = x.solved ? '' : 'none';
    if (x.solved && !solvedEl.dataset.done) {
      solvedEl.dataset.done = '1';
      vibrate([60, 30, 60]);
      clear(solvedEl).append(
        h('b', x.solved.order === 0 ? t('whoami.player.firstOf') : t('whoami.player.solved')),
        t('whoami.player.solvedWait', { n: x.solved.points }),
      );
    }
    const last = x.mine[x.mine.length - 1];
    if (x.solved) {
      status.className = 'wap-status';
      status.textContent = '';
    } else if (x.tried && last && last.step === x.step && !last.ok) {
      status.className = 'wap-status no shake-once';
      status.textContent = `${t('whoami.player.wrong')} ${letters ? t('whoami.player.waitNextLetter') : t('whoami.player.waitNext')}`;
    } else {
      status.className = 'wap-status';
      status.textContent = t('whoami.player.oneTry');
    }
    clear(mineEl);
    if (x.mine.length) {
      mineEl.append(
        h('div.wap-mine-title', t('whoami.player.yourGuesses')),
        ...x.mine.map((g) =>
          h(`div.wap-mine-item${g.ok ? '.ok' : ''}`, `${g.ok ? '✔' : '✘'} ${g.text}`),
        ),
      );
    }
  }
  draw(d);
  return { update: draw, destroy: () => cancelAnimationFrame(raf) };
}

function reveal(root: HTMLElement, d: V<'reveal'>, api: Api) {
  const { t, avatarEl, vibrate } = api;
  if (d.won) vibrate([80, 40, 80, 40, 200]);
  const winner = d.winner ? api.player(d.winner) : null;
  root.append(
    h(
      'div.p-center.wap-reveal',
      d.won
        ? h(
            'div.result-title.pop-in',
            d.first ? t('whoami.player.firstOf') : t('whoami.player.correct'),
          )
        : null,
      avatarEl(
        { color: d.color, avatar: d.face },
        { pose: d.won ? 'happy' : 'idle', scale: 5, hd: 4 },
      ),
      h('div.wap-name', d.name),
      d.won
        ? h('div.big', t('whoami.player.youWon', { n: d.points }))
        : h(
            'div.muted',
            winner ? t('whoami.player.othersToo', { n: d.solvers }) : t('whoami.player.nobody'),
          ),
      d.figures > 1 ? h('div.muted', t('whoami.player.score', { n: d.score })) : null,
    ),
  );
  return {};
}
