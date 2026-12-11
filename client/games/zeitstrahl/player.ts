import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, type Screens } from '/js/common/ui.js';
import { numberPad } from '/js/common/keypad.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import type { ZeitCard, ZeitPlayerView, ZeitResult, ZeitTypes } from '/shared/games/zeitstrahl.js';

type Api = PlayerApi<ZeitTypes>;
type Ev = GamePart<ZeitTypes, 'playerEvent'>;
type View = ZeitPlayerView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

// the Song Quiz phone layout (sqp-*), plus what differs
useCss('/games/songs/songs.css');
useCss('/games/zeitstrahl/zeitstrahl.css');

export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(root, api, SCREENS, { fallback: SCREENS.wait });
}

/** 1939 → "1939", −44 → "44 v. Chr." */
const yearText = (api: Api, y: number) => (y < 0 ? api.t('zeitstrahl.bc', { y: -y }) : String(y));

function timerBar(endsAt: number, api: Api) {
  const fill = h('div');
  const el = h('div.sqp-timer', fill);
  const total = Math.max(1, endsAt - api.serverNow());
  let raf = 0;
  const loop = () => {
    const left = Math.max(0, endsAt - api.serverNow());
    fill.style.width = `${(left / total) * 100}%`;
    fill.style.background =
      left / total < 0.2 ? 'var(--red)' : left / total < 0.5 ? 'var(--yellow)' : 'var(--cyan)';
    if (left > 0) raf = requestAnimationFrame(loop);
  };
  loop();
  return { el, stop: () => cancelAnimationFrame(raf) };
}

const eventCard = (api: Api, c: ZeitCard, cls = '') =>
  h(`div.sqp-card.zsp-card${cls}`, h('div.y', yearText(api, c.year)), h('div.s', c.text));

function topBar(d: V<'place'> | V<'reveal'>, api: Api) {
  return h(
    'div.sqp-top',
    h('span', api.t('zeitstrahl.round', { n: d.round, total: d.rounds })),
    h('span.sqp-tokens', api.emojiImg('🪙', 16), ` ${d.tokens}`),
  );
}

/** "Jahr genau?" – kept outside of re-renders so typing isn't interrupted. */
function guessForm(api: Api) {
  const { t, vibrate } = api;
  let bc = false;
  const bcBtn = h(
    'button.btn.small.ghost.zsp-bc',
    {
      onclick: () => {
        bc = !bc;
        bcBtn.classList.toggle('on', bc);
      },
    },
    t('zeitstrahl.player.bc'),
  );
  const pad = numberPad({
    sendLabel: t('zeitstrahl.player.send'),
    allowNeg: false,
    allowDec: false,
    grouping: false,
    maxLen: 4,
    vibrate,
    onSubmit: (v) => {
      if (!v) return;
      vibrate([20, 20, 40]);
      api.send({ a: 'guess', year: bc ? -v : v });
    },
  });
  return h(
    'details.sqp-name.zsp-guess',
    h('summary', api.emojiImg('🎯', 16), ` ${t('zeitstrahl.player.guessIt')}`),
    bcBtn,
    pad.el,
  );
}

// ------------------------------------------------------------------ screens

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t, gameIcon } = api;
  root.append(
    h(
      'div.p-center.sqp',
      gameIcon('zeitstrahl', 80),
      h('div.qp-big', t('zeitstrahl.name')),
      h(
        'div.panel',
        h(
          'ol.qp-rules',
          [1, 2, 3, 4].map((n) => h('li', t(`zeitstrahl.intro.rule${n}`, { target: d.target }))),
        ),
      ),
      d.timeline.length
        ? h(
            'div',
            h('div.sqp-head', t('zeitstrahl.player.start')),
            d.timeline.map((c) => eventCard(api, c)),
          )
        : null,
    ),
  );
  return {};
}

function place(root: HTMLElement, data: V<'place'>, api: Api) {
  const { t, vibrate } = api;
  const wrap = h('div.sqp');
  root.append(wrap);
  const timer = timerBar(data.endsAt, api);
  const form = guessForm(api);
  let selected: number | null = null;

  function draw(d: V<'place'>) {
    clear(wrap);
    wrap.append(topBar(d, api), timer.el, h('div.zsp-event', d.event));
    const done = d.placed != null;
    api.attention(done ? null : { key: d.key, endsAt: d.endsAt });
    if (!done) {
      wrap.append(
        h(
          'div.sqp-joker',
          h(
            'button.btn.yellow',
            {
              disabled: d.tokens < d.costs.buy,
              onclick: () => {
                vibrate(30);
                api.send({ a: 'buy' });
              },
            },
            t('zeitstrahl.player.buy', { n: d.costs.buy }),
          ),
          h(
            'button.btn.ghost',
            {
              disabled: d.tokens < d.costs.decade || d.decade != null,
              onclick: () => api.send({ a: 'decade' }),
            },
            t('zeitstrahl.player.decade', { n: d.costs.decade }),
          ),
        ),
      );
    }
    if (d.decade != null)
      wrap.append(
        h(
          'div.sqp-decade',
          t('zeitstrahl.player.decadeHint', {
            from: yearText(api, d.decade || 1),
            to: yearText(api, d.decade + 9 || -1),
          }),
        ),
      );
    if (d.guess != null)
      wrap.append(
        h('div.sqp-msg', t('zeitstrahl.player.guessSent', { y: yearText(api, d.guess) })),
      );
    else if (!d.bought) wrap.append(form);

    wrap.append(
      h(
        'div.sqp-head',
        `${t('zeitstrahl.player.yourTimeline')} · ${t('zeitstrahl.player.target', { n: d.target })}`,
      ),
    );
    const tl = h('div.sqp-tl');
    const ghost = h('div.sqp-card.ghost.zsp-card', h('div.y', '?'), h('div.s', d.event));
    for (let i = 0; i <= d.timeline.length; i++) {
      if (done) {
        if (d.placed === i) tl.append(ghost);
      } else {
        const label =
          d.timeline.length === 0
            ? t('zeitstrahl.player.placeHere')
            : i === 0
              ? `▲ ${t('zeitstrahl.player.before')}`
              : i === d.timeline.length
                ? `▼ ${t('zeitstrahl.player.later')}`
                : `◆ ${t('zeitstrahl.player.placeHere')}`;
        tl.append(
          h(
            `button.sqp-slot${selected === i ? '.sel' : ''}`,
            {
              onclick: () => {
                selected = i;
                vibrate(10);
                draw(d);
              },
            },
            label,
          ),
        );
      }
      if (i < d.timeline.length) tl.append(eventCard(api, d.timeline[i]));
    }
    wrap.append(tl);
    if (done) wrap.append(h('div.sqp-msg.blink', t('zeitstrahl.player.placed')));
    else if (selected !== null)
      wrap.append(
        h(
          'button.btn.block.green.sqp-confirm',
          {
            onclick: () => {
              vibrate([30, 30, 60]);
              api.send({ a: 'place', slot: selected! });
            },
          },
          t('zeitstrahl.player.confirm'),
        ),
      );
  }
  draw(data);
  return {
    update(d: V<'place'>) {
      data = d;
      draw(d);
    },
    destroy: () => timer.stop(),
  };
}

function reveal(root: HTMLElement, d: V<'reveal'>, api: Api) {
  const { t, vibrate } = api;
  const r: Partial<ZeitResult> = d.result || {};
  if (r.correct) vibrate([60, 40, 120]);
  root.append(
    h(
      'div.sqp',
      topBar(d, api),
      h(
        'div.p-center',
        h(
          'div.qp-big.pop-in',
          r.correct ? t('zeitstrahl.player.correct') : t('zeitstrahl.player.wrong'),
        ),
        eventCard(api, d.card, '.new'),
        d.card.info ? h('div.muted.zsp-info', d.card.info) : null,
        r.guess != null
          ? h('div.muted', t('zeitstrahl.player.guessSent', { y: yearText(api, r.guess) }))
          : null,
        r.token ? h('div.chip', t('zeitstrahl.player.token')) : null,
      ),
      h(
        'div.sqp-head',
        `${t('zeitstrahl.player.yourTimeline')} (${d.timeline.length}/${d.target})`,
      ),
      h(
        'div.sqp-tl',
        d.timeline.map((c) => eventCard(api, c, c.key === d.card.key ? '.new' : '')),
      ),
    ),
  );
  return {};
}

const SCREENS = {
  intro,
  place,
  reveal,
  wait: (root: HTMLElement, _d: View, api: Api) => {
    root.append(h('div.p-center', h('div.muted.blink', api.t('zeitstrahl.player.wait'))));
    return {};
  },
} satisfies Screens<View, Api>;
