import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro } from '/js/common/ui.js';
import { probeMotion } from '/js/common/motion.js';
import { Controller, joystick, padButton, padSession, tilt as tiltEl, type PpTilt } from '/js/common/controller/index.js';
import { FOV_V, type SnapPlayerEvent, type SnapPlayerView, type SnapTypes, type ViewRow } from '/shared/games/snapshot.js';
import type { PlayerApi } from '/js/common/api.js';

type Api = PlayerApi<SnapTypes>;
type View = SnapPlayerView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/snapshot/snapshot.css');

/** Phone of Schnappschuss Spektakel: a game pad (joystick, tilt, shutter) with a little viewfinder. */
export function mount(root: HTMLElement, api: Api) {
  probeMotion();
  return screenRouter<View, Api, SnapPlayerEvent>(root, api, { intro, play }, { cls: 'snap-p' });
}

function tiltOf(api: Api): PpTilt {
  return tiltEl({ 'ask-label': api.t('snapshot.player.allow'), 'calibrate-label': api.t('snapshot.player.calibrate'), 'manual-label': api.t('snapshot.player.tilt'), max: '40' });
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  playerIntro(root, api, { icon: '📸', rules: [2, 3, 4, 5].map((n) => t(`snapshot.intro.rule${n}`, { cooldown: d.cooldown })) });
  // try the tilt before the round starts (and allow the sensors on iPhones – that needs a tap)
  root.querySelector('.g-pintro')?.append(h('div.panel.sn-try', h('div.muted', t('snapshot.player.tilt')), tiltOf(api)));
  return {};
}

function play(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, vibrate, faceEl } = api;
  if (d.done) return doneScreen(root, d, api);

  const stick = joystick({ label: t('snapshot.player.stick') }, t('snapshot.player.stick'));
  const shutter = padButton({ label: t('snapshot.player.shutter') }, api.emojiImg('📸', 48));
  const tilt = tiltOf(api);
  const score = h('span.chip.sn-score');
  const clock = h('span.chip');
  const status = h('div.sn-status');
  const targets = h('div.sn-targets');
  const pitchText = h('div.sn-pitch');
  const vf = h(`div.sn-vf${d.viewfinder ? '' : '.blind'}`,
    h('div.sn-corner.tl'), h('div.sn-corner.tr'), h('div.sn-corner.bl'), h('div.sn-corner.br'),
    h('div.sn-cross'), targets, pitchText,
    d.viewfinder ? h('div.sn-nothing', t('snapshot.player.nothing')) : null);
  const album = h('div.sn-palbum');
  const toast = h('div.sn-toast');
  const flash = h('div.sn-pflash');
  const pad = h('div.sn-pad',
    h('div.sn-left', stick),
    h('div.sn-mid', h('div.sn-hud', score, clock), h('div.sn-rotate', t('snapshot.player.rotate')), vf, status, album),
    h('div.sn-right', tilt, shutter),
    flash, toast,
    matchMedia('(pointer: fine)').matches ? h('div.sn-keys', t('snapshot.player.keys')) : null);
  root.append(pad);
  const release = padSession(pad);

  const ctl = new Controller({
    send: (s) => api.send({ a: 'pad', ...s }),
    stick,
    tilt,
    buttons: [{ el: shutter, bit: 0, key: ' ' }],
  });
  ctl.start();

  let cur = d;
  const setStatus = () => {
    const ready = shutter.ready;
    status.textContent = t(ready ? 'snapshot.player.ready' : 'snapshot.player.charging');
    status.classList.toggle('go', ready);
  };
  const cool = (readyAt: number) => {
    const left = readyAt - api.serverNow();
    if (left > 50) shutter.cooldown(left);
    setStatus();
  };
  shutter.addEventListener('ready', () => {
    setStatus();
    vibrate(15);
  });
  shutter.addEventListener('press', () => {
    api.send({ a: 'shoot' });
    vibrate(35);
    flash.classList.remove('on');
    void flash.offsetWidth;
    flash.classList.add('on');
    // optimistic; the server's readyAt follows with the view
    shutter.cooldown(cur.cooldown * 1000);
    setStatus();
  });
  shutter.addEventListener('denied', () => vibrate([10, 30, 10]));

  const drawInfo = (x: V<'play'>) => {
    score.textContent = t('snapshot.player.score', { n: x.score });
    clear(album).append(h('span.muted', `${t('snapshot.player.album')} `), ...x.others.map((pid) => h(`span.sn-pface${x.album.includes(pid) ? '.got' : ''}`, faceEl(api.player(pid), 22))));
  };
  drawInfo(d);
  cool(d.readyAt);
  const clockLoop = setInterval(() => {
    const left = Math.max(0, Math.ceil((cur.endsAt - api.serverNow()) / 1000));
    clock.textContent = `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  }, 250);

  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  const say = (text: string, cls = '') => {
    toast.textContent = text;
    toast.className = `sn-toast show ${cls}`;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 1800);
  };

  // the viewfinder: faces where the players are in front of the camera
  const faces = new Map<string, HTMLElement>();
  const drawView = (rows: ViewRow[], pitch: number) => {
    pitchText.textContent = `${pitch > 0 ? '▲' : pitch < 0 ? '▼' : '•'} ${Math.abs(Math.round(pitch))}°`;
    if (!cur.viewfinder) return;
    const seen = new Set<string>();
    for (const [pid, hx, vy, dist, front] of rows) {
      seen.add(pid);
      let el = faces.get(pid);
      if (!el) {
        el = h('div.sn-target', faceEl(api.player(pid), 40), h('span.sn-arrow'));
        faces.set(pid, el);
        targets.append(el);
      }
      const inside = Math.abs(hx) <= 1 && Math.abs(vy) <= 1;
      el.classList.toggle('in', inside);
      el.classList.toggle('front', !!front);
      const arrow = el.querySelector('.sn-arrow')!;
      arrow.textContent = inside ? '' : Math.abs(vy) > Math.abs(hx) ? (vy > 0 ? '▲' : '▼') : hx > 0 ? '▶' : '◀';
      el.style.left = `${50 + Math.max(-1.08, Math.min(1.08, hx)) * 46}%`;
      el.style.top = `${50 - Math.max(-1.08, Math.min(1.08, vy)) * 46}%`;
      // nearer = bigger
      el.style.setProperty('--k', String(Math.max(0.55, Math.min(1.25, 8 / Math.max(4, dist)))));
    }
    for (const [pid, el] of faces) {
      if (seen.has(pid)) continue;
      el.remove();
      faces.delete(pid);
    }
    vf.classList.toggle('empty', !rows.length);
    // where to tilt: the players' heights on the tilt gauge
    tilt.setMarks(rows.map(([pid, , vy]) => ({ value: pitch + vy * (FOV_V / 2), color: api.player(pid).color || '#fff' })));
  };
  drawView([], 0);

  return {
    update(x: V<'play'>) {
      cur = x;
      drawInfo(x);
      cool(x.readyAt);
    },
    onEvent(e: SnapPlayerEvent) {
      if (e.e === 'vf') drawView(e.v, e.pitch);
      else if (e.e === 'shot') {
        if (!e.caught.length) say(t('snapshot.player.nobody'), 'miss');
        else {
          say(`${t('snapshot.player.got', { n: e.pts })} ${e.caught.map((c) => api.player(c.pid).name).join(', ')}`, 'hit');
          vibrate([40, 40, 80]);
        }
      } else if (e.e === 'snapped') {
        say(t(e.front ? 'snapshot.player.snappedFront' : 'snapshot.player.snapped', { name: api.player(e.by).name }), 'snapped');
        vibrate([80, 40, 80]);
      }
    },
    destroy() {
      ctl.stop();
      release();
      clearInterval(clockLoop);
      if (toastTimer) clearTimeout(toastTimer);
    },
  };
}

function doneScreen(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, faceEl } = api;
  root.append(h('div.p-center.sn-done',
    api.emojiImg('📸', 72),
    h('div.qp-big', t('snapshot.player.done')),
    h('div.big', t('snapshot.player.score', { n: d.score })),
    h('div.chip', t('snapshot.player.rank', { n: d.rank })),
    h('div.sn-palbum', h('span.muted', `${t('snapshot.player.album')} `), d.others.map((pid) => h(`span.sn-pface${d.album.includes(pid) ? '.got' : ''}`, faceEl(api.player(pid), 28))))));
  return {};
}
