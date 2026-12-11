import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar, standingsBoard } from '/js/common/ui.js';
import { DrawBoard } from '/js/common/draw.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type { DrawHostView, DrawTypes, FeedEntry } from '/shared/games/draw.js';
import type { PaintOp } from '/shared/draw-core.js';
import type { BaseApi } from '/js/common/api.js';

type Api = HostApi<DrawTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<DrawTypes, 'hostEvent'>;
type View = DrawHostView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;
/** The screens share the drawing (it stays visible on the turn-end screen). */
type DrawApi = Api & { shared: { ops: PaintOp[] } };

useCss('/games/draw/draw.css');

/** TV of "Kritzeln". */
export function mount(root: HTMLElement, api: Api) {
  // the drawing survives the switch from the turn to the turn-end screen
  const shared = { ops: [] as PaintOp[] };
  return screenRouter<View, DrawApi, Ev>(
    root,
    { ...api, shared },
    { intro, turn, end },
    { cls: 'draw', onDestroy: () => api.audio.setIntensity(0) },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: DrawApi) {
  const { t } = api;
  return hostIntro(root, api, {
    game: 'draw',
    endsAt: d.endsAt,
    rules: [1, 2, 3, 4].map((n) => t(`draw.intro.rule${n}`)),
    info: t('draw.intro.info', { rounds: d.rounds, time: d.drawTime }),
  });
}

/** Word as tiles: letters, hidden letters (_) and spaces. */
export function maskEl(mask: (string | null)[], cls = 'dr-mask') {
  const el = h(`div.${cls}`);
  let word = h('div.dr-word');
  for (const ch of mask) {
    if (ch === ' ') {
      el.append(word);
      word = h('div.dr-word');
    } else if (ch === null) word.append(h('div.dr-tile'));
    else if (/[\p{L}\p{N}]/u.test(ch)) word.append(h('div.dr-tile.shown', ch));
    else word.append(h('div.dr-punct', ch));
  }
  el.append(word);
  const n = mask.filter((c) => c !== ' ').length;
  el.append(h('div.dr-len', String(n)));
  return el;
}

export function feedEl(api: BaseApi, feed: FeedEntry[]) {
  const { t, faceEl, emojiImg } = api;
  const el = h('div.dr-feed');
  for (const f of feed) {
    const p = api.player(f.pid);
    el.append(
      h(
        `div.dr-msg${f.ok ? '.ok' : ''}${f.audience ? '.aud' : ''}`,
        f.audience ? emojiImg('👀', 22) : faceEl(p, 26),
        h('b', p.name),
        h(
          'span',
          f.ok
            ? `${t(f.audience ? 'draw.audienceGuessed' : 'draw.guessedIt')}${f.points ? ` +${f.points}` : ''}`
            : f.text,
        ),
      ),
    );
  }
  requestAnimationFrame(() => {
    el.scrollTop = el.scrollHeight;
  });
  return el;
}

function turn(root: HTMLElement, d: V<'turn'>, api: DrawApi) {
  const { t, audio, faceEl, avatarEl } = api;
  audio.playMusic('thinking');
  const board = new DrawBoard({ cls: 'draw-canvas.dr-board' });
  board.replay((api.shared.ops = []));
  api.game({ a: 'sync' });
  const bar = timerBar({
    label: true,
    onSecond: (s) => {
      if (s <= 10 && s > 0) audio.tick(s <= 3);
    },
  });
  const head = h('div.dr-head');
  const maskBox = h('div.dr-mask-box');
  const stage = h('div.dr-stage', board.canvas);
  const choosing = h('div.dr-choosing');
  const scoresEl = h('div.dr-scores');
  const feedBox = h('div.dr-feed-box');
  // the head is a full-width row: the TV's sound / exit buttons (fixed, top right) sit in it and
  // don't cover the guesses in the right column
  root.append(
    head,
    h(
      'div.dr-layout',
      h('div.panel.dr-side', scoresEl),
      h('div.dr-center', maskBox, h('div.dr-stage-wrap', stage, choosing), bar.el),
      h('div.panel.dr-side.right', feedBox),
    ),
  );

  function draw(x: V<'turn'>) {
    const drawer = api.player(x.drawer);
    clear(head).append(
      h('div.chip.round', t('common.round', { n: x.round, total: x.rounds })),
      faceEl(drawer, 36),
      h(
        'div.dr-who',
        x.phase === 'choose'
          ? t('draw.choosing', { name: drawer.name })
          : t('draw.drawing', { name: drawer.name }),
      ),
    );
    clear(maskBox);
    if (x.mask) maskBox.append(maskEl(x.mask));
    clear(choosing);
    choosing.classList.toggle('hidden', x.phase !== 'choose');
    if (x.phase === 'choose')
      choosing.append(
        avatarEl(drawer, { pose: 'proud', scale: 5 }),
        h('div.blink', t('draw.choosing', { name: drawer.name })),
      );
    bar.set(x.endsAt);
    const guessed = new Set(x.guessed);
    clear(scoresEl);
    for (const s of x.scores) {
      const p = api.player(s.pid);
      scoresEl.append(
        h(
          `div.dr-score${guessed.has(s.pid) ? '.ok' : ''}${s.pid === x.drawer ? '.drawer' : ''}`,
          h('span.dr-rank', `${s.rank}.`),
          faceEl(p, 28),
          h('span.dr-name', p.name),
          s.pid === x.drawer
            ? api.emojiImg('🖍️', 16, 'inline')
            : guessed.has(s.pid)
              ? h('span.dr-tick', '✔')
              : null,
          h('span.dr-pts', String(s.score)),
        ),
      );
    }
    clear(feedBox).append(feedEl(api, x.feed));
  }
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'ops') {
        for (const op of e.ops) board.apply(op);
        api.shared.ops = board.ops;
      } else if (e.e === 'sync') {
        board.replay(e.ops);
        api.shared.ops = board.ops;
      } else if (e.e === 'solved') audio.coin();
      else if (e.e === 'hint') audio.blip();
    },
    destroy: () => bar.stop(),
  };
}

function end(root: HTMLElement, d: V<'end'>, api: DrawApi) {
  const { t, audio, faceEl } = api;
  audio.ding();
  const board = new DrawBoard({ cls: 'draw-canvas.dr-board.small' });
  board.replay(api.shared.ops || []);
  const drawer = api.player(d.drawer);
  const list = h('div.dr-deltas');
  const entries = Object.entries(d.deltas).sort((a, b) => b[1] - a[1]);
  for (const [pid, n] of entries) {
    const p = api.player(pid);
    list.append(h('div.dr-delta.slide-up', faceEl(p, 32), h('span', p.name), h('b', `+${n}`)));
  }
  root.append(
    h(
      'div.dr-end',
      h('div.dr-end-left', board.canvas, h('div.muted', t('draw.drawing', { name: drawer.name }))),
      h(
        'div.dr-end-right',
        h('div.muted', t('draw.wordWas')),
        h('div.dr-end-word.pop-in', d.word || '–'),
        entries.length ? list : h('div.big.muted', t('draw.nobody')),
        d.last ? null : standingsBoard(api, d.scores.slice(0, 6), { title: t('common.standings') }),
      ),
    ),
  );
  return {};
}
