import { h, clear } from '/js/common/dom.js';
import {
  useCss,
  screenRouter,
  hostIntro,
  timerBar,
  doneFaces,
  standingsBoard,
} from '/js/common/ui.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type { QuipHostView, QuipTypes } from '/shared/games/quip.js';
import type { Child } from '/js/common/dom.js';

type Api = HostApi<QuipTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<QuipTypes, 'hostEvent'>;
type View = QuipHostView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/quip/quip.css');

const LETTERS = 'ABCDEFGHIJKLMNOP';

/** TV of "Pointen Duell". */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, write, vote, result, scores },
    {
      cls: 'quip',
      onDestroy: () => api.audio.setIntensity(0),
      keepOut: '.qp-card',
    },
  );
}

/** The prompt with its gap highlighted (or filled with an answer). */
export function promptEl(text: string, fill: string | null = null, cls = 'qp-prompt') {
  const parts = String(text).split('___');
  const el = h(`div.${cls}`);
  parts.forEach((p, i) => {
    el.append(p);
    if (i < parts.length - 1) el.append(h(`span.qp-gap${fill ? '.filled' : ''}`, fill || '      '));
  });
  return el;
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  const rules = [1, 2, 3].map((n) => t(`quip.intro.rule${n}`));
  if (d.finalRound) rules.push(t('quip.intro.rule4'));
  return hostIntro(root, api, {
    game: 'quip',
    endsAt: d.endsAt,
    rules,
    info: t(d.finalRound ? 'quip.intro.info' : 'quip.intro.infoNoFinal', { rounds: d.rounds }),
  });
}

function header(
  api: Api,
  d: { final: boolean; round: number; rounds: number },
  extra: Child = null,
) {
  const { t } = api;
  return h(
    'div.g-header',
    h(
      'div.chip.round',
      d.final ? t('quip.final') : t('common.round', { n: d.round, total: d.rounds }),
    ),
    extra,
  );
}

function write(root: HTMLElement, d: V<'write'>, api: Api) {
  const { t, audio } = api;
  audio.playMusic('thinking');
  const bar = timerBar({
    label: true,
    onSecond: (s) => {
      if (s <= 5 && s > 0) audio.tick(s <= 3);
    },
  });
  bar.set(d.endsAt);
  const faces = h('div');
  root.append(
    header(api, d),
    h(
      'div.g-center',
      h('div.qp-big-title', d.final ? t('quip.final') : api.emojiImg('🎤', 16, 'inline')),
      h('div.qp-writing.blink', t('quip.writing')),
    ),
    bar.el,
    faces,
  );
  const draw = (x: V<'write'>) => clear(faces).append(doneFaces(api, x.players, new Set(x.done)));
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'done') audio.submit();
    },
    destroy: () => bar.stop(),
  };
}

function vote(root: HTMLElement, d: V<'vote'>, api: Api) {
  const { t, audio, emojiImg } = api;
  audio.setIntensity(0.3);
  const bar = timerBar({ label: true });
  const cards = h('div.qp-cards');
  const foot = h('div.qp-foot');
  root.append(
    header(api, d, d.final ? null : h('div.chip', t('quip.duel', { n: d.duel, total: d.duels }))),
    promptEl(d.prompt),
    cards,
    bar.el,
    foot,
  );
  const draw = (x: V<'vote'>) => {
    bar.set(x.endsAt);
    clear(cards);
    cards.classList.toggle('many', x.options.length > 2);
    x.options.forEach((o, i) => {
      cards.append(
        h(
          `div.panel.qp-card.slide-up${o.censored ? '.censored' : ''}`,
          { style: { animationDelay: `${i * 0.15}s` } },
          h('div.qp-letter', LETTERS[i]),
          h('div.qp-answer', o.censored ? t('quip.censored') : (o.text ?? t('quip.noAnswer'))),
          o.text && !o.censored
            ? h(
                'button.btn.ghost.small.qp-censor',
                { title: t('quip.censor'), onclick: () => api.game({ a: 'censor', id: o.id }) },
                emojiImg('🚫', 16),
              )
            : null,
        ),
      );
    });
    clear(foot).append(
      doneFaces(api, x.voters, new Set(x.done)),
      h(
        'div.muted.qp-count',
        `${t('quip.votes', { n: x.done.length, total: x.voters.length })}${x.audience ? ` · ${t('quip.audienceVotes', { n: x.audience })}` : ''}`,
      ),
    );
  };
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'vote') audio.blip();
    },
    destroy: () => bar.stop(),
  };
}

function result(root: HTMLElement, d: V<'result'>, api: Api) {
  const { t, audio, faceEl, emojiImg, avatarEl } = api;
  audio.setIntensity(0);
  const cards = h('div.qp-cards.results');
  root.append(header(api, d), promptEl(d.prompt), cards);
  const timers: ReturnType<typeof setTimeout>[] = [];
  d.options.forEach((o, i) => {
    const p = api.player(o.pid);
    const voters = h('div.qp-voters');
    const won = i === 0 && o.voters.length > (d.options[1]?.voters.length ?? 0);
    const card = h(
      `div.panel.qp-card.pop-in${won ? '.won' : ''}`,
      { style: { animationDelay: `${i * 0.2}s` } },
      h('div.qp-answer', o.censored ? t('quip.censored') : (o.text ?? t('quip.noAnswer'))),
      voters,
      h(
        'div.qp-author',
        avatarEl(p, { pose: won ? 'laughing' : o.points ? 'happy' : 'disappointed', scale: 2 }),
        h('span', p.name),
        h(`b${o.points ? '' : '.zero'}`, `+${o.points}`),
      ),
      d.sweep === o.pid ? h('div.qp-stamp.pop-in', t('quip.pointe')) : null,
    );
    cards.append(card);
    o.voters.forEach((v, k) =>
      timers.push(
        setTimeout(
          () => {
            voters.append(h('span.pop-in', faceEl(api.player(v), 34)));
            audio.blip();
          },
          500 + k * 200,
        ),
      ),
    );
    if (o.audience)
      timers.push(
        setTimeout(
          () => voters.append(h('span.qp-aud', emojiImg('👀', 26), `×${o.audience}`)),
          600 + o.voters.length * 200,
        ),
      );
  });
  if (d.jinx) root.append(h('div.qp-note', t('quip.jinx')));
  if (d.forfeit) root.append(h('div.qp-note', t('quip.forfeit')));
  timers.push(setTimeout(() => (d.sweep ? audio.fanfare() : audio.ding()), 900));
  return { destroy: () => timers.forEach(clearTimeout) };
}

function scores(root: HTMLElement, d: V<'scores'>, api: Api) {
  root.append(
    standingsBoard(api, d.standings, {
      title: api.t(d.last ? 'common.finalStandings' : 'common.standings'),
    }),
  );
  return {};
}
