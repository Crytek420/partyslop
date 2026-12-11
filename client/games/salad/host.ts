import { h, clear, append } from '/js/common/dom.js';
import {
  useCss,
  screenRouter,
  hostIntro,
  timerBar,
  doneFaces,
  standingsBoard,
} from '/js/common/ui.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi, BaseApi } from '/js/common/api.js';
import type { SaladHostView, SaladTypes, Word } from '/shared/games/salad.js';
import type { Child } from '/js/common/dom.js';

type Api = HostApi<SaladTypes>;
type Ev = GamePart<SaladTypes, 'hostEvent'>;
type View = SaladHostView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/salad/salad.css');

const LETTERS = 'ABCDEFGHIJKLMNOP';
const NO_SPACE_BEFORE = /^[.,!?:;)\]…“"'»%]$/;
const NO_SPACE_AFTER = /^[(\[„»]$/;

/** TV of "Wortsalat". */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, write, build, vote, result, scores },
    {
      cls: 'salad',
      onDestroy: () => api.audio.setIntensity(0),
      keepOut: '.sl-card',
    },
  );
}

/** An answer with every word underlined in its author's color (question words plain). */
export function wordsEl(api: BaseApi, words: Word[], cls = 'sl-words'): HTMLElement {
  const el = h(`div.${cls}`);
  let prev = '';
  words.forEach((w, i) => {
    const text = i === 0 ? w.text.charAt(0).toLocaleUpperCase('de') + w.text.slice(1) : w.text;
    if (i > 0 && !NO_SPACE_BEFORE.test(w.text) && !NO_SPACE_AFTER.test(prev)) el.append(' ');
    el.append(
      w.by
        ? h('span.sl-w', { style: { '--wc': api.player(w.by).color } }, text)
        : h('span.sl-w.q', text),
    );
    prev = w.text;
  });
  return el;
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  const rules: Child[] = [
    t('salad.intro.rule1', { n: d.minWords }),
    t('salad.intro.rule2'),
    t('salad.intro.rule3'),
    t('salad.intro.rule4'),
    t('salad.intro.rule5', { n: d.mixAuthors }),
  ];
  if (d.finalRound) rules.push(t('salad.intro.rule6'));
  return hostIntro(root, api, {
    game: 'salad',
    endsAt: d.endsAt,
    rules,
    info: t(d.finalRound ? 'salad.intro.info' : 'salad.intro.infoNoFinal', { rounds: d.rounds }),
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
      d.final ? t('salad.final') : t('common.round', { n: d.round, total: d.rounds }),
    ),
    extra,
  );
}

/** Waiting for the phones (writing and building look alike). */
function waiting(
  root: HTMLElement,
  d: V<'write'> | V<'build'>,
  api: Api,
  title: Child,
  sub: () => Child,
) {
  const { audio } = api;
  audio.playMusic('thinking');
  const bar = timerBar({
    label: true,
    onSecond: (s) => {
      if (s <= 5 && s > 0) audio.tick(s <= 3);
    },
  });
  const faces = h('div');
  const note = h('div.muted.sl-sub');
  root.append(header(api, d), h('div.g-center', title, note), bar.el, faces);
  const draw = (x: typeof d) => {
    bar.set(x.endsAt);
    clear(faces).append(doneFaces(api, x.players, new Set(x.done)));
    d = x;
    append(clear(note), [sub()]);
  };
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'done') audio.submit();
    },
    destroy: () => bar.stop(),
  };
}

function write(root: HTMLElement, d: V<'write'>, api: Api) {
  return waiting(
    root,
    d,
    api,
    h(
      'div',
      h('div.sl-big-title', d.final ? api.t('salad.final') : api.emojiImg('🥗', 16, 'inline')),
      h('div.sl-status.blink', api.t('salad.writing')),
    ),
    () => null,
  );
}

function build(root: HTMLElement, d: V<'build'>, api: Api) {
  // a little shower of word tiles while everybody is building
  const deco = h(
    'div.sl-confetti',
    ['Wort', 'und', '!', 'Salat', '?', 'ich', 'Chef', '…', 'nie'].map((w, i) =>
      h(
        'span.sl-tile.float',
        { style: { animationDelay: `${i * 0.4}s`, left: `${6 + i * 10}%` } },
        w,
      ),
    ),
  );
  root.append(deco);
  let cur = d;
  const r = waiting(
    root,
    d,
    api,
    h(
      'div',
      h('div.sl-big-title', api.emojiImg('✂️', 16, 'inline')),
      h('div.sl-status.blink', api.t('salad.building')),
    ),
    () => api.t('salad.tiles', { n: cur.words }),
  );
  return {
    ...r,
    update: (x: V<'build'>) => {
      cur = x;
      r.update(x);
    },
  };
}

function vote(root: HTMLElement, d: V<'vote'>, api: Api) {
  const { t, audio, emojiImg } = api;
  audio.setIntensity(0.3);
  const bar = timerBar({ label: true });
  const cards = h('div.sl-cards');
  const foot = h('div.sl-foot');
  root.append(
    header(api, d, d.final ? null : h('div.chip', t('salad.duel', { n: d.duel, total: d.duels }))),
    h('div.sl-question', d.question),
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
          `div.panel.sl-card.slide-up${o.censored ? '.censored' : ''}`,
          { style: { animationDelay: `${i * 0.15}s` } },
          h('div.sl-letter', LETTERS[i]),
          h('div.sl-answer', o.censored ? t('salad.censored') : (o.text ?? t('salad.noAnswer'))),
          o.text && !o.censored
            ? h(
                'button.btn.ghost.small.sl-censor',
                { title: t('salad.censor'), onclick: () => api.game({ a: 'censor', id: o.id }) },
                emojiImg('🚫', 16),
              )
            : null,
        ),
      );
    });
    clear(foot).append(
      doneFaces(api, x.voters, new Set(x.done)),
      h(
        'div.muted.sl-count',
        `${t('salad.votes', { n: x.done.length, total: x.voters.length })}${x.audience ? ` · ${t('salad.audienceVotes', { n: x.audience })}` : ''}`,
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
  const cards = h('div.sl-cards.results');
  cards.classList.toggle('many', d.options.length > 2);
  root.append(header(api, d), h('div.sl-question', d.question), cards);
  const timers: ReturnType<typeof setTimeout>[] = [];
  const top = d.options[0];
  const won = (i: number) =>
    i === 0 && (d.forfeit ? !!top.text : top.voters.length > (d.options[1]?.voters.length ?? 0));
  d.options.forEach((o, i) => {
    const p = api.player(o.pid);
    const voters = h('div.sl-voters');
    // the players whose words are in this answer
    const from = [...new Set(o.words.map((w) => w.by).filter((b): b is string => !!b))];
    cards.append(
      h(
        `div.panel.sl-card.pop-in${won(i) ? '.won' : ''}`,
        { style: { animationDelay: `${i * 0.2}s` } },
        o.text
          ? wordsEl(api, o.words, 'sl-answer')
          : h('div.sl-answer.muted', o.censored ? t('salad.censored') : t('salad.noAnswer')),
        from.length
          ? h(
              'div.sl-from',
              from.map((b) =>
                h(
                  'span.sl-dot',
                  { style: { '--wc': api.player(b).color } },
                  faceEl(api.player(b), 22),
                ),
              ),
            )
          : null,
        voters,
        h(
          'div.sl-author',
          avatarEl(p, {
            pose: won(i) ? 'laughing' : o.points ? 'happy' : 'disappointed',
            scale: 2,
          }),
          h('span', p.name),
          h(`b${o.points ? '' : '.zero'}`, `+${o.points}`),
        ),
        o.mix ? h('div.sl-mix.pop-in', t('salad.mix')) : null,
        d.sweep === o.pid ? h('div.sl-stamp.pop-in', t('salad.sweep')) : null,
      ),
    );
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
          () => voters.append(h('span.sl-aud', emojiImg('👀', 26), `×${o.audience}`)),
          600 + o.voters.length * 200,
        ),
      );
  });
  if (d.suppliers.length) {
    root.append(
      h(
        'div.sl-suppliers.slide-up',
        { style: { animationDelay: '1.2s' } },
        h('span.muted', t('salad.suppliers')),
        d.suppliers.map((s) =>
          h('span.sl-sup', faceEl(api.player(s.pid), 28), h('b', `+${s.points}`)),
        ),
      ),
    );
  }
  if (d.forfeit) root.append(h('div.sl-note', t('salad.forfeit')));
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
