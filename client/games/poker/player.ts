import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, type Screens } from '/js/common/ui.js';
import { numberPad } from '/js/common/keypad.js';
import { fmtAnswer } from '/js/common/i18n.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import type {
  PokerAction,
  PokerHandInfo,
  PokerPlayerView,
  PokerTypes,
} from '/shared/games/poker.js';

type Api = PlayerApi<PokerTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<PokerTypes, 'playerEvent'>;
type View = PokerPlayerView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/poker/poker.css');

export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(root, api, SCREENS, { fallback: SCREENS.wait });
}

function stats(d: PokerHandInfo, api: Api) {
  const { t, fmt } = api;
  const stat = (l: string, v: string) => h('div.pkp-stat', h('div.l', l), h('div.v', v));
  return h(
    'div.pkp-top',
    stat(t('poker.player.chips'), fmt(d.chips)),
    stat(t('poker.player.pot'), fmt(d.pot)),
    stat(t('poker.player.bet'), d.bet ? fmt(d.bet) : '–'),
  );
}

function hintList(d: PokerHandInfo, api: Api) {
  return h(
    'div.pkp-hints',
    d.hints.map((x, i) => h('div.pkp-hint', h('b', api.t('poker.hint', { n: i + 1 })), x)),
  );
}

function timerBar(endsAt: number, api: Api) {
  const fill = h('div');
  const el = h('div.pkp-timer', fill);
  const total = Math.max(1, endsAt - api.serverNow());
  let raf = 0;
  const loop = () => {
    const left = Math.max(0, endsAt - api.serverNow());
    fill.style.width = `${(left / total) * 100}%`;
    fill.style.background =
      left / total < 0.25 ? 'var(--red)' : left / total < 0.5 ? 'var(--yellow)' : 'var(--cyan)';
    if (left > 0) raf = requestAnimationFrame(loop);
  };
  loop();
  return { el, stop: () => cancelAnimationFrame(raf) };
}

// ------------------------------------------------------------------ screens

function intro(root: HTMLElement, data: V<'intro'>, api: Api) {
  const { t, gameIcon, fmt } = api;
  root.append(
    h(
      'div.p-center.pkp',
      gameIcon('poker', 80),
      h('div.qp-big', t('poker.name')),
      h(
        'div.panel',
        h(
          'ol.qp-rules',
          [1, 2, 3, 4].map((n) => h('li', t(`poker.intro.rule${n}`))),
        ),
      ),
      h('div.chip', `${fmt(data.startChips)} ${t('poker.player.chips')}`),
    ),
  );
  return {};
}

function guess(root: HTMLElement, data: V<'guess'>, api: Api) {
  const { t, fmt, vibrate } = api;
  const wrap = h('div.pkp');
  root.append(wrap);
  let timer: ReturnType<typeof timerBar> | null = null;
  let timerEnds: number | null = null;
  // created once per screen: every guess re-sends the view to all players, and a fresh pad
  // would wipe what the others are still typing
  let pad: ReturnType<typeof numberPad> | null = null;
  function draw(d: V<'guess'>) {
    clear(wrap);
    if (!timer || timerEnds !== d.endsAt) {
      timer?.stop();
      timer = timerBar(d.endsAt, api);
      timerEnds = d.endsAt;
    }
    api.attention(d.guess != null ? null : { key: d.key, endsAt: d.endsAt });
    wrap.append(stats(d, api), timer.el, h('div.pkp-q', d.question));
    if (d.guess != null) {
      wrap.append(
        h(
          'div.p-center',
          h('div.qp-big.pop-in', t('poker.player.guessSent')),
          h(
            'div.pkp-hand',
            h('div.l', t('poker.player.yourGuess')),
            h('div.v', `${fmtAnswer(d.guess, d.year)}${d.unit ? ` ${d.unit}` : ''}`),
          ),
        ),
      );
      return;
    }
    pad ??= numberPad({
      unit: d.unit,
      grouping: !d.year,
      sendLabel: t('quiz.player.send'),
      vibrate,
      onSubmit: (v) => {
        vibrate([30, 30, 60]);
        api.send({ a: 'guess', value: v });
      },
    });
    wrap.append(pad.el);
  }
  draw(data);
  return { update: draw, destroy: () => timer?.stop() };
}

function bet(root: HTMLElement, data: V<'bet'>, api: Api) {
  const { t, fmt, vibrate } = api;
  const wrap = h('div.pkp');
  root.append(wrap);
  let timer: ReturnType<typeof timerBar> | null = null;
  let raiseTo: number | null = null;
  let lastSeq: string | null = null;

  function draw(d: V<'bet'>) {
    timer?.stop();
    timer = null;
    clear(wrap);
    // 📳 your turn to bet: buzz now and shortly before the time is up
    api.attention(
      d.myTurn && !d.folded && !d.allIn
        ? { key: `${d.key}:${d.seq}`, endsAt: d.endsAt, turn: true }
        : null,
    );
    wrap.append(stats(d, api));
    if (d.myTurn && d.endsAt) {
      timer = timerBar(d.endsAt, api);
      wrap.append(timer.el);
    }
    wrap.append(
      h('div.pkp-q', d.question),
      h(
        'div.pkp-hand',
        h('div.l', t('poker.player.yourGuess')),
        h(
          'div.v',
          d.guess != null ? `${fmtAnswer(d.guess, d.year)}${d.unit ? ` ${d.unit}` : ''}` : '–',
        ),
      ),
      hintList(d, api),
    );
    if (d.error) wrap.append(h('div.pkp-err', t(`poker.player.errors.${d.error}`)));

    if (d.folded) {
      wrap.append(h('div.pkp-msg', t('poker.player.folded')));
      return;
    }
    if (d.allIn) {
      wrap.append(h('div.qp-big', t('poker.player.isAllIn')));
      return;
    }
    if (!d.myTurn) {
      const who = d.turnPid ? api.player(d.turnPid)?.name : null;
      wrap.append(
        h(
          'div.pkp-msg.blink',
          who ? t('poker.player.waitFor', { name: who }) : t('poker.player.waitReveal'),
        ),
      );
      return;
    }
    // ---- my turn
    if (d.seq !== lastSeq) {
      lastSeq = d.seq;
      raiseTo = null;
    }
    const o = d.options;
    if (!o) return;
    wrap.append(h('div.pkp-turn', t('poker.player.yourTurn')));
    const actions = h('div.pkp-actions');
    const act = (action: PokerAction, amount?: number) => {
      vibrate(20);
      api.send({ a: 'act', action, amount });
    };
    actions.append(h('button.btn.red', { onclick: () => act('fold') }, t('poker.player.fold')));
    if (o.canCheck)
      actions.append(
        h('button.btn.cyan', { onclick: () => act('check') }, t('poker.player.check')),
      );
    else
      actions.append(
        h(
          'button.btn.cyan',
          { onclick: () => act('call') },
          o.toCall >= o.chips
            ? t('poker.player.allin', { n: fmt(o.chips) })
            : t('poker.player.call', { n: fmt(o.toCall) }),
        ),
      );

    if (o.canRaise && o.maxTarget > o.highest) {
      let target = raiseTo ?? o.minTarget;
      const amt = h('div.amt');
      const step = Math.max(1, d.bb);
      const raiseBtn = h('button.btn.yellow.block');
      const set = (v: number) => {
        target = Math.max(o.minTarget, Math.min(o.maxTarget, Math.round(v)));
        raiseTo = target;
        amt.textContent = fmt(target);
        raiseBtn.textContent =
          target >= o.maxTarget
            ? t('poker.player.allin', { n: fmt(o.maxTarget) })
            : t('poker.player.raise', { n: fmt(target) });
      };
      set(target);
      const potAfterCall = d.pot + o.toCall;
      actions.append(
        h(
          'div.pkp-raise',
          h(
            'div.pkp-raise-row',
            h('button.btn.ghost.icon', { onclick: () => set(target - step) }, '−'),
            amt,
            h('button.btn.ghost.icon', { onclick: () => set(target + step) }, '+'),
          ),
          h(
            'div.pkp-quick',
            h('button.btn.ghost', { onclick: () => set(o.minTarget) }, t('poker.player.min')),
            h(
              'button.btn.ghost',
              { onclick: () => set(o.highest + potAfterCall / 2) },
              t('poker.player.halfPot'),
            ),
            h(
              'button.btn.ghost',
              { onclick: () => set(o.highest + potAfterCall) },
              t('poker.player.pot'),
            ),
            h('button.btn.red', { onclick: () => set(o.maxTarget) }, 'ALL-IN'),
          ),
          raiseBtn,
        ),
      );
      raiseBtn.addEventListener('click', () =>
        target >= o.maxTarget ? act('allin') : act('raise', target),
      );
    }
    wrap.append(actions);
  }
  draw(data);
  return { update: draw, destroy: () => timer?.stop() };
}

function result(root: HTMLElement, data: V<'result'>, api: Api) {
  const { t, fmt, vibrate } = api;
  if (data.won > 0) vibrate([60, 40, 60, 40, 200]);
  root.append(
    h(
      'div.p-center.pkp',
      data.won > 0 ? h('div.qp-points.pop-in', `+${fmt(data.won)}`) : null,
      h(
        'div.qp-big',
        data.won > 0 ? t('poker.player.won', { n: fmt(data.won) }) : t('poker.player.lost'),
      ),
      h(
        'div.panel.qp-result',
        h('div', t('poker.answer')),
        h('div.v', `${fmtAnswer(data.answer, data.year)}${data.unit ? ` ${data.unit}` : ''}`),
        h('div', t('poker.player.yourGuess')),
        h('div.v', data.guess != null ? fmtAnswer(data.guess, data.year) : '–'),
        h('div', t('poker.player.chips')),
        h('div.v', fmt(data.chips)),
      ),
    ),
  );
  return {};
}

const msg = (key: string) => (root: HTMLElement, data: View, api: Api) => {
  root.append(h('div.p-center', h('div.muted', api.t(key))));
  return {};
};

const SCREENS = {
  intro,
  guess,
  bet,
  result,
  out: (root, data, api) => {
    root.append(
      h('div.p-center', api.emojiImg('💸', 96), h('div.qp-big', api.t('poker.player.out'))),
    );
    return {};
  },
  watch: msg('poker.player.watch'),
  wait: msg('poker.player.wait'),
} satisfies Screens<View, Api>;
