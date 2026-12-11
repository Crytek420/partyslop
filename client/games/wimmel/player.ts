import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';
import { poster, sceneView, spriteEl } from './view.js';
import { MAX_MISSES } from '/shared/games/wimmel.js';
import type { PlayerApi } from '/js/common/api.js';
import type { WimmelPlayerView, WimmelTypes, XY } from '/shared/games/wimmel.js';

type Api = PlayerApi<WimmelTypes>;
type View = WimmelPlayerView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/wimmel/wimmel.css');

/** Phone of "Wimmelbild": zoom, tap the wanted person, lock in. */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api>(
    root,
    api,
    { intro, wait, wanted, search, reveal, scores },
    { cls: 'wimmel', fallback: (r) => playerMessage(r, api.t('common.wait')) },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  return playerIntro(root, api, {
    game: 'wimmel',
    rules: [1, 2, 3, 4].map((n) => t(`wimmel.intro.rule${n}`)),
  });
}

function wait(root: HTMLElement, _d: V<'wait'>, api: Api) {
  return playerMessage(root, api.t('common.wait'), { icon: '🔍' });
}

function wanted(root: HTMLElement, d: V<'wanted'>, api: Api) {
  const { t, vibrate } = api;
  vibrate(30);
  const bar = timerBar();
  bar.set(d.endsAt);
  root.append(
    h(
      'div.g-col.wm-p',
      h(
        'div.g-top',
        h('span', t('common.round', { n: d.round, total: d.rounds })),
        h('span', t(`wimmel.maps.${d.map}`)),
      ),
      bar.el,
      h(
        'div.wm-pwanted',
        poster(d.look, { scale: 10, cls: 'pop-in' }),
        h('div.big.blink', t('wimmel.remember')),
      ),
    ),
  );
  return { destroy: () => bar.stop() };
}

function search(root: HTMLElement, d: V<'search'>, api: Api) {
  const { t, vibrate, fmt } = api;
  const bar = timerBar();
  bar.set(d.endsAt);
  let cur = d;
  let pin: XY | null = null;
  let sending = false;
  let thawTimer: ReturnType<typeof setTimeout> | null = null;
  const frozen = () => cur.frozenUntil > api.serverNow();
  const locked = () => !!cur.found || cur.out;

  const btn = h('button.btn.green.wm-lock', { disabled: true }, t('wimmel.player.lock'));
  const status = h('div.wm-status');
  const banner = h('div.wm-banner');
  const tries = h('div.wm-tries');
  const ice = h(
    'div.wm-ice',
    h('div.wm-ice-text', t('wimmel.player.frozen')),
    h('div.wm-ice-secs'),
  );
  const view = sceneView(d.scene, {
    interactive: true,
    onPin(xy) {
      if (locked() || frozen() || sending) return;
      vibrate(10);
      pin = xy;
      view.setPin(xy);
      draw();
    },
  });
  btn.addEventListener('click', () => {
    if (!pin || locked() || frozen() || sending) return;
    sending = true;
    vibrate(25);
    api.send({ a: 'lock', x: pin[0], y: pin[1] });
    draw();
  });
  const zoom = h(
    'div.wm-zoom',
    h('button.btn.ghost.small', { onclick: () => view.zoom(1.6) }, t('wimmel.player.zoomIn')),
    h('button.btn.ghost.small', { onclick: () => view.zoom(0.625) }, t('wimmel.player.zoomOut')),
  );
  const mini = h('div.wm-mini', spriteEl(d.look, 3));
  root.append(
    h(
      'div.g-col.wm-p.wm-psearch',
      h('div.g-top', h('span', t('common.round', { n: d.round, total: d.rounds })), tries),
      bar.el,
      h('div.wm-pscene', view.el, mini, zoom, ice, banner),
      status,
      btn,
    ),
  );

  let shownMisses = d.misses.length;
  function draw() {
    const x = cur;
    view.clearMarkers();
    for (const m of x.misses) view.addMarker(m, h('div.wm-x', '✕'), 'miss');
    if (x.found) view.addMarker(x.found.at, h('div.wm-check', '✓'), 'hit pop-in');
    else if (pin && !x.out) view.setPin(pin);
    view.setHint(x.hint);
    clear(tries).append(
      ...Array.from({ length: MAX_MISSES }, (_, i) => h(`i${i < x.misses.length ? '.x' : ''}`)),
    );
    const isFrozen = frozen();
    ice.classList.toggle('on', isFrozen);
    if (thawTimer) clearTimeout(thawTimer);
    thawTimer = null;
    if (isFrozen) {
      const tick = () => {
        const left = cur.frozenUntil - api.serverNow();
        if (left <= 0) {
          draw();
          return;
        }
        (ice.lastChild as HTMLElement).textContent = String(Math.ceil(left / 1000));
        thawTimer = setTimeout(tick, Math.min(250, left));
      };
      tick();
    }
    btn.disabled = !pin || locked() || isFrozen || sending;
    btn.classList.toggle('hidden', locked());
    banner.classList.toggle('on', !!x.found);
    if (x.found) {
      clear(banner).append(
        h('div.wm-banner-title', t('wimmel.player.found')),
        h('div.qp-points', `+${x.found.points}`),
        h(
          'div',
          t('wimmel.player.foundIn', {
            secs: fmt(Math.round(x.found.ms / 100) / 10),
            place: x.found.place,
          }),
        ),
      );
      status.className = 'wm-status';
      status.textContent = t('common.waitOthers');
    } else if (x.out) {
      status.className = 'wm-status bad';
      clear(status).append(h('div', t('wimmel.player.out')));
    } else if (x.misses.length) {
      const left = MAX_MISSES - x.misses.length;
      status.className = 'wm-status bad';
      status.textContent =
        left === 1 ? t('wimmel.player.missLast') : t('wimmel.player.miss', { n: left });
    } else {
      status.className = 'wm-status';
      status.textContent = x.hint
        ? t('wimmel.hint')
        : t(pin ? 'wimmel.player.pinned' : 'wimmel.player.tap');
    }
    api.attention(locked() ? null : { key: x.key, endsAt: x.endsAt });
  }
  draw();
  return {
    update(x: V<'search'>) {
      const wasFound = !!cur.found;
      cur = x;
      sending = false;
      if (x.misses.length > shownMisses) {
        shownMisses = x.misses.length;
        pin = null;
        view.setPin(null);
        vibrate([80, 40, 80]);
      }
      if (x.found && !wasFound) {
        vibrate([30, 30, 60, 30, 120]);
        view.focus(x.found.at, 6);
      }
      draw();
    },
    destroy() {
      bar.stop();
      view.destroy();
      if (thawTimer) clearTimeout(thawTimer);
    },
  };
}

function reveal(root: HTMLElement, d: V<'reveal'>, api: Api) {
  const { t, fmt, vibrate } = api;
  const view = sceneView(d.scene, { interactive: true });
  const m = d.mine;
  root.append(
    h(
      'div.g-col.wm-p',
      m && m.ms != null
        ? h('div.qp-points.pop-in', `+${m.points}`)
        : h('div.big', t('wimmel.player.notFound')),
      m && m.ms != null
        ? h('div.center', t('wimmel.secs', { n: fmt(Math.round(m.ms / 100) / 10) }))
        : null,
      h('div.wm-pscene', view.el),
    ),
  );
  for (const p of m?.pins || []) if (m?.ms == null) view.addMarker(p, h('div.wm-x', '✕'), 'miss');
  view.spotlight(d.target);
  requestAnimationFrame(() =>
    view.focus([d.target.x + d.target.w / 2, d.target.y + d.target.h / 2], 5),
  );
  if (m?.ms != null) vibrate([60, 30, 60]);
  return { destroy: () => view.destroy() };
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
