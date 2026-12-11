import { h, clear, append } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar, type TimerBar } from '/js/common/ui.js';
import { boardEl, handEl, moveClock } from './board.js';
import { QUIET_LIMIT } from '/shared/games/muehle.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi, BaseApi } from '/js/common/api.js';
import type { MuehleBoard, MuehleHostView, MuehleTypes, Side } from '/shared/games/muehle.js';

type Api = HostApi<MuehleTypes>;
type Ev = GamePart<MuehleTypes, 'hostEvent'>;
type View = MuehleHostView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/muehle/muehle.css');

/** TV of Mühle: every board that is played in parallel. */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, play },
    {
      cls: 'muehle',
      keepOut: '.mh-board',
    },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t, faceEl } = api;
  const rules = [1, 2, 3, 4].map((n) => t(`muehle.intro.rule${n}`));
  if (d.flying) rules.push(t('muehle.intro.flying'));
  const r = hostIntro(root, api, { game: 'muehle', endsAt: d.endsAt, rules, info: null });
  const vs = (pid: string, side: Side) =>
    h(
      `div.mh-vs-p.${side ? 'black' : 'white'}`,
      faceEl(api.player(pid), 36),
      h('span', api.player(pid).name),
    );
  root.querySelector('.g-intro .rules')?.after(
    h(
      'div.mh-pairs',
      d.pairs.map(([w, b]) =>
        h('div.panel.mh-pair.slide-up', vs(w, 0), h('span.mh-vs', 'vs'), vs(b, 1)),
      ),
      d.bench.map((pid) =>
        h('div.chip.mh-bench', t('muehle.intro.bench', { name: api.player(pid).name })),
      ),
    ),
  );
  return r;
}

/** "zieht", "springt", "nimmt einen Stein!" … for the player to move. */
export function phaseText(api: BaseApi, b: MuehleBoard): string {
  const s = b.turn;
  if (b.removing) return api.t('muehle.phase.remove');
  if (b.hand[s] > 0) return api.t('muehle.phase.place');
  const n = b.cells.filter((c) => c === s).length;
  return api.t(b.flying && n === 3 ? 'muehle.phase.fly' : 'muehle.phase.move');
}

export function resultText(api: BaseApi, b: MuehleBoard): { head: string; reason: string } | null {
  const r = b.result;
  if (!r) return null;
  const reason = api.t(`muehle.result.reason.${r.reason}`, { max: QUIET_LIMIT });
  if (r.winner === null) return { head: api.t('muehle.result.draw'), reason };
  return { head: api.t('muehle.result.win', { name: api.player(b.pids[r.winner]).name }), reason };
}

/** The number of stones a side has lost. */
export const lost = (b: MuehleBoard, s: Side) =>
  9 - b.hand[s] - b.cells.filter((c) => c === s).length;

function play(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, audio, faceEl } = api;
  audio.playMusic('thinking');
  const n = d.boards.length;
  const head = h('div.mh-head');
  const grid = h(`div.mh-grid.n${n}`);
  root.append(head, grid);

  // one panel per board, rebuilt on every update (cheap: 24 points)
  const clock = moveClock();
  const panels = d.boards.map(() => {
    const bar = timerBar({
      onSecond: (s) => {
        if (s <= 5 && s > 0) audio.tick(s <= 3);
      },
    });
    const left = h('div.mh-side');
    const right = h('div.mh-side');
    const center = h('div.mh-center');
    const status = h('div.mh-status');
    const el = h('div.panel.mh-panel', left, h('div.mh-mid', center, bar.el, status), right);
    grid.append(el);
    return { el, left, right, center, status, bar };
  });

  const sideEl = (b: MuehleBoard, s: Side) => {
    const p = api.player(b.pids[s]);
    const toMove = !b.result && b.turn === s;
    const won = b.result?.winner === s;
    return [
      h(
        `div.mh-face${toMove ? '.turn' : ''}`,
        faceEl(p, n > 2 ? 44 : 64),
        won ? h('div.mh-crown', api.emojiImg('👑', 28)) : null,
      ),
      h('div.mh-name', p.name),
      h(`div.mh-color.${s ? 'black' : 'white'}`, t(`muehle.side.${s}`)),
      handEl(b.hand[s], s),
      lost(b, s) ? h('div.mh-lost', t('muehle.taken', { n: lost(b, s) })) : null,
    ];
  };

  function draw(x: V<'play'>) {
    const running = x.boards.filter((b) => !b.result).length;
    append(clear(head), [
      h(
        'div.mh-running',
        x.done ? t('muehle.allDone') : n > 1 ? t('muehle.running', { n: running, total: n }) : '',
      ),
      x.bench.length
        ? h(
            'div.mh-benchline',
            t('muehle.benchList'),
            x.bench.map((pid) =>
              h('span.mh-benchp', faceEl(api.player(pid), 24), api.player(pid).name),
            ),
          )
        : null,
    ]);
    x.boards.forEach((b, i) => {
      const P = panels[i];
      if (!P) return;
      P.el.classList.toggle('over', !!b.result);
      P.el.dataset.turn = b.result ? '' : String(b.turn);
      append(clear(P.left), sideEl(b, 0));
      append(clear(P.right), sideEl(b, 1));
      clear(P.center).append(boardEl(b, { clock }));
      const res = resultText(api, b);
      clear(P.status);
      if (res) P.status.append(h('div.mh-result.pop-in', res.head), h('div.muted', res.reason));
      else {
        P.status.append(
          h(
            `div.mh-turn${b.removing ? '.removing' : ''}`,
            api.player(b.pids[b.turn]).name,
            ' ',
            phaseText(api, b),
          ),
        );
        if (b.quiet >= QUIET_LIMIT - 10)
          P.status.append(h('div.muted', t('muehle.quiet', { n: b.quiet, max: QUIET_LIMIT })));
      }
      P.bar.set(b.result ? null : b.endsAt);
    });
  }
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'place') audio.knock();
      else if (e.e === 'move') audio.click();
      else if (e.e === 'mill') audio.ding();
      else if (e.e === 'remove') audio.whoosh();
      else if (e.e === 'over') audio.fanfare();
    },
    destroy: () => panels.forEach((P: { bar: TimerBar }) => P.bar.stop()),
  };
}
