import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';
import { textEntry } from '/js/common/textinput.js';
import { rhymes } from '/shared/rhyme.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import {
  GENDERS,
  inflect,
  splitArticle,
  guessGender,
  type Gender,
  type RapAudienceView,
  type RapPlayerView,
  type RapTypes,
} from '/shared/games/rap.js';

type Api = PlayerApi<RapTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<RapTypes, 'playerEvent'>;
type View = RapPlayerView | RapAudienceView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/rap/rap.css');

/** Phone of "Reimschlacht" (also used by the audience). */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, words, write, prep, battle, vote, result, scores },
    {
      fallback: (r) =>
        playerMessage(r, api.t(api.audience ? 'rap.player.audienceWait' : 'common.wait')),
    },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  return playerIntro(root, api, {
    game: 'rap',
    rules: [1, 2, 3, 4].map((n) =>
      t(`rap.intro.rule${n}${n === 2 && d.words !== 'opponent' ? 'Self' : ''}`),
    ),
  });
}

/** Header row, timer and a body that is rebuilt when the task changes. */
function taskScreen<X extends V<'words'> | V<'write'>>(
  root: HTMLElement,
  d: X,
  api: Api,
  label: (x: X) => string,
  body: (el: HTMLElement, x: X) => void,
) {
  const { t } = api;
  const bar = timerBar();
  const top = h('div.g-top');
  const el = h('div.g-col');
  root.append(h('div.g-col.rpp', top, bar.el, el));
  let shown: number | 'done' | null = null;
  const draw = (x: X) => {
    bar.set(x.endsAt);
    clear(top).append(
      h('span', t('common.round', { n: x.round, total: x.rounds })),
      h('span', x.current ? label(x) : ''),
    );
    api.attention(x.current ? { key: x.key, endsAt: x.endsAt } : null);
    const sig = x.current ? x.current.i : 'done';
    if (sig === shown) return;
    shown = sig;
    clear(el);
    if (!x.current)
      el.append(
        h('div.p-center', h('div.qp-big', '✔'), h('div.muted.blink', t('rap.player.allDone'))),
      );
    else body(el, x);
  };
  draw(d);
  return { update: draw, destroy: () => bar.stop() };
}

function words(root: HTMLElement, d: V<'words'>, api: Api) {
  const { t, vibrate } = api;
  return taskScreen(
    root,
    d,
    api,
    (x) => t('rap.player.wordOf', { n: x.answered + 1, total: x.count }),
    (el, x) => {
      const w = x.current!;
      const target = api.player(w.target);
      const self = w.target === api.me()?.id;
      // the gender of the word picks the forms of the line ("den größten Hammer" / "die größte Zange"):
      // guessed from the word (or an article typed in front) until the player picks one
      let g: Gender = 'm';
      let picked = false;
      const setup = h('div.rpp-setup');
      const genders = h('div.rpp-genders');
      const entry = textEntry({
        placeholder: t('rap.player.wordPlaceholder'),
        max: x.max,
        sendLabel: t('rap.player.send'),
        vibrate,
        deadline: x.endsAt,
        onSubmit: (text) => api.send({ a: 'word', i: w.i, text, ...(w.gendered ? { g } : {}) }),
      });
      const draw = () => {
        const typed = entry.value().trim();
        const { word, g: art } = w.gendered ? splitArticle(typed) : { word: typed, g: null };
        if (w.gendered && !picked && word) g = art ?? guessGender(word);
        clear(setup).append(
          w.gendered ? inflect(w.pre, g) : w.pre,
          word ? h('span.rp-word', word) : h('span.rp-gap', '???'),
          w.post,
        );
        if (!w.gendered) return;
        clear(genders).append(
          ...GENDERS.map((k) =>
            h(
              `button.btn.small${k === g ? '.on' : ''}`,
              {
                type: 'button',
                onclick: () => {
                  g = k;
                  picked = true;
                  vibrate(8);
                  draw();
                },
              },
              t(`rap.player.genders.${k}`),
            ),
          ),
        );
      };
      entry.input.addEventListener('input', draw);
      draw();
      el.append(
        h(
          'div.rpp-for',
          self ? null : api.faceEl(target, 28),
          h('span', self ? t('rap.player.forMe') : t('rap.player.against', { name: target.name })),
          h('span.chip', x.topic),
        ),
        h('div.rpp-question', w.question),
        h('div.muted.center', t('rap.player.examples', { list: w.examples.join(', ') })),
        entry.el,
        h(
          'div.rpp-hint',
          self ? t('rap.player.wordHintSelf') : t('rap.player.wordHint', { name: target.name }),
        ),
        setup,
      );
      if (w.gendered)
        el.append(h('div.rpp-gender', h('span.muted', t('rap.player.gender')), genders));
      entry.focus();
    },
  );
}

function write(root: HTMLElement, d: V<'write'>, api: Api) {
  const { t, vibrate } = api;
  return taskScreen(
    root,
    d,
    api,
    (x) => t('rap.player.barOf', { n: x.answered + 1, total: x.count }),
    (el, x) => {
      const b = x.current!;
      // with own words there is nobody to name
      const by = b.wordBy && b.wordBy !== api.me()?.id ? api.player(b.wordBy) : null;
      const setup = `${b.pre}${b.word}`;
      const hint = h('div.rpp-rhyme');
      const entry = textEntry({
        placeholder: t('rap.player.barPlaceholder'),
        max: x.max,
        multiline: true,
        sendLabel: t('rap.player.send'),
        vibrate,
        deadline: x.endsAt,
        onSubmit: (text) => api.send({ a: 'bar', i: b.i, text }),
      });
      const check = () => {
        const v = entry.value().trim();
        const ok = !!v && rhymes(setup, v);
        hint.textContent = v ? t(ok ? 'rap.player.rhymesYes' : 'rap.player.rhymesNo') : '';
        hint.classList.toggle('ok', ok);
      };
      entry.input.addEventListener('input', check);
      el.append(
        h('div.rpp-hint', t('rap.player.barHint', { word: b.word })),
        h(
          'div.rpp-setup',
          b.pre,
          h('span.rp-word', { style: by ? { '--by': by.color } : {} }, b.word),
          b.post,
        ),
        h('div.muted.center.rpp-by', by ? t('rap.wordBy', { name: by.name }) : ''),
        entry.el,
        hint,
      );
      entry.focus();
    },
  );
}

function prep(root: HTMLElement, d: V<'prep'>, api: Api) {
  return playerMessage(root, api.t('rap.player.prep'), { icon: '🎙️' });
}

function battle(root: HTMLElement, d: V<'battle'>, api: Api) {
  const { t, vibrate, emojiImg } = api;
  const box = h('div.p-center.rpp');
  root.append(box);
  let last = 0;
  const react = (kind: 'fire' | 'boo', btn: HTMLElement) => {
    const now = Date.now();
    if (now - last < 160) return;
    last = now;
    vibrate(8);
    api.send({ a: 'react', kind });
    btn.classList.remove('hit');
    void btn.offsetWidth;
    btn.classList.add('hit');
  };
  const draw = (x: V<'battle'>) => {
    clear(box);
    const me = api.me()?.id;
    if (!api.audience && me && x.active === me) {
      vibrate([40, 30, 40]);
      box.append(h('div.qp-big.blink', ...api.iconText(t('rap.player.yourTurn'))));
      return;
    }
    if (!x.active) {
      box.append(emojiImg('📻', 64), h('div.big', t('rap.player.upNext', { topic: x.topic })));
      return;
    }
    const p = api.player(x.active);
    box.append(
      h('div.rpp-onstage', api.faceEl(p, 40), h('span', t('rap.player.onStage', { name: p.name }))),
    );
    if (x.canReact) {
      const fire: HTMLButtonElement = h(
        'button.btn.rpp-react.fire',
        { onclick: () => react('fire', fire) },
        emojiImg('🔥', 72),
      );
      const boo: HTMLButtonElement = h(
        'button.btn.rpp-react.boo',
        { onclick: () => react('boo', boo) },
        emojiImg('🍅', 72),
      );
      box.append(h('div.rpp-reacts', fire, boo));
    }
  };
  draw(d);
  return { update: draw };
}

function vote(root: HTMLElement, d: V<'vote'>, api: Api) {
  const { t, vibrate } = api;
  const bar = timerBar();
  const list = h('div.choices');
  const status = h('div.muted.center');
  root.append(h('div.g-col.rpp', bar.el, h('div.chip.center', d.topic), list, status));
  let mine = d.vote;
  const draw = (x: V<'vote'>) => {
    bar.set(x.endsAt);
    if (x.vote != null) mine = x.vote;
    if (mine != null && x.options[mine]?.censored) mine = null;
    clear(list);
    api.attention(x.canVote && mine == null ? { key: x.key, endsAt: x.endsAt } : null);
    if (!x.canVote && !api.audience) {
      list.append(h('div.p-center', h('div.big', t('rap.player.yourBattle'))));
      return;
    }
    list.append(h('div.lbl', t('rap.player.pick')));
    for (const o of x.options) {
      const p = api.player(o.pid);
      const own = x.mine === o.id;
      const punches = o.bars.map((b) => b.punch).filter(Boolean);
      list.append(
        h(
          `button.card.choice.rpp-choice${mine === o.id ? '.on' : ''}`,
          {
            disabled: o.censored || own || mine != null || !punches.length,
            onclick: () => {
              mine = o.id;
              vibrate(20);
              api.send({ a: 'vote', id: o.id });
              draw(x);
            },
          },
          h(
            'span.rpp-choice-who',
            api.faceEl(p, 30),
            h('b', p.name),
            own ? h('span.chip', t('rap.player.mine')) : null,
          ),
          h(
            'span.rpp-choice-lines',
            o.censored
              ? t('rap.censored')
              : punches.length
                ? punches.map((s) => h('span', `„${s}“`))
                : t('rap.stutter'),
          ),
        ),
      );
    }
    status.textContent = mine != null ? t('rap.player.voted') : '';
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
  const mine = 'mine' in d ? d.mine : null;
  if (mine) vibrate([50, 30, 50]);
  const w = d.winner ? api.player(d.winner) : null;
  root.append(
    h(
      'div.p-center.rpp',
      mine != null && !api.audience
        ? h(`div.qp-points.pop-in${mine ? '' : '.zero'}`, `+${mine}`)
        : null,
      w ? h('div.rpp-onstage', api.faceEl(w, 48), h('b', w.name)) : h('div.big', t('rap.draw')),
      d.sweep ? h('div.qp-big', t('rap.micdrop')) : null,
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
