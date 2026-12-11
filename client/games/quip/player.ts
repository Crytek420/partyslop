import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';
import { textEntry } from '/js/common/textinput.js';
import { promptEl } from './host.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import type { QuipAudienceView, QuipPlayerView, QuipTypes } from '/shared/games/quip.js';

type Api = PlayerApi<QuipTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<QuipTypes, 'playerEvent'>;
type View = QuipPlayerView | QuipAudienceView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/quip/quip.css');

const LETTERS = 'ABCDEFGHIJKLMNOP';

/** Phone of "Pointen Duell" (also used by the audience). */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, write, vote, result, scores },
    {
      fallback: (r) =>
        playerMessage(r, api.t(api.audience ? 'quip.player.audienceWait' : 'common.wait')),
    },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  return playerIntro(root, api, {
    game: 'quip',
    rules: [1, 2, 3].map((n) => t(`quip.intro.rule${n}`)),
  });
}

function write(root: HTMLElement, d: V<'write'>, api: Api) {
  const { t, vibrate } = api;
  const bar = timerBar();
  const top = h('div.g-top');
  const body = h('div.g-col');
  root.append(h('div.g-col.qpp', top, bar.el, body));
  let shown: number | 'done' | null = null;
  const draw = (x: V<'write'>) => {
    bar.set(x.endsAt);
    clear(top).append(
      h('span', x.final ? t('quip.final') : t('common.round', { n: x.round, total: x.rounds })),
      x.current
        ? h('span', t('quip.player.promptOf', { n: x.answered + 1, total: x.count }))
        : h('span'),
    );
    api.attention(x.current ? { key: x.key, endsAt: x.endsAt } : null);
    const sig = x.current ? x.current.i : 'done';
    if (sig === shown) return;
    shown = sig;
    clear(body);
    if (!x.current) {
      body.append(
        h('div.p-center', h('div.qp-big', '✔'), h('div.muted.blink', t('quip.player.allDone'))),
      );
      return;
    }
    const i = x.current.i;
    const entry = textEntry({
      placeholder: t('quip.player.placeholder'),
      max: x.max,
      multiline: true,
      sendLabel: t('quip.player.send'),
      vibrate,
      deadline: x.endsAt,
      onSubmit: (text) => api.send({ a: 'answer', i, text }),
    });
    body.append(promptEl(x.current.prompt, null, 'qpp-prompt'), entry.el);
    entry.focus();
  };
  draw(d);
  return { update: draw, destroy: () => bar.stop() };
}

function vote(root: HTMLElement, d: V<'vote'>, api: Api) {
  const { t, vibrate } = api;
  const bar = timerBar();
  const list = h('div.choices');
  const status = h('div.muted.center');
  root.append(h('div.g-col.qpp', bar.el, promptEl(d.prompt, null, 'qpp-prompt'), list, status));
  let mine = d.vote;
  const draw = (x: V<'vote'>) => {
    bar.set(x.endsAt);
    if (x.vote != null) mine = x.vote;
    if (mine != null && x.options[mine]?.censored) mine = null;
    clear(list);
    api.attention(x.canVote && mine == null ? { key: x.key, endsAt: x.endsAt } : null);
    if (!x.canVote && !api.audience) {
      list.append(h('div.p-center', h('div.big', t('quip.player.yourDuel'))));
      return;
    }
    list.append(h('div.lbl', t(x.final ? 'quip.player.pickFinal' : 'quip.player.pick')));
    x.options.forEach((o, i) => {
      if (o.text == null && !o.censored) return;
      list.append(
        h(
          `button.card.choice${mine === o.id ? '.on' : ''}`,
          {
            disabled: o.censored || x.mine === i || mine != null,
            onclick: () => {
              mine = o.id;
              vibrate(20);
              api.send({ a: 'vote', id: o.id });
              draw(x);
            },
          },
          h('span.ck', LETTERS[i]),
          h('span.grow', o.censored ? t('quip.censored') : o.text),
          x.mine === i ? h('span.chip', t('quip.player.mine')) : null,
        ),
      );
    });
    status.textContent = mine != null ? t('quip.player.voted') : '';
  };
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'voted') mine = e.id;
    },
    destroy: () => bar.stop(),
  };
}

function result(root: HTMLElement, d: V<'result'>, api: Api) {
  const { t, vibrate } = api;
  // players get their points, the audience only sees the result
  const mine = 'mine' in d ? d.mine : null;
  if (mine) vibrate([50, 30, 50]);
  const best = d.options[0];
  root.append(
    h(
      'div.p-center.qpp',
      mine != null && !api.audience
        ? h(`div.qp-points.pop-in${mine ? '' : '.zero'}`, `+${mine}`)
        : null,
      promptEl(d.prompt, best?.text || null, 'qpp-prompt'),
      d.sweep ? h('div.qp-big', t('quip.pointe')) : null,
    ),
  );
  return {};
}

function scores(root: HTMLElement, d: V<'scores'>, api: Api) {
  const { t } = api;
  root.append(
    h(
      'div.p-center',
      d.rank ? h('div.qp-big', t('quiz.player.rank', { rank: d.rank, total: d.players })) : null,
      h('div.title', t('quiz.player.total', { n: d.score ?? 0 })),
      h('div.muted.blink', t('common.wait')),
    ),
  );
  return {};
}
