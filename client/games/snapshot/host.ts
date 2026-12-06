import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar } from '/js/common/ui.js';
import { SnapStage, colorOf, type Runner } from './scene.js';
import type { HostApi } from '/js/common/api.js';
import type { PhotoInfo, SnapHostEvent, SnapHostView, SnapTypes } from '/shared/games/snapshot.js';

type Api = HostApi<SnapTypes>;
type View = SnapHostView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/snapshot/snapshot.css');

/** TV of Schnappschuss Spektakel: the forest (PixiJS) and a side bar with scores and the last photos. */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, SnapHostEvent>(root, api, { intro, field }, { cls: 'snapshot', reactions: false });
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  return hostIntro(root, api, {
    game: 'snapshot', icon: '📸', endsAt: d.endsAt, music: 'tension',
    rules: [1, 2, 3, 4, 5].map((n) => t(`snapshot.intro.rule${n}`, { cooldown: d.cooldown })),
    info: t('snapshot.intro.time', { n: d.duration }),
  });
}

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
  root.append(h('div.sn-wrap', stageBox, h('div.sn-side', h('div.sn-time', clock, bar.el), board, h('div.sn-feed-title', '📸'), feed)));

  const runners: Runner[] = d.order.map((pid) => {
    const p = api.player(pid);
    const canvas = (facing: 'front' | 'back') => api.avatarEl(p, { scale: 1, react: false, facing }).querySelector('canvas')!;
    return { pid, color: colorOf(p.color || '#ff4f9a'), name: p.name, front: canvas('front'), back: canvas('back') };
  });
  const stage = new SnapStage(stageBox, d.seed, runners, d.tick);
  let cur = d;
  const shownPhotos = new Set(d.photos.map((p) => p.id));

  const drawBoard = (x: V<'field'>) => {
    const others = x.order.length - 1;
    const rows = [...x.order].sort((a, b) => (x.scores[b] || 0) - (x.scores[a] || 0));
    clear(board).append(...rows.map((pid) => {
      const p = api.player(pid);
      const got = x.album[pid] || [];
      return h('div.sn-row', { style: { '--c': p.color } },
        faceEl(p, 28),
        h('div.sn-name', h('div', p.name), h('div.sn-album', x.order.filter((o) => o !== pid).map((o) => h(`span.sn-dot${got.includes(o) ? '.on' : ''}`, { style: { background: got.includes(o) ? api.player(o).color : '' }, title: api.player(o).name })),
          others ? h('span.muted', ` ${got.length}/${others}`) : null)),
        h('div.sn-pts', String(x.scores[pid] || 0)));
    }));
  };

  const addPhoto = (p: PhotoInfo, animate: boolean) => {
    const by = api.player(p.pid);
    const card = h(`div.sn-photo${animate ? '.slide-up' : ''}`,
      h('div.sn-polaroid', p.caught.length
        ? p.caught.map((c) => h('div.sn-snap', faceEl(api.player(c.pid), 30), c.fresh ? h('span.sn-new', t('snapshot.board.fresh')) : null, c.front ? h('span.sn-front', '👀') : null))
        : h('div.sn-empty', t('snapshot.board.nobody'))),
      h('div.sn-cap', faceEl(by, 16), h('span', by.name), h('b', p.pts ? `+${p.pts}` : '±0')));
    feed.prepend(card);
    while (feed.children.length > 4) feed.lastElementChild!.remove();
  };
  for (const p of d.photos.slice(-4)) addPhoto(p, false);

  const draw = (x: V<'field'>) => {
    cur = x;
    drawBoard(x);
    bar.set(x.done ? null : x.endsAt);
    over.classList.toggle('hidden', !x.done);
    if (x.done) audio.fadeOutMusic();
  };
  draw(d);

  // the clock as text (the timer bar is the big picture)
  const clockLoop = setInterval(() => {
    const left = Math.max(0, Math.ceil((cur.endsAt - api.serverNow()) / 1000));
    clock.textContent = cur.done ? t('snapshot.board.over') : t('snapshot.board.left', { t: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` });
  }, 250);

  return {
    update: draw,
    onEvent(e: SnapHostEvent) {
      if (e.e === 'tick') stage.push(e.s);
      else if (e.e === 'photo') {
        if (shownPhotos.has(e.id)) return;
        shownPhotos.add(e.id);
        stage.ready.then(() => stage.flash(e, colorOf(api.player(e.pid).color || '#ffffff')));
        addPhoto(e, true);
        audio.click();
        audio.pop();
        if (e.caught.some((c) => c.fresh)) audio.ding();
        else if (e.caught.length) audio.coin();
      }
    },
    destroy() {
      clearInterval(clockLoop);
      bar.stop();
      stage.destroy();
    },
  };
}
