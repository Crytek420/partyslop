import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';
import { textEntry } from '/js/common/textinput.js';
import { promptEl } from './host.js';

useCss('/games/quip/quip.css');

const LETTERS = 'ABCDEFGHIJKLMNOP';

/** Phone of "Pointen Duell" (also used by the audience). */
export function mount(root, api) {
  return screenRouter(root, api, { intro, write, vote, result, scores }, { fallback: (r) => playerMessage(r, api.t(api.audience ? 'quip.player.audienceWait' : 'common.wait')) });
}

function intro(root, d, api) {
  const { t } = api;
  return playerIntro(root, api, { icon: '🎤', rules: [1, 2, 3].map((n) => t(`quip.intro.rule${n}`)) });
}

function write(root, d, api) {
  const { t, vibrate } = api;
  const bar = timerBar();
  const top = h('div.g-top');
  const body = h('div.g-col');
  root.append(h('div.g-col.qpp', top, bar.el, body));
  let shown = null;
  const draw = (x) => {
    bar.set(x.endsAt);
    clear(top).append(h('span', x.final ? t('quip.final') : t('common.round', { n: x.round, total: x.rounds })),
      x.current ? h('span', t('quip.player.promptOf', { n: x.answered + 1, total: x.count })) : h('span'));
    const sig = x.current ? x.current.i : 'done';
    if (sig === shown) return;
    shown = sig;
    clear(body);
    if (!x.current) {
      body.append(h('div.p-center', h('div.qp-big', '✔'), h('div.muted.blink', t('quip.player.allDone'))));
      return;
    }
    const i = x.current.i;
    const entry = textEntry({ placeholder: t('quip.player.placeholder'), max: x.max, multiline: true, sendLabel: t('quip.player.send'), vibrate, onSubmit: (text) => api.send({ a: 'answer', i, text }) });
    body.append(promptEl(x.current.prompt, null, 'qpp-prompt'), entry.el);
    entry.focus();
  };
  draw(d);
  return { update: draw, destroy: () => bar.stop() };
}

function vote(root, d, api) {
  const { t, vibrate } = api;
  const bar = timerBar();
  const list = h('div.choices');
  const status = h('div.muted.center');
  root.append(h('div.g-col.qpp', bar.el, promptEl(d.prompt, null, 'qpp-prompt'), list, status));
  let mine = d.vote;
  const draw = (x) => {
    bar.set(x.endsAt);
    if (x.vote != null) mine = x.vote;
    if (mine != null && x.options[mine]?.censored) mine = null;
    clear(list);
    if (!x.canVote && !api.audience) {
      list.append(h('div.p-center', h('div.big', t('quip.player.yourDuel'))));
      return;
    }
    list.append(h('div.lbl', t(x.final ? 'quip.player.pickFinal' : 'quip.player.pick')));
    x.options.forEach((o, i) => {
      if (o.text == null && !o.censored) return;
      list.append(h(`button.card.choice${mine === o.id ? '.on' : ''}`, {
        disabled: o.censored || x.mine === i || mine != null,
        onclick: () => { mine = o.id; vibrate(20); api.send({ a: 'vote', id: o.id }); draw(x); },
      }, h('span.ck', LETTERS[i]), h('span.grow', o.censored ? t('quip.censored') : o.text), x.mine === i ? h('span.chip', t('quip.player.mine')) : null));
    });
    status.textContent = mine != null ? t('quip.player.voted') : '';
  };
  draw(d);
  return { update: draw, onEvent(e) { if (e.e === 'voted') mine = e.id; }, destroy: () => bar.stop() };
}

function result(root, d, api) {
  const { t, vibrate } = api;
  if (d.mine) vibrate([50, 30, 50]);
  const best = d.options[0];
  root.append(h('div.p-center.qpp',
    d.mine != null && !api.audience ? h(`div.qp-points.pop-in${d.mine ? '' : '.zero'}`, `+${d.mine}`) : null,
    promptEl(d.prompt, best?.text || null, 'qpp-prompt'),
    d.sweep ? h('div.qp-big', t('quip.pointe')) : null));
  return {};
}

function scores(root, d, api) {
  const { t } = api;
  root.append(h('div.p-center',
    d.rank ? h('div.qp-big', t('quiz.player.rank', { rank: d.rank, total: d.players })) : null,
    h('div.title', t('quiz.player.total', { n: d.score ?? 0 })),
    h('div.muted.blink', t('common.wait'))));
  return {};
}
