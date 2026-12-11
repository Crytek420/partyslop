import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar } from '/js/common/ui.js';
import { cardEl, pileEl, suitImg, SUIT_NAME } from '/js/common/cards.js';
import { reactAvatars, wearClownHat, type LiveEl, type Pose } from '/js/common/pixel.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type {
  Card,
  DurakEvent,
  DurakHostView,
  DurakTable,
  DurakTypes,
} from '/shared/games/durak.js';
import type { BaseApi } from '/js/common/api.js';

type Api = HostApi<DurakTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<DurakTypes, 'hostEvent'>;
type View = DurakHostView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/css/cards.css');
useCss('/games/durak/durak.css');

/** TV of "Dummkopf". */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, table, end },
    {
      cls: 'durak',
      onDestroy: () => api.audio.setIntensity(0),
      keepOut: '.dk-center',
    },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  const rules = [1, 2, 3, 4].map((n) => t(`durak.intro.rule${n}`));
  if (d.schieben) rules.push(t('durak.intro.schieben'));
  if (d.cheating) rules.push(t('durak.intro.cheat'));
  const r = hostIntro(root, api, { game: 'durak', endsAt: d.endsAt, rules, info: null });
  root
    .querySelector('.g-intro')
    ?.append(
      h(
        'div.chip.info.dk-trump-info',
        t('durak.intro.info', { n: d.players }),
        cardEl(d.trumpCard, { w: '3.2vw' }),
        suitImg(d.trumpCard.slice(-1), 28),
        SUIT_NAME[d.trumpCard.slice(-1)],
      ),
    );
  return r;
}

/** One line per event for the ticker. */
export function eventText(api: BaseApi, ev: DurakEvent): string | null {
  const { t } = api;
  const n = (pid: string) => api.player(pid).name;
  switch (ev.e) {
    case 'take':
      return t('durak.ev.take', { name: n(ev.pid) });
    case 'transfer':
      return t('durak.ev.transfer', { name: n(ev.pid), to: n(ev.to) });
    case 'took':
      return t('durak.ev.took', { name: n(ev.pid), n: ev.n });
    case 'beaten':
      return t('durak.ev.beaten', { name: n(ev.pid) });
    case 'caught':
      return t('durak.ev.caught', { name: n(ev.pid), by: n(ev.by) });
    case 'false_alarm':
      return t('durak.ev.false_alarm', { name: n(ev.pid) });
    case 'got_away':
      return ev.cheats.map((c) => t('durak.ev.got_away', { name: n(c.pid) })).join(' · ');
    case 'out':
      return ev.pids.map((p) => t('durak.ev.out', { name: n(p) })).join(' · ');
    default:
      return null;
  }
}

/**
 * The table: attack cards with the defense cards on top. `seen` (a Set kept by the screen)
 * makes only newly played cards animate – the table is rebuilt on every update.
 */
export function tableEl(
  d: Pick<DurakTable, 'table' | 'limit'>,
  {
    onTarget = null,
    cw = '6vw',
    seen = null,
  }: { onTarget?: ((i: number) => void) | null; cw?: string; seen?: Set<Card> | null } = {},
) {
  const el = h('div.dk-table', { style: { '--cw': cw } });
  const anim = (c: Card, cls: string) => {
    if (seen?.has(c)) return '';
    seen?.add(c);
    return cls;
  };
  d.table.forEach((tp, i) => {
    // open attacks are drop zones for the phone's cardDrag ("pair:<i>")
    const pair = h(
      `div.dk-pair${!tp.d && onTarget ? '.target' : ''}`,
      {
        onclick: !tp.d && onTarget ? () => onTarget(i) : null,
        'data-drop': tp.d ? null : `pair:${i}`,
      },
      cardEl(tp.a, { cls: anim(tp.a, 'slide-up') }),
      tp.d ? cardEl(tp.d, { cls: `dk-def ${anim(tp.d, 'pop-in')}` }) : null,
    );
    el.append(pair);
  });
  // cards that left the table may come back later (after taking) and animate again
  if (seen)
    for (const c of [...seen]) if (!d.table.some((tp) => tp.a === c || tp.d === c)) seen.delete(c);
  for (let i = d.table.length; i < d.limit; i++)
    el.append(h('div.dk-pair.slot', h('div.pcard.empty')));
  return el;
}

/** The resting face of a seat: relieved when out, pondering while defending, sad while taking. */
function basePose(pid: string, x: V<'table'>): Pose {
  if (x.seats.find((q) => q.pid === pid)?.out) return 'proud';
  if (pid !== x.defender) return 'idle';
  if (x.taking) return 'sad';
  return x.table.some((tp) => !tp.d) ? 'thinking' : 'idle';
}

/** The emotions players act out on game events (for a moment, then back to their resting face). */
function reactions(e: Ev): [string, Pose][] {
  switch (e.e) {
    case 'beaten':
      return [[e.pid, 'happy']];
    case 'took':
      return [[e.pid, 'disappointed']];
    case 'transfer':
      return [
        [e.pid, 'laughing'],
        [e.to, 'surprised'],
      ];
    case 'caught':
      return [
        [e.pid, 'surprised'],
        [e.by, 'proud'],
      ];
    case 'false_alarm':
      return [[e.pid, 'angry']];
    case 'got_away':
      return e.cheats.map((c): [string, Pose] => [c.pid, 'laughing']);
    case 'out':
      return e.pids.map((p): [string, Pose] => [p, 'happy']);
    case 'over':
      return e.durak ? [[e.durak, 'sad']] : [];
    default:
      return [];
  }
}

interface SeatEl {
  el: HTMLElement;
  face: LiveEl;
  fan: HTMLElement;
  n: HTMLElement;
  badge: HTMLElement;
  /** card backs in the fan */
  shown: number;
}

/**
 * The TV: the players' heads across the top (frame = role, the hand as a fan of card backs), the
 * deck on the left, the table in the middle, the discard pile on the right. Seats are built once,
 * so the heads can act out game events and emotes without being repainted away.
 */
function table(root: HTMLElement, d: V<'table'>, api: Api) {
  const { t, audio, faceEl } = api;
  audio.stopMusic(); // card games: sound effects only
  const bar = timerBar({
    onSecond: (s) => {
      if (s <= 5 && s > 0) audio.tick(s <= 3);
    },
  });
  const seatsEl = h('div.dk-seats');
  const center = h('div.dk-center');
  const deckSide = h('div.dk-side');
  const discardSide = h('div.dk-side');
  const ticker = h('div.dk-ticker');
  const flash = h('div.dk-flash');
  const seen = new Set<Card>();
  const seatEls = new Map<string, SeatEl>();
  let flashTimer = 0;
  root.append(seatsEl, h('div.dk-main', deckSide, center, discardSide), ticker, bar.el, flash);

  function seat(pid: string): SeatEl {
    let s = seatEls.get(pid);
    if (s) return s;
    const p = api.player(pid);
    const face = faceEl(p, 96, 'dk-face');
    const n = h('span.dk-n');
    const badge = h('span.dk-badge');
    const fan = h('div.dk-fan');
    const el = h(
      'div.dk-seat',
      fan,
      h('div.dk-head', face, n, h('div.dk-seat-name', p.name)),
      badge,
    );
    s = { el, face, fan, n, badge, shown: -1 };
    seatEls.set(pid, s);
    seatsEl.append(el);
    return s;
  }

  function showFlash(text: string | null, cls: string, ms: number) {
    if (!text) return;
    clearTimeout(flashTimer);
    clear(flash).append(h(`div.dk-flash-box.pop-in.${cls}`, ...api.iconText(text)));
    flashTimer = window.setTimeout(() => clear(flash), ms);
  }

  function draw(x: V<'table'>) {
    for (const st of x.seats) {
      const s = seat(st.pid);
      s.el.className = `dk-seat${st.role ? ` ${st.role}` : ''}${st.out ? ' isout' : ''}${st.online ? '' : ' offline'}`;
      s.n.textContent = String(st.n);
      const badge = st.out
        ? ['out', t('durak.out', { n: st.out })]
        : st.role
          ? [st.role, t(`durak.role.${st.role}`)]
          : st.passed
            ? ['passed', t('durak.passed')]
            : null;
      s.badge.className = badge ? `dk-badge ${badge[0]}` : 'dk-badge hidden';
      s.badge.textContent = badge ? badge[1] : '';
      s.face.ppBase?.(basePose(st.pid, x));
      // the hand as a fan of card backs
      const shown = Math.min(st.n, 12);
      if (shown !== s.shown) {
        s.shown = shown;
        clear(s.fan);
        const spread = Math.min(9, 60 / Math.max(shown, 1));
        for (let i = 0; i < shown; i++)
          s.fan.append(
            h('div.dk-back', { style: { '--r': `${(i - (shown - 1) / 2) * spread}deg` } }),
          );
      }
    }
    clear(center).append(tableEl(x, { seen, cw: '6.8vw' }));
    if (x.taking)
      center.append(
        h('div.dk-taking.blink', t('durak.taking', { name: api.player(x.defender).name })),
      );
    clear(deckSide).append(
      h(
        'div.dk-deck',
        x.deck ? cardEl(x.trumpCard, { cls: 'dk-trumpcard', w: '5vw' }) : null,
        pileEl(x.deck, { w: '5vw' }),
        h('div.muted', t('durak.deck')),
      ),
      h('div.dk-trump', suitImg(x.trump, 36), t('durak.trump')),
    );
    clear(discardSide).append(
      h('div.dk-discard', pileEl(x.discard, { w: '4vw' }), h('div.muted', t('durak.discard'))),
    );
    clear(ticker);
    for (const ev of x.log) {
      const s = eventText(api, ev);
      if (s) ticker.append(h(`div.dk-ev.${ev.e}`, s));
    }
    while (ticker.childElementCount > 3) ticker.firstChild?.remove();
    bar.set(x.closing ? null : x.endsAt);
  }
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      for (const [pid, pose] of reactions(e)) reactAvatars(pid, pose, seatsEl);
      // picking up cards makes no sound – the faces say enough
      if (e.e === 'attack' || e.e === 'defend') audio.flip();
      else if (e.e === 'transfer') {
        audio.flip();
        showFlash(eventText(api, e), 'transfer', 1600);
      } else if (e.e === 'beaten') audio.coin();
      else if (e.e === 'out') audio.fanfare();
      else if (e.e === 'caught' || e.e === 'false_alarm') {
        audio[e.e === 'caught' ? 'alarm' : 'buzzer']();
        showFlash(eventText(api, e), e.e, 2500);
      }
    },
    destroy: () => {
      bar.stop();
      clearTimeout(flashTimer);
    },
  };
}

function end(root: HTMLElement, d: V<'end'>, api: Api) {
  const { t, avatarEl, audio } = api;
  audio.sad();
  const p = d.durak ? api.player(d.durak) : null;
  const av = p ? avatarEl(p, { pose: 'angry', scale: 8 }) : null;
  // the Dummkopf gets the clown hat
  if (av) wearClownHat(av, 8);
  root.append(
    h(
      'div.g-center',
      av,
      h('h1.dk-durak', p ? t('durak.durakIs', { name: p.name }) : t('durak.noDurak')),
      d.hand.length
        ? h(
            'div.phand',
            { style: { '--cw': '5vw', '--n': String(d.hand.length) } },
            d.hand.map((c) => cardEl(c)),
          )
        : null,
    ),
  );
  return {};
}
