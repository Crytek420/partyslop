import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';

useCss('/games/taboo/taboo.css');

/** Phone of "Wortverbot": card + buttons for the explainer, buzzer for the other teams. */
export function mount(root, api) {
  return screenRouter(root, api, { intro, turn, summary }, { fallback: (r) => playerMessage(r, api.t('taboo.player.waitTurn')) });
}

function myTeamChip(api, d) {
  const tm = d.teams.find((x) => x.id === d.myTeam);
  return tm ? h('span.team-chip', { style: { '--team': tm.color } }, tm.name) : null;
}

function intro(root, d, api) {
  const { t } = api;
  const r = playerIntro(root, api, { icon: '🤐', rules: [1, 2, 3].map((n) => t(`taboo.intro.rule${n}`)) });
  root.querySelector('.p-center')?.prepend(myTeamChip(api, d) || '');
  return r;
}

function cardEl(api, card) {
  return h('div.panel.tbp-card',
    h('div.tbp-term', card.term),
    h('div.tbp-banned-label', api.t('taboo.player.banned')),
    h('div.tbp-banned', card.banned.map((w) => h('div', w))));
}

function turn(root, d, api) {
  const { t, vibrate } = api;
  const bar = timerBar();
  const top = h('div.g-top');
  const body = h('div.g-col');
  root.append(h('div.g-col.tbp', top, bar.el, body));
  let shown = null;
  function draw(x) {
    bar.set(x.endsAt);
    const team = x.teams.find((tm) => tm.id === x.team);
    clear(top).append(myTeamChip(api, x) || h('span'), h('span', t('taboo.guessed', { n: x.count })));
    const sig = `${x.phase}|${x.card?.key || ''}|${x.role}`;
    if (sig === shown) return;
    shown = sig;
    clear(body);
    if (x.role === 'explainer') {
      if (x.phase === 'ready') {
        vibrate([60, 40, 60]);
        body.append(h('div.p-center', h('div.qp-big', t('taboo.player.youExplain')), h('div.muted', t('taboo.player.goHint')),
          h('button.btn.big.green.block', { onclick: () => { vibrate(30); api.send({ a: 'go' }); } }, t('taboo.player.go'))));
      } else {
        const key = x.card.key;
        body.append(cardEl(api, x.card), h('div.tbp-btns',
          h('button.btn.big.green', { onclick: () => { vibrate(25); api.send({ a: 'ok', key }); } }, '✔ ', t('taboo.player.right')),
          h('button.btn.ghost', { onclick: () => { vibrate(10); api.send({ a: 'skip', key }); } }, '⏭ ', t('taboo.player.skip'))));
      }
    } else if (x.role === 'guesser') {
      body.append(h('div.p-center', h('div.qp-big', t('taboo.player.teamExplains', { name: api.player(x.explainer).name }))));
    } else if (x.phase === 'ready' || !x.card) {
      body.append(h('div.p-center', h('div.big', t('taboo.player.otherTeam', { team: team?.name || '' }))));
    } else {
      const key = x.card.key;
      body.append(cardEl(api, x.card), h('div.muted.center', t('taboo.player.buzzHint')),
        h('button.btn.red.tbp-buzz', { onclick: () => { vibrate([80, 30, 80]); api.send({ a: 'buzz', key }); } }, '🚨 ', t('taboo.player.buzz')));
    }
  }
  draw(d);
  return { update: draw, destroy: () => bar.stop() };
}

function summary(root, d, api) {
  const { t } = api;
  root.append(h('div.p-center',
    h('div.qp-big', t('taboo.summary')),
    h('div.tbp-sum', d.results.map((r) => h('div', `${t(`taboo.res.${r.res}`)} ${r.term}`)))));
  return {};
}
