import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar, standingsBoard } from '/js/common/ui.js';
import { poster, sceneView } from './view.js';
import { MAX_MISSES } from '/shared/games/wimmel.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type { WimmelHostView, WimmelTypes } from '/shared/games/wimmel.js';

type Api = HostApi<WimmelTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<WimmelTypes, 'hostEvent'>;
type View = WimmelHostView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/wimmel/wimmel.css');

/** TV of "Wimmelbild". */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, wanted, search, reveal, scores },
    {
      cls: 'wimmel',
      onDestroy: () => api.audio.setIntensity(0),
      keepOut: '.wm-poster, .wm-scene-box',
    },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  return hostIntro(root, api, {
    game: 'wimmel',
    endsAt: d.endsAt,
    rules: [1, 2, 3, 4].map((n) => t(`wimmel.intro.rule${n}`)),
    info: t('wimmel.intro.info', { rounds: d.rounds, time: d.time }),
  });
}

function header(api: Api, d: { round: number; rounds: number }, extra: Node | null = null) {
  return h(
    'div.g-header',
    h('div.chip.round', api.t('common.round', { n: d.round, total: d.rounds })),
    extra,
  );
}

function wanted(root: HTMLElement, d: V<'wanted'>, api: Api) {
  const { t, audio } = api;
  audio.fadeOutMusic(0.3);
  audio.ding();
  const bar = timerBar();
  bar.set(d.endsAt);
  root.append(
    header(api, d, h('div.chip', t('wimmel.in', { map: t(`wimmel.maps.${d.map}`) }))),
    h(
      'div.wm-wanted',
      poster(d.look, { scale: 0, cls: 'big', text: false }),
      h('div.wm-remember.blink', t('wimmel.remember')),
    ),
    bar.el,
  );
  return { destroy: () => bar.stop() };
}

function search(root: HTMLElement, d: V<'search'>, api: Api) {
  const { t, audio, faceEl } = api;
  audio.playMusic('thinking');
  audio.setIntensity(0.3);
  const bar = timerBar({
    label: true,
    onSecond: (s) => {
      if (s <= 5 && s > 0) audio.tick(s <= 3);
    },
  });
  bar.set(d.endsAt);
  const view = sceneView(d.scene);
  const rows = h('div.wm-rows');
  const count = h('div.wm-count');
  const hintNote = h('div.wm-hintnote');
  root.append(
    header(api, d),
    h(
      'div.wm-layout',
      h(
        'div.wm-side',
        poster(d.look, { scale: 0, cls: 'side', text: false }),
        count,
        hintNote,
        rows,
      ),
      h('div.wm-scene-box', view.el),
    ),
    bar.el,
  );
  const draw = (x: V<'search'>) => {
    const found = new Map(x.found.map((f, i) => [f.pid, i]));
    const out = new Set(x.out);
    clear(rows);
    const order = [...x.players].sort((a, b) => (found.get(a) ?? 99) - (found.get(b) ?? 99));
    for (const pid of order) {
      const p = api.player(pid);
      const misses = x.misses[pid] ?? 0;
      const f = found.has(pid);
      const status = f
        ? h('span.wm-ok', found.get(pid) === 0 ? '🥇 ✓' : '✓')
        : h(
            'span.wm-tries',
            ...Array.from({ length: MAX_MISSES }, (_, i) => h(`i${i < misses ? '.x' : ''}`)),
          );
      rows.append(
        h(
          `div.wm-row${f ? '.found' : ''}${out.has(pid) ? '.out' : ''}`,
          faceEl(p, 30),
          h('span.gname', p.name),
          status,
        ),
      );
    }
    count.textContent = t('wimmel.found', { n: x.found.length, total: x.players.length });
    view.setHint(x.hint);
    hintNote.textContent = x.hint ? t('wimmel.hint') : '';
  };
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'found') audio.coin();
      else if (e.e === 'miss') audio.blip();
      else if (e.e === 'hint') {
        audio.ding();
        audio.setIntensity(0.6);
      }
    },
    destroy() {
      bar.stop();
      view.destroy();
    },
  };
}

function reveal(root: HTMLElement, d: V<'reveal'>, api: Api) {
  const { t, audio, faceEl, fmt } = api;
  audio.fadeOutMusic(0.4);
  const view = sceneView(d.scene);
  const list = h('div.wm-results');
  root.append(
    header(api, d),
    h(
      'div.wm-layout',
      h('div.wm-side', poster(d.look, { scale: 0, cls: 'side', text: false }), list),
      h('div.wm-scene-box', view.el),
    ),
  );
  const timers: ReturnType<typeof setTimeout>[] = [];
  const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
  const center: [number, number] = [d.target.x + d.target.w / 2, d.target.y + d.target.h / 2];
  later(400, () => {
    audio.ding();
    view.spotlight(d.target);
    view.addMarker([center[0], d.target.y], h('div.wm-arrow', '▼'), 'arrow pop-in');
  });
  // where everybody locked in last (finders sit on the target, so only show misses)
  d.results
    .filter((r) => r.ms == null && r.pins.length)
    .forEach((r, i) =>
      later(900 + i * 120, () => {
        view.addMarker(r.pins[r.pins.length - 1], faceEl(api.player(r.pid), 26), 'face pop-in');
      }),
    );
  const sorted = [...d.results].sort(
    (a, b) => b.points - a.points || (a.ms ?? 1e9) - (b.ms ?? 1e9),
  );
  sorted.forEach((r, i) =>
    later(1200 + i * 250, () => {
      const p = api.player(r.pid);
      list.append(
        h(
          'div.wm-row.slide-up',
          faceEl(p, 30),
          h('span.gname', p.name),
          h(
            'span.muted',
            r.ms == null
              ? t('wimmel.missed')
              : t('wimmel.secs', { n: fmt(Math.round(r.ms / 100) / 10) }),
          ),
          h(`b${r.points ? '' : '.zero'}`, `+${r.points}`),
        ),
      );
      if (r.points) audio.blip();
    }),
  );
  if (!d.results.some((r) => r.ms != null))
    later(1200, () => list.prepend(h('div.muted', t('wimmel.nobody'))));
  return {
    destroy() {
      timers.forEach(clearTimeout);
      view.destroy();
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
