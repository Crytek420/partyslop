import { h, clear, append } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar, teamsBar } from '/js/common/ui.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type { CardResult, TabooHostView, TabooTypes } from '/shared/games/taboo.js';

type Api = HostApi<TabooTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<TabooTypes, 'hostEvent'>;
type View = TabooHostView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/taboo/taboo.css');

/** TV of "Wortverbot". The cards are secret – the TV only shows what is done. */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, turn, summary },
    { cls: 'taboo', onDestroy: () => api.audio.setIntensity(0) },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  const r = hostIntro(root, api, {
    game: 'taboo',
    endsAt: d.endsAt,
    rules: [1, 2, 3, 4].map((n) => t(`taboo.intro.rule${n}`)),
    info: t('taboo.intro.info', { rounds: d.rounds, time: d.turnTime }),
  });
  root.querySelector('.g-intro')?.append(teamsBar(api, d.teams));
  return r;
}

function resultsList(api: Api, results: CardResult[]) {
  const { t } = api;
  return h(
    'div.tb-results',
    results.map((r) =>
      h(
        `div.tb-res.${r.res}.slide-up`,
        h('span.tb-res-icon', ...api.iconText(t(`taboo.res.${r.res}`))),
        h('span', r.term),
        r.by ? api.faceEl(api.player(r.by), 22) : null,
      ),
    ),
  );
}

function turn(root: HTMLElement, d: V<'turn'>, api: Api) {
  const { t, audio, avatarEl } = api;
  const bar = timerBar({
    label: true,
    onSecond: (s) => {
      if (s <= 10 && s > 0) audio.tick(s <= 3);
    },
  });
  const teamsEl = h('div');
  const who = h('div.tb-who');
  const count = h('div.tb-count');
  const res = h('div.tb-res-box');
  root.append(teamsEl, h('div.g-center', who, count), res, bar.el);
  let lastPhase: string | null = null;
  function draw(x: V<'turn'>) {
    const team = x.teams.find((tm) => tm.id === x.team);
    const p = api.player(x.explainer);
    clear(teamsEl).append(teamsBar(api, x.teams, { active: x.team }));
    if (x.phase !== lastPhase) {
      lastPhase = x.phase;
      // append() skips the missing "get ready" (the DOM's own append would print "null")
      append(clear(who), [
        avatarEl(p, { pose: x.phase === 'play' ? 'happy' : 'proud', scale: 6 }),
        h('div.tb-name', { style: { color: team?.color } }, t('taboo.explains', { name: p.name })),
        x.phase === 'ready' ? h('div.blink.tb-ready', t('taboo.getReady')) : null,
      ]);
      // people talk and listen here – sound effects only, no music
      audio.stopMusic();
    }
    count.textContent = x.phase === 'play' ? t('taboo.guessed', { n: x.count }) : '';
    clear(res).append(resultsList(api, x.results));
    bar.set(x.endsAt);
  }
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'ok') audio.coin();
      else if (e.e === 'buzz') audio.buzzer();
      else if (e.e === 'skip') audio.whoosh?.();
      else if (e.e === 'go') audio.blip();
      else if (e.e === 'end') audio.alarm?.();
    },
    destroy: () => bar.stop(),
  };
}

function summary(root: HTMLElement, d: V<'summary'>, api: Api) {
  const { t, audio } = api;
  audio.setIntensity(0);
  const team = d.teams.find((tm) => tm.id === d.team);
  root.append(
    teamsBar(api, d.teams, { active: d.team }),
    h(
      'div.g-center',
      h('h1.tb-sum-title', { style: { color: team?.color } }, t('taboo.summary')),
      h('div.tb-name', t('taboo.explains', { name: api.player(d.explainer).name })),
      resultsList(api, d.results),
      d.open ? h('div.muted', t('taboo.open', { term: d.open })) : null,
    ),
  );
  return {};
}
