import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, type Screens } from '/js/common/ui.js';
import { numberPad } from '/js/common/keypad.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import type { SongCard, SongPlayerView, SongResult, SongTypes } from '/shared/games/songs.js';

type Api = PlayerApi<SongTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<SongTypes, 'playerEvent'>;
type View = SongPlayerView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/songs/songs.css');

export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(root, api, SCREENS, { fallback: SCREENS.wait });
}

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

const songCard = (c: SongCard, cls = '') =>
  h(`div.sqp-card${cls}`, h('div.y', String(c.year)), h('div.s', `${c.artist} – ${c.title}`));

/** "Song erkannt?" form – kept outside of re-renders so typing isn't interrupted. */
function nameForm(api: Api, onSent?: () => void) {
  const { t } = api;
  const title = h('input.input', {
    placeholder: t('songs.player.title'),
    autocomplete: 'off',
    maxlength: '60',
  });
  const artist = h('input.input', {
    placeholder: t('songs.player.artist'),
    autocomplete: 'off',
    maxlength: '60',
  });
  const el = h(
    'details.sqp-name',
    h('summary', api.emojiImg('🎤', 16), ` ${t('songs.player.nameIt')}`),
    title,
    artist,
    h(
      'button.btn.small.cyan',
      {
        onclick: () => {
          if (!title.value.trim() && !artist.value.trim()) return;
          api.vibrate(20);
          api.send({ a: 'name', title: title.value, artist: artist.value });
          onSent?.();
        },
      },
      t('songs.player.sendName'),
    ),
  );
  return el;
}

function topBar(d: V<'place'> | V<'year'> | V<'reveal'>, api: Api) {
  const { t } = api;
  return h(
    'div.sqp-top',
    h('span', t('songs.round', { n: d.round, total: d.rounds })),
    h(
      'span.sqp-tokens',
      api.emojiImg('🪙', 16),
      ` ${d.tokens}`,
      d.mode === 'year' ? ` · ${api.points(d.points)}` : '',
    ),
  );
}

// ------------------------------------------------------------------ screens

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t, gameIcon } = api;
  const rules =
    d.mode === 'timeline'
      ? [1, 2, 3, 4].map((n) => t(`songs.intro.timeline${n}`, { target: d.target }))
      : [1, 2, 3].map((n) => t(`songs.intro.year${n}`));
  root.append(
    h(
      'div.p-center.sqp',
      gameIcon('songs', 80),
      h('div.qp-big', t('songs.name')),
      h(
        'div.panel',
        h(
          'ol.qp-rules',
          rules.map((r) => h('li', r)),
        ),
      ),
      d.timeline?.length
        ? h(
            'div',
            h('div.sqp-head', t('songs.player.start')),
            d.timeline.map((c) => songCard(c)),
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
  let named = data.named;
  const form = nameForm(api, () => {
    named = true;
    draw(data);
  });
  let selected: number | null = null;

  function draw(d: V<'place'>) {
    clear(wrap);
    wrap.append(topBar(d, api), timer.el);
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
            t('songs.player.buy', { n: d.costs.buy }),
          ),
          h(
            'button.btn.ghost',
            {
              disabled: d.tokens < d.costs.decade || d.decade != null,
              onclick: () => api.send({ a: 'decade' }),
            },
            t('songs.player.decade', { n: d.costs.decade }),
          ),
        ),
      );
    }
    if (d.decade != null)
      wrap.append(h('div.sqp-decade', t('songs.player.decadeHint', { d: d.decade })));
    wrap.append(
      h(
        'div.sqp-head',
        `${t('songs.player.yourTimeline')} · ${t('songs.player.target', { n: d.target })}`,
      ),
    );
    const tl = h('div.sqp-tl');
    const ghost = h('div.sqp-card.ghost', h('div.y', '?'), h('div.s', '♪ ♪ ♪'));
    for (let i = 0; i <= d.timeline.length; i++) {
      if (done) {
        if (d.placed === i) tl.append(ghost);
      } else {
        const label =
          d.timeline.length === 0
            ? t('songs.player.placeHere')
            : i === 0
              ? `▲ ${t('songs.player.before')}`
              : i === d.timeline.length
                ? `▼ ${t('songs.player.later')}`
                : `◆ ${t('songs.player.placeHere')}`;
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
      if (i < d.timeline.length) tl.append(songCard(d.timeline[i]));
    }
    wrap.append(tl);
    if (done) wrap.append(h('div.sqp-msg.blink', t('songs.player.placed')));
    else if (selected !== null) {
      wrap.append(
        h(
          'button.btn.block.green.sqp-confirm',
          {
            onclick: () => {
              vibrate([30, 30, 60]);
              api.send({ a: 'place', slot: selected! });
            },
          },
          t('songs.player.confirm'),
        ),
      );
    }
    // below the timeline so the timeline stays the focus
    if (named) wrap.append(h('div.sqp-msg', t('songs.player.nameSent')));
    else wrap.append(form);
  }
  draw(data);
  return {
    update(d: V<'place'>) {
      data = d;
      if (d.named) named = true;
      draw(d);
    },
    destroy: () => timer.stop(),
  };
}

function year(root: HTMLElement, data: V<'year'>, api: Api) {
  const { t, vibrate } = api;
  const wrap = h('div.sqp');
  root.append(wrap);
  const timer = timerBar(data.endsAt, api);
  let named = data.named;
  const form = nameForm(api, () => {
    named = true;
    draw(data);
  });
  const pad = numberPad({
    sendLabel: t('songs.player.send'),
    allowNeg: false,
    allowDec: false,
    grouping: false,
    maxLen: 4,
    vibrate,
    onSubmit: (v) => {
      vibrate([30, 30, 60]);
      api.send({ a: 'year', value: v });
    },
  });
  function draw(d: V<'year'>) {
    clear(wrap);
    wrap.append(topBar(d, api), timer.el);
    api.attention(d.guess != null ? null : { key: d.key, endsAt: d.endsAt });
    if (d.decade != null)
      wrap.append(h('div.sqp-decade', t('songs.player.decadeHint', { d: d.decade })));
    else if (d.guess == null)
      wrap.append(
        h(
          'div.sqp-joker',
          h('div'),
          h(
            'button.btn.ghost',
            { disabled: d.tokens < d.costs.decade, onclick: () => api.send({ a: 'decade' }) },
            t('songs.player.decade', { n: d.costs.decade }),
          ),
        ),
      );
    if (named) wrap.append(h('div.sqp-msg', t('songs.player.nameSent')));
    else wrap.append(form);
    if (d.guess != null) {
      wrap.append(
        h(
          'div.p-center',
          h('div.qp-big.pop-in', t('songs.player.guessSent')),
          h('div.qp-points', String(d.guess)),
        ),
      );
    } else {
      wrap.append(h('div.sqp-head', t('songs.player.yourYear')), pad.el);
    }
  }
  draw(data);
  return {
    update(d: V<'year'>) {
      data = d;
      if (d.named) named = true;
      draw(d);
    },
    destroy: () => timer.stop(),
  };
}

function reveal(root: HTMLElement, d: V<'reveal'>, api: Api) {
  const { t, vibrate } = api;
  const r: Partial<SongResult> = d.result || {};
  if (r.correct) vibrate([60, 40, 120]);
  const box = h('div.sqp');
  box.append(
    topBar(d, api),
    h(
      'div.p-center',
      h(
        `div.qp-big.pop-in`,
        d.mode === 'timeline'
          ? r.correct
            ? t('songs.player.correct')
            : t('songs.player.wrong')
          : t('songs.player.points', { n: r.points || 0 }),
      ),
      songCard(d.song, '.new'),
      d.mode === 'year' && r.guess != null
        ? h('div.muted', t('songs.player.yourGuess', { y: r.guess }))
        : null,
      r.token ? h('div.chip', t('songs.player.token')) : null,
    ),
  );
  if (d.mode === 'timeline') {
    box.append(
      h('div.sqp-head', `${t('songs.player.yourTimeline')} (${d.timeline.length}/${d.target})`),
      h(
        'div.sqp-tl',
        d.timeline.map((c) => songCard(c, c.key === d.song.key ? '.new' : '')),
      ),
    );
  }
  root.append(box);
  return {};
}

const SCREENS = {
  intro,
  place,
  year,
  reveal,
  wait: (root: HTMLElement, d: View, api: Api) => {
    root.append(h('div.p-center', h('div.muted.blink', api.t('songs.player.wait'))));
    return {};
  },
} satisfies Screens<View, Api>;
