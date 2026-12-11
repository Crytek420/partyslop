import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';
import { DrawBoard, drawPad } from '/js/common/draw.js';
import { textEntry } from '/js/common/textinput.js';
import type { DrawOp } from '/shared/draw-core.js';
import type { DrawPad } from '/js/common/draw.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import type { DrawAudienceView, DrawPlayerView, DrawTypes } from '/shared/games/draw.js';

type Api = PlayerApi<DrawTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<DrawTypes, 'playerEvent'>;
type View = DrawPlayerView | DrawAudienceView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;
type Turn = V<'turn'>;
type DrawerTurn = Extract<Turn, { role: 'drawer' }>;
/** guessers and the audience watch the same screen */
type WatcherTurn = Exclude<Turn, { role: 'drawer' }>;

useCss('/games/draw/draw.css');

/** Phone of "Kritzeln": drawing pad for the drawer, live view + guessing for everybody else. */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, turn, end },
    { fallback: (r) => playerMessage(r, api.t('common.wait')) },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  return playerIntro(root, api, {
    game: 'draw',
    rules: [1, 2, 3].map((n) => t(`draw.intro.rule${n}`)),
  });
}

function miniMask(mask: (string | null)[]) {
  const el = h('div.drp-mask');
  for (const ch of mask)
    el.append(
      h(
        `span${ch === ' ' ? '.sp' : ch === null ? '.hid' : ''}`,
        ch === null ? '_' : ch === ' ' ? ' ' : ch,
      ),
    );
  return el;
}

function turn(root: HTMLElement, d: V<'turn'>, api: Api) {
  return d.role === 'drawer' ? drawerTurn(root, d, api) : guesserTurn(root, d, api);
}

// ------------------------------------------------------------------ drawer

function drawerTurn(root: HTMLElement, d: DrawerTurn, api: Api) {
  const { t, vibrate, emojiImg } = api;
  const bar = timerBar();
  const top = h('div.g-top');
  const body = h('div.g-col');
  root.append(h('div.g-col.drp', top, bar.el, body));
  let pad: DrawPad | null = null;
  let queue: DrawOp[] = [];
  const flush = setInterval(() => {
    if (!queue.length) return;
    api.send({ a: 'draw', ops: queue.splice(0, 40) });
  }, 50);
  let phase: string | null = null;
  const wordEl = h('div.drp-word');
  const countEl = h('div.muted');

  function draw(x: DrawerTurn) {
    bar.set(x.endsAt);
    // 📳 buzz when it's your turn to draw (choosing the word) and again shortly before the time is up
    api.attention(
      x.phase === 'choose'
        ? { key: `${x.key}:choose`, endsAt: x.endsAt, turn: true }
        : { key: `${x.key}:draw`, endsAt: x.endsAt },
    );
    clear(top).append(h('span', t('common.round', { n: x.round, total: x.rounds })));
    if (x.phase !== phase) {
      phase = x.phase;
      clear(body);
      if (x.phase === 'choose') {
        body.append(
          h('div.qp-big', t('draw.player.chooseWord')),
          h(
            'div.choices',
            (x.choices || []).map((c) =>
              h(
                'button.card.choice.drp-choice',
                {
                  onclick: () => {
                    vibrate(20);
                    api.send({ a: 'choose', key: c.key });
                  },
                },
                emojiImg('🖍️', 20),
                h('span.grow', c.word),
              ),
            ),
          ),
        );
      } else {
        pad = drawPad({ onOp: (op) => queue.push(op), t, emojiImg, vibrate });
        body.append(
          h('div.drp-head', h('span.muted', t('draw.player.yourWord')), wordEl),
          pad.el,
          countEl,
        );
      }
    }
    wordEl.textContent = x.word || '';
    countEl.textContent = x.guessedCount ? t('draw.player.guessedBy', { n: x.guessedCount }) : '';
  }
  draw(d);
  return {
    update: (x: Turn) => draw(x as DrawerTurn),
    destroy() {
      clearInterval(flush);
      bar.stop();
      pad?.destroy();
    },
  };
}

// ----------------------------------------------------------------- guesser

function guesserTurn(root: HTMLElement, d: WatcherTurn, api: Api) {
  const { t, vibrate, emojiImg, faceEl } = api;
  const bar = timerBar();
  const top = h('div.g-top');
  const maskBox = h('div');
  const board = new DrawBoard({ cls: 'draw-canvas.drp-view' });
  const status = h('div.drp-status');
  const feed = h('div.drp-feed');
  const entry = textEntry({
    placeholder: t('draw.player.placeholder'),
    max: 40,
    sendLabel: t('draw.player.send'),
    vibrate,
    autocapitalize: 'words',
    onSubmit: (text) => api.send({ a: 'guess', text }),
  });
  const waitEl = h('div.p-center.drp-wait');
  root.append(
    h('div.g-col.drp', top, bar.el, maskBox, board.canvas, waitEl, status, entry.el, feed),
  );
  api.send({ a: 'sync' });

  function draw(x: WatcherTurn) {
    bar.set(x.endsAt);
    const drawer = api.player(x.drawer);
    // the audience view has no own result
    const solved = 'solved' in x ? x.solved : null;
    const word = 'word' in x ? x.word : null;
    clear(top).append(
      h('span', t('common.round', { n: x.round, total: x.rounds })),
      h('span', api.audience ? t('common.audience') : t('draw.drawing', { name: drawer.name })),
    );
    clear(maskBox);
    if (x.mask) maskBox.append(miniMask(solved && word ? [...word] : x.mask));
    const choosing = x.phase === 'choose';
    board.canvas.classList.toggle('hidden', choosing);
    clear(waitEl);
    if (choosing)
      waitEl.append(
        faceEl(drawer, 64),
        h('div.blink', t('draw.player.isChoosing', { name: drawer.name })),
      );
    entry.el.classList.toggle('hidden', choosing || !!solved);
    // 📳 not guessed yet: buzz shortly before the time is up
    api.attention(choosing || solved ? null : { key: `${x.key}:guess`, endsAt: x.endsAt });
    if (solved) {
      status.className = 'drp-status ok';
      status.textContent = t('draw.player.solved', { n: solved.points });
    } else if (api.audience && !choosing) {
      status.className = 'drp-status';
      status.textContent = t('draw.player.audience');
    }
    clear(feed);
    for (const f of x.feed.slice(-5)) {
      const p = api.player(f.pid);
      feed.append(
        h(
          `div${f.ok ? '.ok' : ''}`,
          f.audience ? emojiImg('👀', 16) : faceEl(p, 16),
          h('b', ` ${p.name}: `),
          f.ok ? t('draw.guessedIt') : f.text,
        ),
      );
    }
  }
  draw(d);
  return {
    update: (x: Turn) => draw(x as WatcherTurn),
    onEvent(e: Ev) {
      if (e.e === 'ops') for (const op of e.ops) board.apply(op);
      else if (e.e === 'sync') board.replay(e.ops);
      else if (e.e === 'close') {
        vibrate([30, 30, 30]);
        status.className = 'drp-status close';
        status.textContent = t('draw.player.close', { text: e.text });
      }
    },
    destroy: () => bar.stop(),
  };
}

function end(root: HTMLElement, d: V<'end'>, api: Api) {
  const { t, emojiImg, vibrate } = api;
  // VIPs can keep the picture (saved as PNG on the server, e.g. on the NAS)
  const status = h('div.muted.drp-saved');
  const saveBtn =
    api.me()?.vip && d.word
      ? h(
          'button.btn.cyan.drp-save',
          {
            onclick: () => {
              vibrate(15);
              saveBtn!.disabled = true;
              status.textContent = t('common.loading');
              api.send({ a: 'save' });
            },
          },
          emojiImg('🖼️', 18),
          t('draw.player.save'),
        )
      : null;
  root.append(
    h(
      'div.p-center',
      h('div.muted', t('draw.wordWas')),
      h('div.qp-big', d.word || '–'),
      'mine' in d ? h(`div.qp-points.pop-in${d.mine ? '' : '.zero'}`, `+${d.mine || 0}`) : null,
      saveBtn,
      saveBtn ? status : null,
    ),
  );
  return {
    onEvent(e: Ev) {
      if (e.e === 'saved') status.textContent = t('draw.player.saved', { file: e.file });
      else if (e.e === 'saveFailed') {
        status.textContent = t('draw.player.saveFailed');
        if (saveBtn) saveBtn.disabled = false;
      }
    },
  };
}
