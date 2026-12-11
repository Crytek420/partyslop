import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';
import { mapView } from './map.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import type { GeoPlayerView, GeoTypes, XY } from '/shared/games/geo.js';

type Api = PlayerApi<GeoTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<GeoTypes, 'playerEvent'>;
type View = GeoPlayerView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/geo/geo.css');

/** Phone of "Kartenraten": drop a pin on the map. */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, guess, reveal, scores },
    { fallback: (r) => playerMessage(r, api.t('common.wait')) },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  return playerIntro(root, api, {
    game: 'geo',
    rules: [1, 2, 3].map((n) => t(`geo.intro.rule${n}`)),
  });
}

function guess(root: HTMLElement, d: V<'guess'>, api: Api) {
  const { t, vibrate } = api;
  const bar = timerBar();
  bar.set(d.endsAt);
  let pin = d.pin;
  let sent = !!d.pin;
  const btn = h('button.btn.green.geo-confirm', { disabled: true }, t('geo.player.confirm'));
  const status = h('div.muted.center.geo-status', t('geo.player.tapMap'));
  const map = mapView(d.map, {
    interactive: true,
    onPin(xy: XY) {
      if (sent) return;
      vibrate(10);
      pin = xy;
      btn.disabled = false;
    },
  });
  btn.addEventListener('click', () => {
    if (!pin || sent) return;
    sent = true;
    vibrate([30, 30, 60]);
    api.send({ a: 'pin', x: pin[0], y: pin[1] });
    show();
  });
  const zoom = h(
    'div.geo-zoom',
    h('button.btn.ghost.small', { onclick: () => map.zoom(1.6) }, t('geo.player.zoomIn')),
    h('button.btn.ghost.small', { onclick: () => map.zoom(0.625) }, t('geo.player.zoomOut')),
  );
  const q =
    d.photo && !d.name
      ? h('img.px.geo-pphoto', { src: d.photo, alt: '' })
      : h('div.geo-pname', d.name);
  root.append(
    h(
      'div.g-col.geo-p',
      h(
        'div.g-top',
        h('span', t('common.round', { n: d.round, total: d.rounds })),
        h('span', d.name ? t('geo.whereIs') : t('geo.whereWas')),
      ),
      bar.el,
      q,
      h('div.geo-map-wrap', map.el, zoom),
      status,
      btn,
    ),
  );
  function show() {
    api.attention(sent ? null : { key: d.key, endsAt: d.endsAt });
    if (sent) {
      btn.disabled = true;
      btn.textContent = t('geo.player.sent');
      status.textContent = t('common.waitOthers');
      map.setPin(pin);
    }
  }
  if (d.pin) map.setPin(d.pin);
  show();
  return {
    destroy() {
      bar.stop();
      map.destroy();
    },
  };
}

function reveal(root: HTMLElement, d: V<'reveal'>, api: Api) {
  const { t, fmt, vibrate, faceEl, emojiImg } = api;
  const map = mapView(d.map);
  map.addMarker(d.target, emojiImg('🚩', 28), 'flag');
  if (d.mine) {
    map.addMarker(d.mine.xy, faceEl(api.me(), 22), 'face');
    map.line(d.mine.xy, d.target, '#ffd23f');
    if (d.mine.points >= 800) vibrate([60, 30, 60]);
  }
  root.append(
    h(
      'div.g-col.geo-p',
      h('div.geo-pname', d.name),
      d.mine
        ? h(`div.qp-points.pop-in${d.mine.points ? '' : '.zero'}`, `+${d.mine.points}`)
        : h('div.big', t('geo.player.noPin')),
      d.mine ? h('div.center', t('geo.player.distance', { n: fmt(d.mine.km) })) : null,
      h('div.geo-map-wrap', map.el),
      d.info ? h('div.muted.center', d.info) : null,
    ),
  );
  return { destroy: () => map.destroy() };
}

function scores(root: HTMLElement, d: V<'scores'>, api: Api) {
  const { t, fmt } = api;
  root.append(
    h(
      'div.p-center',
      d.rank ? h('div.qp-big', t('quiz.player.rank', { rank: d.rank, total: d.players })) : null,
      h('div.title', fmt(d.score ?? 0)),
      d.delta ? h('div.qp-points.pop-in', `+${d.delta}`) : null,
      h('div.muted.blink', t('common.wait')),
    ),
  );
  return {};
}
