import { h, clear, append } from '/js/common/dom.js';
import type { TextEntry } from '/js/common/textinput.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';
import { textEntry } from '/js/common/textinput.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import type { BluffAudienceView, BluffPlayerView, BluffTypes } from '/shared/games/bluff.js';

type Api = PlayerApi<BluffTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<BluffTypes, 'playerEvent'>;
type View = BluffPlayerView | BluffAudienceView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;
/** The write screen of a player (the audience only watches). */
type PlayerWrite = Extract<V<'write'>, { lie: unknown }>;

useCss('/games/bluff/bluff.css');

const LETTERS = 'ABCDEFGHIJKLMNOP';

/** Phone of "Lügenbaron" (also used by the audience: api.audience). */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, write, vote, reveal, scores },
    { fallback: wait },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  return playerIntro(root, api, {
    game: 'bluff',
    rules: [
      t('bluff.intro.rule2'),
      t('bluff.intro.rule3', { truth: d.points.truth }),
      t('bluff.intro.rule4', { fooled: d.points.fooled }),
    ],
  });
}

const wait = (root: HTMLElement, d: View, api: Api) => playerMessage(root, api.t('common.wait'));

function top(
  api: Api,
  d: { endsAt: number; round: number; rounds: number; mult: number; q: string },
) {
  const bar = timerBar();
  bar.set(d.endsAt);
  return {
    bar,
    el: h(
      'div.g-col.bl-p',
      h(
        'div.g-top',
        h('span', api.t('common.round', { n: d.round, total: d.rounds })),
        d.mult > 1 ? h('span.bl-x2', 'x2') : null,
      ),
      bar.el,
      h('div.g-prompt', d.q),
    ),
  };
}

function write(root: HTMLElement, d: V<'write'>, api: Api) {
  const { t, vibrate } = api;
  const { bar, el } = top(api, d);
  root.append(el);
  if (api.audience) {
    el.append(h('div.p-center', h('div.muted.blink', t('bluff.player.audienceWrite'))));
    return { destroy: () => bar.stop() };
  }
  const box = h('div.col');
  el.append(box);
  let entry: TextEntry | null = null;
  const draw = (x: PlayerWrite) => {
    api.attention(x.lie ? null : { key: x.key, endsAt: x.endsAt });
    // still writing: keep the field (text, focus, open keyboard) through view updates
    if (!x.lie && entry) {
      entry.setDeadline(x.endsAt);
      return;
    }
    clear(box);
    if (x.lie) {
      entry = null;
      box.append(
        h('div.panel.center', h('div.muted', t('bluff.player.yourLie')), h('div.big', x.lie)),
        h('div.muted.blink.center', t('common.waitOthers')),
      );
      return;
    }
    entry = textEntry({
      placeholder: t('bluff.player.placeholder'),
      max: x.max,
      sendLabel: t('bluff.player.send'),
      vibrate,
      deadline: x.endsAt,
      onSubmit: (text) => api.send({ a: 'lie', text }),
    });
    box.append(entry.el);
    entry.focus();
  };
  draw(d as PlayerWrite);
  return {
    update: (x: V<'write'>) => draw(x as PlayerWrite),
    onEvent(e: Ev) {
      if (e.e === 'truth' && entry) {
        vibrate([40, 40, 40]);
        entry.setError(t('bluff.player.isTruth'));
      }
    },
    destroy: () => bar.stop(),
  };
}

function vote(root: HTMLElement, d: V<'vote'>, api: Api) {
  const { t, vibrate } = api;
  const { bar, el } = top(api, d);
  root.append(el);
  const list = h('div.choices');
  const status = h('div.muted.center');
  el.append(
    h('div.lbl', t(api.audience ? 'bluff.player.audienceVote' : 'bluff.player.pickTruth')),
    list,
    status,
  );
  let mine = d.vote;
  const draw = (x: V<'vote'>) => {
    if (x.vote != null) mine = x.vote;
    else if (!api.audience) mine = null;
    // a censored answer disappears together with its votes
    if (!x.options.some((o) => o.id === mine)) mine = null;
    clear(list);
    x.options.forEach((o, idx) => {
      list.append(
        h(
          `button.card.choice${mine === o.id ? '.on' : ''}`,
          {
            disabled: ('mine' in o && o.mine) || mine != null,
            onclick: () => {
              mine = o.id;
              vibrate(20);
              api.send({ a: 'vote', id: o.id });
              draw(x);
            },
          },
          h('span.ck', LETTERS[idx]),
          h('span.grow', o.text),
          'mine' in o && o.mine ? h('span.chip', t('bluff.player.mine')) : null,
        ),
      );
    });
    status.textContent = mine != null ? t('bluff.player.voted') : '';
    api.attention(mine != null ? null : { key: x.key, endsAt: x.endsAt });
  };
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'voted') {
        mine = e.id;
      }
    },
    destroy: () => bar.stop(),
  };
}

function reveal(root: HTMLElement, d: V<'reveal'>, api: Api) {
  const { t, vibrate, points } = api;
  const names = (pids: string[]) => pids.map((p) => api.player(p).name).join(', ');
  const box = h('div.p-center.bl-p');
  // players get their own result, the audience only the truth
  if ('points' in d) {
    if (d.points > 0) vibrate([50, 30, 50]);
    box.append(
      h(`div.qp-points.pop-in${d.points ? '' : '.zero'}`, `+${d.points}`),
      h('div.muted', points(d.points)),
    );
    if (d.foundTruth) box.append(h('div.qp-big', t('bluff.player.foundTruth')));
    else if (d.votedFor)
      box.append(
        h('div.bl-fell-p', t('bluff.player.fellFor', { names: names(d.votedFor.authors) })),
      );
    box.append(
      h(
        'div.big',
        d.fooled.length === 0
          ? t('bluff.player.fooledNone')
          : d.fooled.length === 1
            ? t('bluff.player.fooledOne')
            : t('bluff.player.fooled', { n: d.fooled.length }),
      ),
    );
  }
  append(box, [
    h('div.panel.center', h('div.muted', t('bluff.player.truthWas')), h('div.big', d.truth)),
    d.info ? h('div.muted', d.info) : null,
  ]);
  root.append(box);
  return {};
}

function scores(root: HTMLElement, d: V<'scores'>, api: Api) {
  const { t } = api;
  root.append(
    h(
      'div.p-center',
      d.rank ? h('div.qp-big', t('quiz.player.rank', { rank: d.rank, total: d.players })) : null,
      h('div.title', t('quiz.player.total', { n: d.score ?? 0 })),
      d.delta ? h('div.qp-points.pop-in', `+${d.delta}`) : null,
      h('div.muted.blink', t('common.wait')),
    ),
  );
  return {};
}
