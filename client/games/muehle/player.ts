import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';
import { boardEl, handEl, moveClock } from './board.js';
import { lost, phaseText, resultText } from './host.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import type { MuehleMsg, MuehlePlayerView, MuehleTypes, Side } from '/shared/games/muehle.js';

type Api = PlayerApi<MuehleTypes>;
type Ev = GamePart<MuehleTypes, 'playerEvent'>;
type View = MuehlePlayerView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/muehle/muehle.css');

/** Phone of Mühle: your board, tap to place, move and take. */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, play, bench },
    { fallback: (r) => playerMessage(r, api.t('common.wait')) },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t, faceEl } = api;
  const rules = [1, 2, 3].map((n) => t(`muehle.intro.rule${n}`));
  if (d.flying) rules.push(t('muehle.intro.flying'));
  const opp = api.player(d.opponent);
  playerIntro(root, api, {
    game: 'muehle',
    rules,
    title: t('muehle.player.you', { side: t(`muehle.side.${d.side}`), name: opp.name }),
  });
  root
    .querySelector('.p-center')
    ?.prepend(
      h(
        'div.mhp-vs',
        h(`div.mh-mini.big.${d.side ? 'black' : 'white'}`),
        h('span.mh-vs', 'vs'),
        faceEl(opp, 48),
      ),
    );
  return {};
}

function bench(root: HTMLElement, _d: V<'bench'>, api: Api) {
  return playerMessage(root, api.t('muehle.player.bench'), { icon: '🍿', blink: false });
}

function play(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, vibrate, faceEl } = api;
  let cur = d;
  let selected: number | null = null;
  const clock = moveClock();
  const bar = timerBar();
  const top = h('div.mhp-top');
  const boardBox = h('div.mhp-board');
  const status = h('div.mhp-status');
  root.append(h('div.g-col.mhp', top, bar.el, boardBox, status));

  const send = (msg: MuehleMsg) => {
    vibrate(15);
    selected = null;
    api.send(msg);
  };

  function tap(p: number) {
    const a = cur.act;
    if (!a) return;
    if (a.kind === 'place') return send({ a: 'place', p });
    if (a.kind === 'remove') return send({ a: 'remove', p });
    if (selected !== null && a.moves[selected]?.includes(p))
      return send({ a: 'move', from: selected, to: p });
    vibrate(6);
    selected = selected === p ? null : p;
    draw(cur);
  }

  const playerChip = (s: Side) => {
    const b = cur.board;
    const p = api.player(b.pids[s]);
    const turn = !b.result && b.turn === s;
    return h(
      `div.mhp-p${turn ? '.turn' : ''}${s === cur.me ? '.me' : ''}`,
      h(`div.mh-mini.${s ? 'black' : 'white'}`),
      faceEl(p, 22),
      h('span.mhp-name', p.name),
      b.hand[s] ? h('span.mhp-n', `${b.hand[s]}`) : null,
      lost(b, s) ? h('span.mhp-lost', `−${lost(b, s)}`) : null,
    );
  };

  function draw(x: V<'play'>) {
    cur = x;
    const b = x.board;
    const a = x.act;
    if (!a || a.kind !== 'move' || (selected !== null && !a.moves[selected])) selected = null;
    let can = new Set<number>();
    if (a?.kind === 'place') can = new Set(a.to);
    else if (a?.kind === 'remove') can = new Set(a.from);
    else if (a?.kind === 'move') {
      can = new Set(Object.keys(a.moves).map(Number));
      if (selected !== null) for (const p of a.moves[selected]) can.add(p);
    }
    clear(top).append(playerChip(cur.me), h('span.mh-vs', 'vs'), playerChip(cur.me === 0 ? 1 : 0));
    clear(boardBox).append(boardEl(b, { can, selected, onTap: a ? tap : null, clock }));
    if (b.hand[x.me]) boardBox.append(handEl(b.hand[x.me], x.me));
    bar.set(b.result ? null : b.endsAt);
    // 📳 your move (every move has its own deadline): buzz now and shortly before the time is up;
    // taking a stone right after your own mill needs no extra buzz
    api.attention(
      a && !b.result
        ? { key: `${x.key}:${b.endsAt}`, endsAt: b.endsAt, turn: a.kind !== 'remove' }
        : null,
    );

    clear(status);
    status.className = 'mhp-status';
    const res = resultText(api, b);
    if (res) {
      const w = b.result!.winner;
      status.append(
        h(
          'div.qp-big',
          ...api.iconText(
            w === null
              ? t('muehle.player.draw')
              : w === x.me
                ? t('muehle.player.won')
                : t('muehle.player.lost'),
          ),
        ),
        h('div.muted', res.reason),
        h('div.muted.blink', t('muehle.player.waitOthers')),
      );
    } else if (a) {
      status.classList.add('mine');
      status.textContent =
        a.kind === 'remove'
          ? t('muehle.player.remove')
          : a.kind === 'place'
            ? t('muehle.player.place')
            : a.fly
              ? t('muehle.player.fly')
              : t('muehle.player.move');
    } else {
      status.textContent = `${t('muehle.player.wait', { name: api.player(b.pids[b.turn]).name })} (${phaseText(api, b)})`;
    }
  }
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'error') {
        vibrate([40, 30, 40]);
        const key = `muehle.player.errors.${e.error}`;
        status.className = 'mhp-status err';
        status.textContent = t(key) === key ? e.error : t(key);
      } else if (e.e === 'mill' && e.pid !== api.me()?.id) vibrate([120, 60, 120]);
      else if (e.e === 'over') vibrate(e.winner === api.me()?.id ? [60, 40, 60, 40, 200] : 300);
    },
    destroy: () => bar.stop(),
  };
}
