import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';
import { textEntry, type TextEntry } from '/js/common/textinput.js';
import { wordsEl } from './host.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import type { SaladAudienceView, SaladPlayerView, SaladTypes, Tile } from '/shared/games/salad.js';

type Api = PlayerApi<SaladTypes>;
type Ev = GamePart<SaladTypes, 'playerEvent'>;
type View = SaladPlayerView | SaladAudienceView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/salad/salad.css');

const LETTERS = 'ABCDEFGHIJKLMNOP';
const WORD_RE = /[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu;
const words = (s: string) => (s.match(WORD_RE) || []).length;

/** Phone of "Wortsalat" (also used by the audience). */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, write, build, vote, result, scores },
    {
      fallback: (r) =>
        playerMessage(r, api.t(api.audience ? 'salad.player.audienceWait' : 'common.wait')),
    },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  return playerIntro(root, api, {
    game: 'salad',
    rules: [
      t('salad.intro.rule1', { n: d.minWords }),
      t('salad.intro.rule3'),
      t('salad.intro.rule5', { n: d.mixAuthors }),
    ],
  });
}

function topRow(api: Api, x: { final: boolean; round: number; rounds: number }, right: string) {
  return [
    h(
      'span',
      x.final ? api.t('salad.final') : api.t('common.round', { n: x.round, total: x.rounds }),
    ),
    h('span', right),
  ];
}

function write(root: HTMLElement, d: V<'write'>, api: Api) {
  const { t, vibrate } = api;
  const bar = timerBar();
  const top = h('div.g-top');
  const body = h('div.g-col');
  root.append(h('div.g-col.slp', top, bar.el, body));
  let shown: number | 'done' | null = null;
  let entry: TextEntry | null = null;
  let min = d.minWords;
  const draw = (x: V<'write'>) => {
    bar.set(x.endsAt);
    min = x.minWords;
    clear(top).append(
      ...topRow(
        api,
        x,
        x.current ? t('salad.player.iceOf', { n: x.answered + 1, total: x.count }) : '',
      ),
    );
    api.attention(x.current ? { key: x.key, endsAt: x.endsAt } : null);
    const sig = x.current ? x.current.i : 'done';
    if (sig === shown) return;
    shown = sig;
    clear(body);
    entry = null;
    if (!x.current) {
      body.append(
        h('div.p-center', h('div.qp-big', '✔'), h('div.muted.blink', t('salad.player.allDone'))),
      );
      return;
    }
    const i = x.current.i;
    entry = textEntry({
      placeholder: t('salad.player.placeholder', { n: min }),
      max: x.max,
      multiline: true,
      sendLabel: t('salad.player.send'),
      vibrate,
      deadline: x.endsAt,
      onSubmit: (text) => {
        if (words(text) < min) {
          entry?.setError(t('salad.player.short', { n: min }));
          vibrate([30, 40, 30]);
          return false;
        }
        api.send({ a: 'write', i, text });
        return undefined;
      },
    });
    body.append(h('div.slp-prompt', x.current.prompt), entry.el);
    entry.focus();
  };
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'short') entry?.setError(t('salad.player.short', { n: e.minWords }));
    },
    destroy: () => bar.stop(),
  };
}

function build(root: HTMLElement, d: V<'build'>, api: Api) {
  const { t, vibrate } = api;
  const bar = timerBar();
  const top = h('div.g-top');
  const body = h('div.g-col.slp-build');
  root.append(h('div.g-col.slp', top, bar.el, body));
  let shown: number | 'done' | null = null;
  const draw = (x: V<'build'>) => {
    bar.set(x.endsAt);
    clear(top).append(
      ...topRow(
        api,
        x,
        x.current ? t('salad.player.questionOf', { n: x.answered + 1, total: x.count }) : '',
      ),
    );
    api.attention(x.current ? { key: x.key, endsAt: x.endsAt } : null);
    const sig = x.current ? x.current.i : 'done';
    if (sig === shown) return;
    shown = sig;
    clear(body);
    if (!x.current) {
      body.append(
        h('div.p-center', h('div.qp-big', '✔'), h('div.muted.blink', t('salad.player.allDone'))),
      );
      return;
    }
    const { i, question, qTiles } = x.current;
    const byId = new Map([...x.hand, ...qTiles].map((tl) => [tl.id, tl]));
    const chosen: string[] = [];
    const answer = h('div.slp-answer');
    const mix = h('div.slp-mix');
    const send = h(
      'button.btn.yellow',
      {
        onclick: () => {
          if (chosen.length) {
            vibrate(15);
            api.send({ a: 'answer', i, tiles: [...chosen] });
          }
        },
      },
      t('salad.player.send'),
    );
    const undo = h(
      'button.btn.ghost.small',
      {
        onclick: () => {
          chosen.pop();
          render();
        },
      },
      t('salad.player.undo'),
    );
    const reset = h(
      'button.btn.ghost.small',
      {
        onclick: () => {
          chosen.length = 0;
          render();
        },
      },
      t('salad.player.clear'),
    );
    const tileBtn = (tl: Tile) =>
      h(
        `button.sl-tile${tl.by ? '' : '.q'}`,
        {
          style: tl.by ? { '--wc': api.player(tl.by).color } : {},
          'data-id': tl.id,
          onclick: () => {
            if (chosen.includes(tl.id) || chosen.length >= x.maxTiles) return;
            vibrate(8);
            chosen.push(tl.id);
            render();
          },
        },
        tl.text,
      );
    const handEl = h('div.slp-tiles', x.hand.map(tileBtn));
    const qEl = h('div.slp-tiles.q', qTiles.map(tileBtn));
    const render = () => {
      clear(answer);
      if (!chosen.length) answer.append(h('span.muted', t('salad.player.empty')));
      chosen.forEach((id, k) => {
        const tl = byId.get(id)!;
        answer.append(
          h(
            `button.sl-tile.on${tl.by ? '' : '.q'}`,
            {
              style: tl.by ? { '--wc': api.player(tl.by).color } : {},
              onclick: () => {
                chosen.splice(k, 1);
                render();
              },
            },
            k === 0 ? tl.text.charAt(0).toLocaleUpperCase('de') + tl.text.slice(1) : tl.text,
          ),
        );
      });
      for (const b of [...handEl.children, ...qEl.children] as HTMLButtonElement[])
        b.disabled = chosen.includes(b.dataset.id!);
      const authors = new Set(chosen.map((id) => byId.get(id)!.by).filter(Boolean)).size;
      mix.textContent =
        authors >= x.mixAuthors
          ? t('salad.player.mixOk')
          : t('salad.player.mixHint', { have: authors, need: x.mixAuthors });
      mix.classList.toggle('ok', authors >= x.mixAuthors);
      send.disabled = !chosen.some((id) => /[\p{L}\p{N}]/u.test(byId.get(id)!.text));
      undo.disabled = reset.disabled = !chosen.length;
    };
    body.append(
      h('div.slp-prompt', question),
      answer,
      h('div.slp-row', mix, undo, reset, send),
      // only the tiles scroll – question and answer stay in view
      h(
        'div.slp-pool',
        h('div.lbl', t('salad.player.yourWords')),
        handEl,
        h('div.lbl', t('salad.player.questionWords')),
        qEl,
      ),
    );
    render();
  };
  draw(d);
  return { update: draw, destroy: () => bar.stop() };
}

function vote(root: HTMLElement, d: V<'vote'>, api: Api) {
  const { t, vibrate } = api;
  const bar = timerBar();
  const list = h('div.choices');
  const status = h('div.muted.center');
  root.append(h('div.g-col.slp', bar.el, h('div.slp-prompt', d.question), list, status));
  let mine = d.vote;
  const draw = (x: V<'vote'>) => {
    bar.set(x.endsAt);
    if (x.vote != null) mine = x.vote;
    if (mine != null && x.options[mine]?.censored) mine = null;
    clear(list);
    api.attention(x.canVote && mine == null ? { key: x.key, endsAt: x.endsAt } : null);
    if (!x.canVote && !api.audience) {
      list.append(h('div.p-center', h('div.big', t('salad.player.yourDuel'))));
      return;
    }
    list.append(h('div.lbl', t(x.final ? 'salad.player.pickFinal' : 'salad.player.pick')));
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
          h('span.grow', o.censored ? t('salad.censored') : o.text),
          x.mine === i ? h('span.chip', t('salad.player.mine')) : null,
        ),
      );
    });
    status.textContent = mine != null ? t('salad.player.voted') : '';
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
  const best = d.options[0];
  root.append(
    h(
      'div.p-center.slp',
      mine != null && !api.audience
        ? h(`div.qp-points.pop-in${mine ? '' : '.zero'}`, `+${mine}`)
        : null,
      h('div.slp-prompt', d.question),
      best?.text ? wordsEl(api, best.words, 'slp-best') : null,
      d.sweep ? h('div.qp-big', t('salad.sweep')) : null,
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
