import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar } from '/js/common/ui.js';
import { cardEl, pileEl, suitImg, SUIT_NAME } from '/js/common/cards.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type { Card, DurakEvent, DurakHostView, DurakTable, DurakTypes } from '/shared/games/durak.js';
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
  return screenRouter<View, Api, Ev>(root, api, { intro, table, end }, { cls: 'durak', onDestroy: () => api.audio.setIntensity(0) });
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  const rules = [1, 2, 3, 4].map((n) => t(`durak.intro.rule${n}`));
  if (d.cheating) rules.push(t('durak.intro.cheat'));
  const r = hostIntro(root, api, { game: 'durak', endsAt: d.endsAt, rules, info: null });
  root.querySelector('.g-intro')?.append(h('div.chip.info.dk-trump-info', t('durak.intro.info', { n: d.players }), cardEl(d.trumpCard, { w: '3.2vw' }), suitImg(d.trumpCard.slice(-1), 28), SUIT_NAME[d.trumpCard.slice(-1)]));
  return r;
}

/** One line per event for the ticker. */
export function eventText(api: BaseApi, ev: DurakEvent): string | null {
  const { t } = api;
  const n = (pid: string) => api.player(pid).name;
  switch (ev.e) {
    case 'take': return t('durak.ev.take', { name: n(ev.pid) });
    case 'took': return t('durak.ev.took', { name: n(ev.pid), n: ev.n });
    case 'beaten': return t('durak.ev.beaten', { name: n(ev.pid) });
    case 'caught': return t('durak.ev.caught', { name: n(ev.pid), by: n(ev.by) });
    case 'false_alarm': return t('durak.ev.false_alarm', { name: n(ev.pid) });
    case 'got_away': return ev.cheats.map((c) => t('durak.ev.got_away', { name: n(c.pid) })).join(' · ');
    case 'out': return ev.pids.map((p) => t('durak.ev.out', { name: n(p) })).join(' · ');
    default: return null;
  }
}

/**
 * The table: attack cards with the defense cards on top. `seen` (a Set kept by the screen)
 * makes only newly played cards animate – the table is rebuilt on every update.
 */
export function tableEl(d: Pick<DurakTable, 'table' | 'limit'>, { onTarget = null, cw = '6vw', seen = null }: { onTarget?: ((i: number) => void) | null; cw?: string; seen?: Set<Card> | null } = {}) {
  const el = h('div.dk-table', { style: { '--cw': cw } });
  const anim = (c: Card, cls: string) => {
    if (seen?.has(c)) return '';
    seen?.add(c);
    return cls;
  };
  d.table.forEach((tp, i) => {
    // open attacks are drop zones for the phone's cardDrag ("pair:<i>")
    const pair = h(`div.dk-pair${!tp.d && onTarget ? '.target' : ''}`, { onclick: !tp.d && onTarget ? () => onTarget(i) : null, 'data-drop': tp.d ? null : `pair:${i}` },
      cardEl(tp.a, { cls: anim(tp.a, 'slide-up') }),
      tp.d ? cardEl(tp.d, { cls: `dk-def ${anim(tp.d, 'pop-in')}` }) : null);
    el.append(pair);
  });
  // cards that left the table may come back later (after taking) and animate again
  if (seen) for (const c of [...seen]) if (!d.table.some((tp) => tp.a === c || tp.d === c)) seen.delete(c);
  for (let i = d.table.length; i < d.limit; i++) el.append(h('div.dk-pair.slot', h('div.pcard.empty')));
  return el;
}

function table(root: HTMLElement, d: V<'table'>, api: Api) {
  const { t, audio, faceEl } = api;
  audio.stopMusic(); // card games: sound effects only
  const bar = timerBar({ onSecond: (s) => { if (s <= 5 && s > 0) audio.tick(s <= 3); } });
  const seatsEl = h('div.dk-seats');
  const center = h('div.dk-center');
  const side = h('div.dk-side');
  const ticker = h('div.dk-ticker');
  const flash = h('div.dk-flash');
  const seen = new Set<Card>();
  root.append(seatsEl, h('div.dk-main', center, side), ticker, bar.el, flash);

  function draw(x: V<'table'>) {
    clear(seatsEl);
    for (const s of x.seats) {
      const p = api.player(s.pid);
      const badge = s.out ? h('span.dk-badge.out', t('durak.out', { n: s.out })) : s.role ? h(`span.dk-badge.${s.role}`, t(`durak.role.${s.role}`)) : s.passed ? h('span.dk-badge.passed', t('durak.passed')) : null;
      const backs = h('div.dk-backs');
      for (let i = 0; i < Math.min(s.n, 12); i++) backs.append(h('div.dk-back'));
      seatsEl.append(h(`div.panel.dk-seat${s.role ? `.${s.role}` : ''}${s.out ? '.isout' : ''}${s.online ? '' : '.offline'}`,
        faceEl(p, 40), h('div.dk-seat-name', p.name), h('div.dk-n', String(s.n)), backs, badge));
    }
    clear(center).append(tableEl(x, { seen }));
    if (x.taking) center.append(h('div.dk-taking.blink', t('durak.taking', { name: api.player(x.defender).name })));
    clear(side).append(
      h('div.dk-deck', x.deck ? cardEl(x.trumpCard, { cls: 'dk-trumpcard', w: '5vw' }) : null, pileEl(x.deck, { w: '5vw' }), h('div.muted', t('durak.deck'))),
      h('div.dk-trump', suitImg(x.trump, 36), t('durak.trump')),
      h('div.dk-discard', pileEl(x.discard, { w: '4vw' }), h('div.muted', t('durak.discard'))));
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
      if (e.e === 'attack' || e.e === 'defend') audio.flip();
      else if (e.e === 'take') audio.knock();
      else if (e.e === 'beaten') audio.coin();
      else if (e.e === 'took') audio.sad();
      else if (e.e === 'out') audio.fanfare();
      else if (e.e === 'caught' || e.e === 'false_alarm') {
        audio[e.e === 'caught' ? 'alarm' : 'buzzer']();
        clear(flash).append(h(`div.dk-flash-box.pop-in.${e.e}`, ...api.iconText(eventText(api, e) || '')));
        setTimeout(() => clear(flash), 2500);
      }
    },
    destroy: () => bar.stop(),
  };
}

function end(root: HTMLElement, d: V<'end'>, api: Api) {
  const { t, avatarEl, audio } = api;
  audio.sad();
  const p = d.durak ? api.player(d.durak) : null;
  root.append(h('div.g-center',
    p ? avatarEl(p, { pose: 'angry', scale: 8 }) : null,
    h('h1.dk-durak', p ? t('durak.durakIs', { name: p.name }) : t('durak.noDurak')),
    d.hand.length ? h('div.phand', { style: { '--cw': '5vw', '--n': String(d.hand.length) } }, d.hand.map((c) => cardEl(c))) : null));
  return {};
}
