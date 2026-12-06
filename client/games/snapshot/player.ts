import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro } from '/js/common/ui.js';
import { probeMotion } from '/js/common/motion.js';
import { Controller, joystick, padButton, padSession, tilt as tiltEl, type PpTilt } from '/js/common/controller/index.js';
import { iconCanvas } from './icons.js';
import { FOV_V, GRENADE_MAX_CHARGE_MS, STUNNED, type Item, type SnapPlayerEvent, type SnapPlayerView, type SnapTypes, type ViewRow } from '/shared/games/snapshot.js';
import type { PlayerApi } from '/js/common/api.js';

type Api = PlayerApi<SnapTypes>;
type View = SnapPlayerView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/snapshot/snapshot.css');

/** Phone of Schnappschuss Spektakel: a game pad (joystick, tilt, shutter, item) with a little viewfinder. */
export function mount(root: HTMLElement, api: Api) {
  probeMotion();
  return screenRouter<View, Api, SnapPlayerEvent>(root, api, { intro, play, show }, { cls: 'snap-p' });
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

function itemIcon(item: Item | null): Node {
  if (!item) return h('span.sn-noitem', '·');
  const c = iconCanvas(item, 4);
  c.className = 'sn-icon';
  return c;
}

function play(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, vibrate, faceEl } = api;
  if (d.done) return doneScreen(root, d, api);

  const stick = joystick({ label: t('snapshot.player.stick') }, t('snapshot.player.stick'));
  const shutter = padButton({ label: t('snapshot.player.shutter') }, api.emojiImg('📸', 48));
  const itemBtn = padButton({ label: t('snapshot.player.item'), class: 'sn-item' });
  const tilt = tiltOf(api);
  const kept = h('span.chip.sn-score');
  const clock = h('span.chip');
  const chip = h('span.chip.sn-chip.hidden');
  const status = h('div.sn-status');
  const targets = h('div.sn-targets');
  const pitchText = h('div.sn-pitch');
  const zoomText = h('div.sn-zoom');
  const power = h('div.sn-power.hidden', h('div.sn-power-bar'));
  const stunned = h('div.sn-stunned.hidden');
  const vf = h(`div.sn-vf${d.viewfinder ? '' : '.blind'}`,
    h('div.sn-corner.tl'), h('div.sn-corner.tr'), h('div.sn-corner.bl'), h('div.sn-corner.br'),
    h('div.sn-cross'), targets, pitchText, zoomText, stunned,
    d.viewfinder ? h('div.sn-nothing', t('snapshot.player.nothing')) : null);
  const album = h('div.sn-palbum');
  const toast = h('div.sn-toast');
  const flash = h('div.sn-pflash');
  const pad = h('div.sn-pad',
    h('div.sn-left', stick),
    h('div.sn-mid', h('div.sn-hud', kept, chip, clock), h('div.sn-rotate', t('snapshot.player.rotate')), vf, status, album),
    h('div.sn-right', tilt, h('div.sn-btns', itemBtn, power, shutter)),
    flash, toast,
    matchMedia('(pointer: fine)').matches ? h('div.sn-keys', t('snapshot.player.keys')) : null);
  root.append(pad);
  const release = padSession(pad);

  let cur = d;
  /** the shutter was pressed with a charged flash: zooming until it is let go */
  let aiming = false;
  let chargeAt = 0;
  let powerRaf = 0;

  const setStatus = () => {
    const ready = shutter.ready;
    status.textContent = t(aiming ? 'snapshot.player.zooming' : ready ? 'snapshot.player.ready' : 'snapshot.player.charging');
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
    if (STUNNED.includes(cur.status!)) return;
    aiming = true;
    vibrate(10);
    setStatus();
  });
  // registered before the controller: the photo goes out before the pad says "let go"
  shutter.addEventListener('hold', (e) => {
    if ((e as CustomEvent<boolean>).detail || !aiming) return;
    aiming = false;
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

  // the item: hold to charge a grenade throw, let go to use it
  itemBtn.addEventListener('press', () => {
    if (!cur.item) return;
    chargeAt = performance.now();
    if (cur.item !== 'grenade') return;
    power.classList.remove('hidden');
    const loop = () => {
      const k = Math.min(1, (performance.now() - chargeAt) / GRENADE_MAX_CHARGE_MS);
      power.style.setProperty('--p', String(k));
      if (chargeAt) powerRaf = requestAnimationFrame(loop);
    };
    loop();
  });
  itemBtn.addEventListener('hold', (e) => {
    if ((e as CustomEvent<boolean>).detail || !chargeAt) return;
    const k = Math.min(1, (performance.now() - chargeAt) / GRENADE_MAX_CHARGE_MS);
    chargeAt = 0;
    cancelAnimationFrame(powerRaf);
    power.classList.add('hidden');
    api.send({ a: 'use', power: Math.round(k * 100) / 100 });
    vibrate(25);
  });

  const ctl = new Controller({
    send: (s) => api.send({ a: 'pad', ...s }),
    stick,
    tilt,
    buttons: [{ el: shutter, bit: 0, key: ' ' }, { el: itemBtn, bit: 1, key: 'f' }],
  });
  ctl.start();

  let shownItem: Item | null | undefined;
  const drawInfo = (x: V<'play'>) => {
    kept.textContent = t('snapshot.player.kept', { n: x.kept });
    clear(album).append(h('span.muted', `${t('snapshot.player.album')} `), ...x.others.map((pid) => h(`span.sn-pface${x.album.includes(pid) ? '.got' : ''}`, faceEl(api.player(pid), 22))));
    if (x.item !== shownItem) {
      shownItem = x.item;
      clear(itemBtn).append(itemIcon(x.item));
      itemBtn.toggleAttribute('disabled', !x.item);
      itemBtn.title = x.item ? t(`snapshot.pickup.${x.item}`) : t('snapshot.player.noItem');
    }
    const stun = !!x.status && STUNNED.includes(x.status);
    stunned.classList.toggle('hidden', !stun);
    stunned.className = `sn-stunned${stun ? ` ${x.status}` : ' hidden'}`;
    stunned.textContent = stun ? t(`snapshot.status.${x.status}`) : '';
    if (stun) aiming = false;
    pad.dataset.status = x.status || '';
  };
  drawInfo(d);
  cool(d.readyAt);
  const clockLoop = setInterval(() => {
    const now = api.serverNow();
    const left = Math.max(0, Math.ceil((cur.endsAt - now) / 1000));
    clock.textContent = `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    const sLeft = Math.ceil((cur.statusUntil - now) / 1000);
    chip.classList.toggle('hidden', !cur.status || sLeft <= 0);
    if (cur.status && sLeft > 0) chip.textContent = `${t(`snapshot.status.${cur.status}`)} ${sLeft}s`;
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
  const drawView = (rows: ViewRow[], pitch: number, zoom: number) => {
    pitchText.textContent = `${pitch > 0 ? '▲' : pitch < 0 ? '▼' : '•'} ${Math.abs(Math.round(pitch))}°`;
    zoomText.textContent = zoom > 1.05 ? `🔍 ${zoom.toFixed(1)}×` : '';
    vf.style.setProperty('--zoom', String(zoom));
    vf.classList.toggle('zoomed', zoom > 1.05);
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
      el.classList.toggle('old', cur.album.includes(pid));
      const arrow = el.querySelector('.sn-arrow')!;
      arrow.textContent = inside ? '' : Math.abs(vy) > Math.abs(hx) ? (vy > 0 ? '▲' : '▼') : hx > 0 ? '▶' : '◀';
      el.style.left = `${50 + Math.max(-1.08, Math.min(1.08, hx)) * 46}%`;
      el.style.top = `${50 - Math.max(-1.08, Math.min(1.08, vy)) * 46}%`;
      // nearer (or zoomed in) = bigger
      el.style.setProperty('--k', String(Math.max(0.55, Math.min(1.4, (8 * zoom) / Math.max(4, dist)))));
    }
    for (const [pid, el] of faces) {
      if (seen.has(pid)) continue;
      el.remove();
      faces.delete(pid);
    }
    vf.classList.toggle('empty', !rows.length);
    // where to tilt: the players' heights on the tilt gauge
    tilt.setMarks(rows.map(([pid, , vy]) => ({ value: pitch + vy * (FOV_V / 2 / zoom), color: api.player(pid).color || '#fff' })));
  };
  drawView([], 0, 1);

  const names = (pids: string[]) => pids.map((p) => api.player(p).name).join(', ');

  return {
    update(x: V<'play'>) {
      cur = x;
      drawInfo(x);
      cool(x.readyAt);
    },
    onEvent(e: SnapPlayerEvent) {
      if (e.e === 'vf') drawView(e.v, e.pitch, e.zoom);
      else if (e.e === 'shot') {
        if (!e.caught.length) say(t('snapshot.player.nobody'), 'miss');
        else if (!e.kept) say(t('snapshot.player.discarded', { names: names(e.caught.map((c) => c.pid)) }), 'miss');
        else {
          say(t('snapshot.player.got', { names: names(e.caught.filter((c) => c.counted).map((c) => c.pid)) }), 'hit');
          vibrate([40, 40, 80]);
        }
      } else if (e.e === 'snapped') {
        say(t(e.front ? 'snapshot.player.snappedFront' : 'snapshot.player.snapped', { name: api.player(e.by).name }), 'snapped');
        vibrate([80, 40, 80]);
      } else if (e.e === 'hit') {
        say(e.by === api.me()?.id ? t('snapshot.player.hitSelf') : t('snapshot.player.hit', { name: api.player(e.by).name }), 'snapped');
        vibrate([200, 60, 200]);
      } else if (e.e === 'trip') {
        say(t(e.kind === 'banana' ? 'snapshot.player.tripBanana' : 'snapshot.player.tripClaymore'), 'snapped');
        vibrate([120, 40, 120]);
      }
    },
    destroy() {
      ctl.stop();
      release();
      clearInterval(clockLoop);
      cancelAnimationFrame(powerRaf);
      if (toastTimer) clearTimeout(toastTimer);
    },
  };
}

function doneScreen(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, faceEl } = api;
  root.append(h('div.p-center.sn-done',
    api.emojiImg('📸', 72),
    h('div.qp-big', t('snapshot.player.done')),
    h('div.big', t('snapshot.player.kept', { n: d.kept })),
    h('div.sn-palbum', h('span.muted', `${t('snapshot.player.album')} `), d.others.map((pid) => h(`span.sn-pface${d.album.includes(pid) ? '.got' : ''}`, faceEl(api.player(pid), 28))))));
  return {};
}

/** The slideshow: whose photo it is, its points once rated – and a button to stop it. */
function show(root: HTMLElement, d: V<'show'>, api: Api) {
  const { t, faceEl } = api;
  const box = h('div.p-center.sn-pshow');
  const btn = h('button.btn.big.sn-stop', { onclick: () => api.send({ a: 'stop' }) });
  root.append(box);
  const draw = (x: V<'show'>) => {
    if (x.final) {
      clear(box).append(api.emojiImg('🏆', 64), h('div.qp-big', t('snapshot.player.final')), h('div.big', t('snapshot.player.total', { n: x.total })));
      return;
    }
    const owner = api.player(x.owner);
    btn.textContent = x.paused ? t('snapshot.player.go') : t('snapshot.player.stop');
    btn.classList.toggle('paused', !!x.paused);
    clear(box).append(
      h('div.sn-pshow-owner', faceEl(owner, 36), h('span', t('snapshot.player.showOf', { name: owner.name })), h('span.muted', `${x.idx + 1}/${x.count}`)),
      x.caught.length ? h('div.sn-pshow-caught', x.caught.map((c) => h(`span.sn-pface${c.counted ? '.got' : ''}`, faceEl(api.player(c.pid), 30)))) : h('div.sn-pshow-caught', '…'),
      h('div.big.sn-score', x.pts ? t('snapshot.player.rating', { n: x.pts }) : ''),
      btn,
      h('div.muted', t('snapshot.player.total', { n: x.total })));
  };
  draw(d);
  return { update: draw };
}
