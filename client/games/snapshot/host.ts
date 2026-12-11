import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar } from '/js/common/ui.js';
import { SnapStage, colorOf, type Runner } from './scene.js';
import { PhotoCam } from './photo3d.js';
import { iconCanvas } from './icons.js';
import {
  buildMap,
  PICKUP_SPOTS,
  POINTS,
  type Caught,
  type PhotoInfo,
  type SnapHostEvent,
  type SnapHostView,
  type SnapTypes,
} from '/shared/games/snapshot.js';
import type { HostApi } from '/js/common/api.js';

type Api = HostApi<SnapTypes>;
type View = SnapHostView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/snapshot/snapshot.css');

/** how long the points of a photo count up in the slideshow (the server waits 2 s) */
const RATE_ANIM = 1800;

/**
 * TV of Schnappschuss Spektakel: the map of the forest (no players – they are on the phones) with
 * what happens, and a side bar with time, points and the latest photos; at the end the slideshow.
 */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, SnapHostEvent>(
    root,
    api,
    { intro, field, show },
    {
      cls: 'snapshot',
      reactions: false,
      keepOut: '.sn-feed',
    },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  return hostIntro(root, api, {
    game: 'snapshot',
    endsAt: d.endsAt,
    music: 'tension',
    rules: [1, 2, 3, 4, ...(d.pickups.length ? [5] : []), 6].map((n) =>
      t(`snapshot.intro.rule${n}`, { cooldown: d.cooldown }),
    ),
    info: h(
      'div.sn-intro-info',
      h('div', t('snapshot.intro.time', { n: d.duration })),
      d.pickups.length
        ? h(
            'div.sn-intro-items',
            d.pickups.map((k) =>
              h('span.sn-intro-item', pixelIcon(k, 3), h('span', t(`snapshot.pickup.${k}`))),
            ),
          )
        : null,
    ),
  });
}

function pixelIcon(kind: Parameters<typeof iconCanvas>[0], k: number): HTMLCanvasElement {
  const c = iconCanvas(kind, k);
  c.className = 'sn-icon';
  return c;
}

function runnersOf(api: Api, order: string[]): Runner[] {
  return order.map((pid) => {
    const p = api.player(pid);
    const canvas = (facing: 'front' | 'back') =>
      api.avatarEl(p, { scale: 1, react: false, facing }).querySelector('canvas')!;
    return {
      pid,
      color: colorOf(p.color || '#ff4f9a'),
      name: p.name,
      front: canvas('front'),
      back: canvas('back'),
    };
  });
}

/** The offscreen 3D camera that renders the photos. */
function photoCam(seed: number, runners: Runner[], stage?: SnapStage): PhotoCam {
  return new PhotoCam({
    map: stage?.map ?? buildMap(seed),
    ground: stage?.ground,
    avatars: runners,
  });
}

// ------------------------------------------------------------------ the round

function field(root: HTMLElement, d: V<'field'>, api: Api) {
  const { t, audio, faceEl } = api;
  audio.playMusic('tension');
  const stageBox = h('div.sn-stage');
  const board = h('div.sn-board');
  const feed = h('div.sn-feed');
  const clock = h('div.sn-clock');
  const bar = timerBar({
    onSecond: (s) => {
      if (s <= 10 && s > 0) audio.tick(s <= 3);
    },
  });
  const over = h('div.sn-over.hidden', h('div.sn-over-title', t('snapshot.board.over')));
  stageBox.append(over);
  root.append(
    h(
      'div.sn-wrap',
      stageBox,
      h(
        'div.sn-side',
        h('div.sn-time', clock, bar.el),
        board,
        h(
          'div.sn-feed-title',
          api.emojiImg('📸', 16, 'inline'),
          ' ',
          h('span.muted', t('snapshot.board.latest')),
        ),
        feed,
      ),
    ),
  );

  const runners = runnersOf(api, d.order);
  const stage = new SnapStage(stageBox, d.seed);
  const cam = photoCam(d.seed, runners, stage);
  let cur = d;
  const shownPhotos = new Set(d.photos.map((p) => p.id));

  const drawBoard = (x: V<'field'>) => {
    const others = x.order.length - 1;
    const rows = [...x.order].sort(
      (a, b) => (x.scores[b] || 0) - (x.scores[a] || 0) || (x.kept[b] || 0) - (x.kept[a] || 0),
    );
    clear(board).append(
      ...rows.map((pid) => {
        const p = api.player(pid);
        const got = x.album[pid] || [];
        return h(
          'div.sn-row',
          { style: { '--c': p.color } },
          faceEl(p, 28),
          h(
            'div.sn-name',
            h('div', p.name),
            h(
              'div.sn-album',
              x.order
                .filter((o) => o !== pid)
                .map((o) =>
                  h(`span.sn-dot${got.includes(o) ? '.on' : ''}`, {
                    style: { background: got.includes(o) ? api.player(o).color : '' },
                    title: api.player(o).name,
                  }),
                ),
              others ? h('span.muted', ` ${got.length}/${others}`) : null,
            ),
          ),
          h('div.sn-kept', String(x.kept[pid] || 0), api.emojiImg('🖼️', 16)),
          h('div.sn-pts', String(x.scores[pid] || 0)),
        );
      }),
    );
  };

  const addPhoto = (p: PhotoInfo, animate: boolean) => {
    const by = api.player(p.pid);
    const pic = cam.render(p);
    pic.className = 'sn-pic';
    const card = h(
      `div.sn-photo${animate ? '.slide-up' : ''}${p.kept ? '' : '.discarded'}`,
      h(
        'div.sn-polaroid',
        pic,
        p.caught.length
          ? h(
              'div.sn-snaps',
              p.caught.map((c) =>
                h(`div.sn-snap${c.counted ? '' : '.old'}`, faceEl(api.player(c.pid), 20)),
              ),
            )
          : null,
        p.kept
          ? null
          : h(
              'div.sn-stamp',
              p.caught.length ? t('snapshot.board.discarded') : t('snapshot.board.nobody'),
            ),
      ),
      h(
        'div.sn-cap',
        faceEl(by, 16),
        h('span', by.name),
        p.zoom > 1.2 ? h('b', `${p.zoom.toFixed(1)}×`) : null,
      ),
    );
    feed.prepend(card);
    while (feed.children.length > 3) feed.lastElementChild!.remove();
  };
  for (const p of d.photos.slice(-3)) addPhoto(p, false);

  const draw = (x: V<'field'>) => {
    cur = x;
    drawBoard(x);
    bar.set(x.done ? null : x.endsAt);
    over.classList.toggle('hidden', !x.done);
    stage.ready.then(() => stage.setPickups(x.pickups));
    if (x.done) audio.fadeOutMusic();
  };
  draw(d);

  // the clock as text (the timer bar is the big picture)
  const clockLoop = setInterval(() => {
    const left = Math.max(0, Math.ceil((cur.endsAt - api.serverNow()) / 1000));
    clock.textContent = cur.done
      ? t('snapshot.board.over')
      : t('snapshot.board.left', {
          t: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`,
        });
  }, 250);

  return {
    update: draw,
    onEvent(e: SnapHostEvent) {
      if (e.e === 'photo') {
        if (shownPhotos.has(e.id)) return;
        shownPhotos.add(e.id);
        stage.ready.then(() => stage.snapped(e, colorOf(api.player(e.pid).color || '#ffffff')));
        addPhoto(e, true);
        audio.click();
        audio.pop();
        if (e.kept) audio.coin();
      } else if (e.e === 'pickup') {
        const [x, y] = PICKUP_SPOTS[e.spot];
        stage.ready.then(() => {
          stage.sparkle(x, y);
          stage.label(t(`snapshot.pickup.${e.kind}`), x, y, 0xffe14d);
        });
        audio.blip();
      } else if (e.e === 'boom') {
        stage.ready.then(() => stage.boom(e.x, e.y, e.respawn));
        audio.knock();
        audio.noise({ t: 0, dur: 0.5, vol: 0.25, hp: 80, lp: 900 });
      } else if (e.e === 'trip') {
        stage.ready.then(() => stage.trip(e.kind, e.x, e.y));
        if (e.kind === 'banana') audio.whoosh();
        else audio.alarm();
      } else if (e.e === 'throw') audio.whoosh();
    },
    destroy() {
      clearInterval(clockLoop);
      bar.stop();
      stage.destroy();
      cam.destroy();
    },
  };
}

// ------------------------------------------------------------------ the slideshow

function stars(n: number, shown: number): HTMLElement {
  return h(
    'span.sn-stars',
    Array.from({ length: 5 }, (_, i) =>
      h(`span.sn-star${i < n ? '.on' : ''}${i < shown ? '' : '.wait'}`, '★'),
    ),
  );
}

function show(root: HTMLElement, d: V<'show'>, api: Api) {
  const { t, audio, faceEl } = api;
  audio.playMusic('tension');
  const cam = photoCam(d.seed, runnersOf(api, d.order));
  const pic = document.createElement('canvas');
  pic.className = 'sn-big-pic';
  const head = h('div.sn-show-head');
  const rows = h('div.sn-rate');
  const totals = h('div.sn-board');
  const pause = h('div.sn-paused.hidden');
  const finalBox = h('div.sn-final.hidden');
  const frame = h('div.sn-big', h('div.sn-big-frame', pic, pause), head, rows);
  root.append(
    h(
      'div.sn-wrap.sn-show',
      h('div.sn-show-main', frame, finalBox),
      h('div.sn-side', h('div.sn-show-title', t('snapshot.show.title')), totals),
    ),
  );

  let shownIdx = -1;
  let anim = 0;
  const drawTotals = (x: V<'show'>) => {
    const order = [...x.order].sort((a, b) => (x.totals[b] || 0) - (x.totals[a] || 0));
    clear(totals).append(
      ...order.map((pid) => {
        const p = api.player(pid);
        const on = !x.final && x.photos[x.idx]?.pid === pid;
        return h(
          `div.sn-row${on ? '.on' : ''}`,
          { style: { '--c': p.color } },
          faceEl(p, 28),
          h('div.sn-name', h('div', p.name)),
          h('div.sn-pts', String(x.totals[pid] || 0)),
        );
      }),
    );
  };

  /** one row per player on the photo: base + distance stars + aim stars = points */
  const rateRows = (caught: Caught[], progress: number) => {
    const n = caught.filter((c) => c.counted).length || 1;
    let k = 0;
    clear(rows).append(
      ...caught.map((c) => {
        const p = api.player(c.pid);
        if (!c.counted)
          return h(
            'div.sn-rate-row.old',
            faceEl(p, 30),
            h('span.sn-rate-name', p.name),
            h('span.muted', t('snapshot.show.already')),
            h('b', '+0'),
          );
        // each counted player gets an equal slice of the animation: 5 + 5 stars
        const local = Math.max(0, Math.min(1, progress * n - k++));
        const shownStars = Math.floor(local * 10.999);
        const dist = Math.min(c.dist, shownStars);
        const aim = Math.min(c.aim, Math.max(0, shownStars - 5));
        const pts = local > 0 ? POINTS.base + POINTS.level * (dist + aim) : 0;
        return h(
          'div.sn-rate-row',
          faceEl(p, 30),
          h('span.sn-rate-name', p.name, c.front ? [' ', api.emojiImg('👀', 16, 'inline')] : ''),
          h(
            'span.sn-rate-part',
            h('small', t('snapshot.show.dist')),
            stars(c.dist, Math.min(5, shownStars)),
          ),
          h(
            'span.sn-rate-part',
            h('small', t('snapshot.show.aim')),
            stars(c.aim, Math.max(0, shownStars - 5)),
          ),
          h('b', `+${pts}`),
        );
      }),
    );
  };

  const animate = (p: PhotoInfo) => {
    cancelAnimationFrame(anim);
    const start = performance.now();
    let lastStars = -1;
    const stepFn = () => {
      const k = Math.min(1, (performance.now() - start) / RATE_ANIM);
      rateRows(p.caught, k);
      const s = Math.floor(k * 20);
      if (s !== lastStars) {
        lastStars = s;
        audio.tick(false);
      }
      if (k < 1) anim = requestAnimationFrame(stepFn);
      else if (p.pts) audio.coin();
    };
    stepFn();
  };

  const draw = (x: V<'show'>) => {
    drawTotals(x);
    const p = x.photos[x.idx];
    frame.classList.toggle('hidden', x.final || !p);
    finalBox.classList.toggle('hidden', !x.final);
    if (x.final) {
      cancelAnimationFrame(anim);
      const order = [...x.order].sort((a, b) => (x.totals[b] || 0) - (x.totals[a] || 0));
      clear(finalBox).append(
        h('div.sn-show-title', t('snapshot.show.final')),
        h(
          'div.sn-final-list',
          order.map((pid, i) => {
            const pl = api.player(pid);
            return h(
              'div.sn-final-row.slide-up',
              { style: { '--c': pl.color, animationDelay: `${i * 0.15}s` } },
              h('span.sn-rank', `${i + 1}.`),
              faceEl(pl, 44),
              h('span.sn-rate-name', pl.name),
              h('b', t('snapshot.label', { n: x.totals[pid] || 0 })),
            );
          }),
        ),
      );
      if (shownIdx !== -2) audio.fanfare();
      shownIdx = -2;
      return;
    }
    if (!p) return;
    const by = api.player(p.pid);
    if (x.idx !== shownIdx) {
      shownIdx = x.idx;
      cam.render(p, pic);
      pic.classList.remove('flash');
      void pic.offsetWidth;
      pic.classList.add('flash');
      audio.click();
      clear(head).append(
        faceEl(by, 30),
        h('span', t('snapshot.show.by', { name: by.name })),
        h(
          'span.chip',
          p.zoom > 1.2
            ? t('snapshot.show.zoom', { z: p.zoom.toFixed(1) })
            : api.emojiImg('📷', 16, 'inline'),
        ),
        h('span.muted', t('snapshot.show.of', { n: x.idx + 1, total: x.photos.length })),
      );
      if (x.stage === 'rate' && !x.paused) animate(p);
      else rateRows(p.caught, 1);
    } else if (x.stage === 'hold') {
      cancelAnimationFrame(anim);
      rateRows(p.caught, 1);
    }
    pause.classList.toggle('hidden', !x.paused);
    if (x.paused)
      clear(pause).append(
        api.emojiImg('⏸', 16, 'inline'),
        ` ${t('snapshot.show.paused', { name: api.player(x.paused).name })}`,
      );
  };
  draw(d);

  return {
    update: draw,
    destroy() {
      cancelAnimationFrame(anim);
      cam.destroy();
    },
  };
}
