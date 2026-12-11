import { h, clear } from '/js/common/dom.js';
import {
  useCss,
  screenRouter,
  hostIntro,
  timerBar,
  doneFaces,
  standingsBoard,
} from '/js/common/ui.js';
import { mapView } from './map.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type { GeoHostView, GeoTypes } from '/shared/games/geo.js';

type Api = HostApi<GeoTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<GeoTypes, 'hostEvent'>;
type View = GeoHostView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/geo/geo.css');

/** TV of "Kartenraten". */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, guess, reveal, scores },
    { cls: 'geo', onDestroy: () => api.audio.setIntensity(0) },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  const rules = [1, 2, 3].map((n) => t(`geo.intro.rule${n}`));
  if (d.mode === 'photo') rules.push(t('geo.intro.rule4'));
  return hostIntro(root, api, {
    game: 'geo',
    endsAt: d.endsAt,
    rules,
    info: t('geo.intro.info', { rounds: d.rounds, time: d.time }),
  });
}

function header(api: Api, d: { round: number; rounds: number }) {
  return h(
    'div.g-header',
    h('div.chip.round', api.t('common.round', { n: d.round, total: d.rounds })),
  );
}

function prompt(api: Api, d: { photo: string | null; name: string | null }) {
  const { t } = api;
  if (d.photo && !d.name)
    return h(
      'div.geo-prompt',
      h('div.geo-q', t('geo.whereWas')),
      h('img.px.geo-photo.pop-in', { src: d.photo, alt: '' }),
    );
  return h(
    'div.geo-prompt',
    h('div.geo-q', t('geo.whereIs')),
    h('div.geo-name.pop-in', d.name),
    d.photo ? h('img.px.geo-photo.small', { src: d.photo, alt: '' }) : null,
  );
}

function guess(root: HTMLElement, d: V<'guess'>, api: Api) {
  const { t, audio } = api;
  audio.playMusic('thinking');
  audio.setIntensity(0.3);
  const bar = timerBar({
    label: true,
    onSecond: (s) => {
      if (s <= 5 && s > 0) audio.tick(s <= 3);
    },
  });
  bar.set(d.endsAt);
  const map = mapView(d.map);
  const faces = h('div');
  const count = h('div.muted.geo-count');
  root.append(
    header(api, d),
    h(
      'div.geo-layout',
      h('div.geo-side', prompt(api, d), faces, count),
      h('div.geo-map-box', map.el),
    ),
    bar.el,
  );
  const draw = (x: V<'guess'>) => {
    clear(faces).append(doneFaces(api, x.players, new Set(x.done)));
    count.textContent = t('geo.done', { n: x.done.length, total: x.players.length });
  };
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'done') audio.submit();
    },
    destroy() {
      bar.stop();
      map.destroy();
    },
  };
}

function reveal(root: HTMLElement, d: V<'reveal'>, api: Api) {
  const { t, audio, faceEl, emojiImg, fmt } = api;
  audio.fadeOutMusic(0.4);
  const map = mapView(d.map);
  const list = h('div.geo-results');
  root.append(
    header(api, d),
    h(
      'div.geo-layout',
      h(
        'div.geo-side',
        h(
          'div.geo-prompt',
          h('div.geo-q', t('geo.whereIs')),
          h('div.geo-name', d.name),
          d.photo ? h('img.px.geo-photo.small', { src: d.photo, alt: '' }) : null,
        ),
        d.info ? h('div.muted.geo-info', d.info) : null,
        list,
      ),
      h('div.geo-map-box', map.el),
    ),
  );
  const timers: ReturnType<typeof setTimeout>[] = [];
  const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
  // pins drop in, then the flag, then the lines and distances (worst → best)
  d.results.forEach((r, i) =>
    later(300 + i * 150, () => {
      map.addMarker(r.xy, faceEl(api.player(r.pid), 30), 'face pop-in');
      audio.blip();
    }),
  );
  later(600 + d.results.length * 150, () => {
    audio.ding();
    map.addMarker(d.target, emojiImg('🚩', 40), 'flag pop-in');
    const order = [...d.results].reverse();
    order.forEach((r, i) =>
      later(500 + i * 380, () => {
        map.line(r.xy, d.target, api.player(r.pid).color);
        list.prepend(
          h(
            'div.geo-row.slide-up',
            faceEl(api.player(r.pid), 32),
            h('span.gname', api.player(r.pid).name),
            h('span.km', t('geo.km', { n: fmt(r.km) })),
            h(`b${r.points ? '' : '.zero'}`, `+${r.points}`),
          ),
        );
        if (r.points >= 900) audio.coin();
        else audio.blip();
      }),
    );
    if (!d.results.length) list.append(h('div.muted', t('geo.noGuesses')));
  });
  return {
    destroy() {
      timers.forEach(clearTimeout);
      map.destroy();
    },
  };
}

function scores(root: HTMLElement, d: V<'scores'>, api: Api) {
  root.append(
    standingsBoard(api, d.standings, {
      title: api.t(d.last ? 'common.finalStandings' : 'common.standings'),
      label: (s) => api.fmt(s),
    }),
  );
  return {};
}
