import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';
import { cardEl, handEl, suitImg, rankOf, cardDrag, type DropVerdict } from '/js/common/cards.js';
import { tableEl } from './host.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import {
  beats,
  type Card,
  type DurakMsg,
  type DurakPlayerView,
  type DurakTypes,
} from '/shared/games/durak.js';

type Api = PlayerApi<DurakTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<DurakTypes, 'playerEvent'>;
type View = DurakPlayerView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/css/cards.css');
useCss('/games/durak/durak.css');

/** Phone of "Dummkopf": your hand, the table and the moves. */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, table, end },
    { fallback: (r) => playerMessage(r, api.t('common.wait')) },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  const rules = [2, 3, 4].map((n) => t(`durak.intro.rule${n}`));
  if (d.schieben) rules.push(t('durak.intro.schieben'));
  if (d.cheating) rules.push(t('durak.intro.cheat'));
  const r = playerIntro(root, api, { game: 'durak', rules });
  root.querySelector('.p-center')?.append(handEl(d.hand, { w: '46px' }));
  return r;
}

function table(root: HTMLElement, d: V<'table'>, api: Api) {
  const { t, vibrate, faceEl } = api;
  const me = api.me()?.id;
  let cur = d;
  let selected = new Set<Card>();
  const bar = timerBar();
  const seats = h('div.dkp-seats');
  const status = h('div.dkp-status');
  // the whole table takes attacks; the open attack cards in it (pair:<i>) take defenses
  const tableBox = h('div.dkp-table', { 'data-drop': 'table' });
  const handBox = h('div.dkp-hand');
  const btns = h('div.dkp-btns');
  const seen = new Set<Card>();
  root.append(h('div.g-col.dkp', seats, bar.el, tableBox, status, handBox, btns));

  const send = (msg: DurakMsg) => {
    vibrate(15);
    api.send(msg);
  };
  const openPairs = (x: V<'table'>) =>
    x.table.map((tp, i) => (!tp.d ? i : -1)).filter((i) => i >= 0);
  /** Whether I may play at all right now (illegal cards only when cheating is on). */
  const canPlay = (x: V<'table'>) =>
    me === x.defender ? !x.taking && openPairs(x).length > 0 : x.canAttack;
  const verdict = (ok: boolean): DropVerdict => (ok ? true : cur.cheating ? 'warn' : false);

  /** Defender: may this card push the attack on ("Schieben")? */
  const canPush = (x: V<'table'>, c: Card) => me === x.defender && x.transfer.includes(c);

  // drag & drop: hand → table (attack) or hand → an open attack card (defend); the defender pushes
  // on by dropping a card of the same rank onto the free table; tapping still works
  const drag = cardDrag(root, {
    vibrate,
    canDrag: () => canPlay(cur),
    // picking up a selected card takes all selected ones along (same rank, attacking only)
    group: (c) => (me !== cur.defender && selected.has(c) ? [...selected] : [c]),
    accepts(zone, cards) {
      const x = cur;
      if (!canPlay(x)) return false;
      if (me !== x.defender)
        return zone === 'table' && verdict(cards.every((c) => x.legal.includes(c)));
      if (cards.length !== 1) return false;
      if (zone === 'table' && canPush(x, cards[0])) return true;
      const open = openPairs(x);
      // dropped anywhere on the table: fine if only one attack is open
      const i =
        zone === 'table'
          ? open.length === 1
            ? open[0]
            : -1
          : zone.startsWith('pair:')
            ? Number(zone.slice(5))
            : -1;
      return open.includes(i) && verdict(beats(x.table[i].a, cards[0], x.trump));
    },
    onDrop({ zone, cards }) {
      const x = cur;
      if (me !== x.defender) send({ a: 'attack', cards });
      else if (zone === 'table' && canPush(x, cards[0])) send({ a: 'transfer', card: cards[0] });
      else
        send({
          a: 'defend',
          i: zone === 'table' ? openPairs(x)[0] : Number(zone.slice(5)),
          card: cards[0],
        });
      selected.clear();
      draw(cur);
    },
  });

  function tapCard(c: Card) {
    vibrate(6);
    const x = cur;
    if (selected.has(c)) selected.delete(c);
    else if (me === x.defender) selected = new Set([c]);
    else {
      // several cards at once only with the same rank
      const r = rankOf(c);
      for (const s of selected) if (rankOf(s) !== r) selected.delete(s);
      selected.add(c);
    }
    draw(cur);
  }

  function defendAt(i: number) {
    const [card] = selected;
    if (!card) {
      status.textContent = t('durak.player.pickCard');
      return;
    }
    send({ a: 'defend', i, card });
    selected.clear();
  }

  function draw(x: V<'table'>) {
    cur = x;
    bar.set(x.closing ? null : x.endsAt);
    const hand = new Set(x.hand);
    selected = new Set([...selected].filter((c) => hand.has(c)));
    const legal = new Set(x.legal);
    const mineSeat = x.seats.find((s) => s.pid === me);
    clear(seats);
    for (const s of x.seats) {
      if (s.pid === me) continue;
      const p = api.player(s.pid);
      seats.append(
        h(
          `div.dkp-seat${s.role ? `.${s.role}` : ''}${s.out ? '.isout' : ''}`,
          faceEl(p, 22),
          h('span', String(s.n)),
        ),
      );
    }
    seats.append(h('div.dkp-trump', suitImg(x.trump, 18), h('span', String(x.deck))));
    const isDef = me === x.defender;
    clear(tableBox).append(
      tableEl(x, { onTarget: isDef && !x.taking ? defendAt : null, cw: '44px', seen }),
    );

    // what to do?
    let msg = '';
    if (mineSeat?.out) msg = t('durak.player.out', { n: mineSeat.out });
    else if (isDef)
      msg = x.taking
        ? t('durak.player.taking')
        : x.transfer.length
          ? t('durak.player.defendOrPush')
          : x.table.length
            ? t('durak.player.defend')
            : t('durak.player.wait');
    else if (me === x.attacker && !x.table.length) msg = t('durak.player.yourTurnAttack');
    else if (x.canAttack || x.canPass) msg = t('durak.player.throwIn');
    status.className = 'dkp-status';
    status.textContent = msg;
    // 📳 a move only I can make (defend, open the attack): buzz shortly before the time is up
    // (the start of a bout already buzzes via the 'bout' event)
    const mustAct =
      !mineSeat?.out &&
      !x.closing &&
      ((isDef && !x.taking && openPairs(x).length > 0) || (me === x.attacker && !x.table.length));
    api.attention(mustAct ? { key: `${x.key}:${x.endsAt}`, endsAt: x.endsAt } : null);

    // with cheating on, everything is playable (illegal cards are marked)
    const dim = new Set(x.hand.filter((c) => !legal.has(c)));
    const playable = x.cheating ? canPlay(x) : true;
    clear(handBox).append(
      handEl(x.hand, { selected, dim, onTap: playable ? tapCard : null, w: '50px' }),
    );

    clear(btns);
    const sel = [...selected];
    if (x.canAttack && !isDef) {
      const illegal = sel.some((c) => !legal.has(c));
      btns.append(
        h(
          `button.btn${illegal ? '.red' : '.yellow'}`,
          {
            disabled: !sel.length || (illegal && !x.cheating),
            onclick: () => {
              send({ a: 'attack', cards: sel });
              selected.clear();
            },
          },
          ...api.iconText(
            illegal && x.cheating ? t('durak.player.cheatPlay') : t('durak.player.play'),
          ),
        ),
      );
    }
    if (isDef && sel.length && !x.taking) {
      const open = openPairs(x);
      if (open.length === 1) {
        const ok = beats(x.table[open[0]].a, sel[0], x.trump);
        if (ok || x.cheating)
          btns.append(
            h(
              `button.btn${ok ? '.yellow' : '.red'}`,
              { onclick: () => defendAt(open[0]) },
              api.emojiImg(ok ? '🛡️' : '🤫', 16, 'inline'),
              ' ',
              cardEl(sel[0], { w: '22px' }),
            ),
          );
      }
      if (canPush(x, sel[0])) {
        btns.append(
          h(
            'button.btn',
            {
              onclick: () => {
                send({ a: 'transfer', card: sel[0] });
                selected.clear();
              },
            },
            api.emojiImg('➡️', 16, 'inline'),
            ' ',
            t('durak.player.transfer'),
            ' ',
            cardEl(sel[0], { w: '22px' }),
          ),
        );
      }
    }
    if (x.canTake)
      btns.append(
        h('button.btn.cyan', { onclick: () => send({ a: 'take' }) }, t('durak.player.take')),
      );
    if (x.canPass)
      btns.append(
        h('button.btn.green', { onclick: () => send({ a: 'pass' }) }, t('durak.player.pass')),
      );
    if (x.canAccuse)
      btns.append(
        h(
          'button.btn.red.dkp-accuse',
          { onclick: () => send({ a: 'accuse' }) },
          api.emojiImg('🚨', 16, 'inline'),
          ' ',
          t('durak.player.accuse'),
        ),
      );
    drag.refresh();
  }
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'error') {
        vibrate([40, 30, 40]);
        status.className = 'dkp-status err';
        status.textContent =
          t(`durak.player.errors.${e.error}`) === `durak.player.errors.${e.error}`
            ? e.error
            : t(`durak.player.errors.${e.error}`);
      } else if ((e.e === 'caught' && e.pid === me) || (e.e === 'false_alarm' && e.pid === me))
        vibrate([200, 60, 200]);
      else if (e.e === 'bout' && (e.attacker === me || e.defender === me)) vibrate([40, 30, 40]);
    },
    destroy: () => {
      bar.stop();
      drag.destroy();
    },
  };
}

function end(root: HTMLElement, d: V<'end'>, api: Api) {
  const { t } = api;
  const me = api.me()?.id;
  const mine = d.ranking.find((r) => r.pid === me);
  root.append(
    h(
      'div.p-center',
      me === d.durak
        ? h('div.qp-big', t('durak.player.youAreDurak'))
        : mine
          ? h('div.qp-big', t('durak.player.out', { n: mine.rank }))
          : null,
      d.durak
        ? h('div.big', t('durak.durakIs', { name: api.player(d.durak).name }))
        : h('div.big', t('durak.noDurak')),
    ),
  );
  return {};
}
