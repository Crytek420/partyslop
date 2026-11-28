import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';
import { textEntry } from '/js/common/textinput.js';

useCss('/games/bluff/bluff.css');

const LETTERS = 'ABCDEFGHIJKLMNOP';

/** Phone of "Lügenbaron" (also used by the audience: api.audience). */
export function mount(root, api) {
  return screenRouter(root, api, { intro, write, vote, reveal, scores }, { fallback: wait });
}

function intro(root, d, api) {
  const { t } = api;
  return playerIntro(root, api, { icon: '🤥', rules: [t('bluff.intro.rule2'), t('bluff.intro.rule3', { truth: d.points.truth }), t('bluff.intro.rule4', { fooled: d.points.fooled })] });
}

const wait = (root, d, api) => playerMessage(root, api.t('common.wait'));

function top(api, d) {
  const bar = timerBar();
  bar.set(d.endsAt);
  return { bar, el: h('div.g-col.bl-p', h('div.g-top', h('span', api.t('common.round', { n: d.round, total: d.rounds })), d.mult > 1 ? h('span.bl-x2', 'x2') : null), bar.el, h('div.g-prompt', d.q)) };
}

function write(root, d, api) {
  const { t, vibrate } = api;
  const { bar, el } = top(api, d);
  root.append(el);
  if (api.audience) {
    el.append(h('div.p-center', h('div.muted.blink', t('bluff.player.audienceWrite'))));
    return { destroy: () => bar.stop() };
  }
  const box = h('div.col');
  el.append(box);
  let entry = null;
  const draw = (x) => {
    clear(box);
    if (x.lie) {
      entry = null;
      box.append(h('div.panel.center', h('div.muted', t('bluff.player.yourLie')), h('div.big', x.lie)), h('div.muted.blink.center', t('common.waitOthers')));
      return;
    }
    entry = textEntry({ placeholder: t('bluff.player.placeholder'), max: x.max, sendLabel: t('bluff.player.send'), vibrate, onSubmit: (text) => api.send({ a: 'lie', text }) });
    box.append(entry.el);
    entry.focus();
  };
  draw(d);
  return {
    update: draw,
    onEvent(e) {
      if (e.e === 'truth' && entry) {
        vibrate([40, 40, 40]);
        entry.setError(t('bluff.player.isTruth'));
      }
    },
    destroy: () => bar.stop(),
  };
}

function vote(root, d, api) {
  const { t, vibrate } = api;
  const { bar, el } = top(api, d);
  root.append(el);
  const list = h('div.choices');
  const status = h('div.muted.center');
  el.append(h('div.lbl', t(api.audience ? 'bluff.player.audienceVote' : 'bluff.player.pickTruth')), list, status);
  let mine = d.vote;
  const draw = (x) => {
    if (x.vote != null) mine = x.vote;
    else if (!api.audience) mine = null;
    // a censored answer disappears together with its votes
    if (!x.options.some((o) => o.id === mine)) mine = null;
    clear(list);
    x.options.forEach((o) => {
      const idx = x.options.indexOf(o);
      list.append(h(`button.card.choice${mine === o.id ? '.on' : ''}`, {
        disabled: o.mine || mine != null,
        onclick: () => {
          mine = o.id;
          vibrate(20);
          api.send({ a: 'vote', id: o.id });
          draw(x);
        },
      }, h('span.ck', LETTERS[idx]), h('span.grow', o.text), o.mine ? h('span.chip', t('bluff.player.mine')) : null));
    });
    status.textContent = mine != null ? t('bluff.player.voted') : '';
  };
  draw(d);
  return {
    update: draw,
    onEvent(e) { if (e.e === 'voted') { mine = e.id; } },
    destroy: () => bar.stop(),
  };
}

function reveal(root, d, api) {
  const { t, vibrate, points } = api;
  const names = (pids) => pids.map((p) => api.player(p).name).join(', ');
  const box = h('div.p-center.bl-p');
  if (!api.audience) {
    if (d.points > 0) vibrate([50, 30, 50]);
    box.append(h(`div.qp-points.pop-in${d.points ? '' : '.zero'}`, `+${d.points}`), h('div.muted', points(d.points)));
    if (d.foundTruth) box.append(h('div.qp-big', t('bluff.player.foundTruth')));
    else if (d.votedFor) box.append(h('div.bl-fell-p', t('bluff.player.fellFor', { names: names(d.votedFor.authors) })));
    box.append(h('div.big', d.fooled.length === 0 ? t('bluff.player.fooledNone') : d.fooled.length === 1 ? t('bluff.player.fooledOne') : t('bluff.player.fooled', { n: d.fooled.length })));
  }
  box.append(h('div.panel.center', h('div.muted', t('bluff.player.truthWas')), h('div.big', d.truth)), d.info ? h('div.muted', d.info) : null);
  root.append(box);
  return {};
}

function scores(root, d, api) {
  const { t } = api;
  root.append(h('div.p-center',
    d.rank ? h('div.qp-big', t('quiz.player.rank', { rank: d.rank, total: d.players })) : null,
    h('div.title', t('quiz.player.total', { n: d.score ?? 0 })),
    d.delta ? h('div.qp-points.pop-in', `+${d.delta}`) : null,
    h('div.muted.blink', t('common.wait'))));
  return {};
}
