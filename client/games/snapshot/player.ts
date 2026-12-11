import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro } from '/js/common/ui.js';
import { probeMotion } from '/js/common/motion.js';
import { landscapeOnly } from '/js/common/landscape.js';
import {
  Controller,
  joystick,
  padButton,
  padSession,
  tilt as tiltEl,
  type PpTilt,
} from '/js/common/controller/index.js';
import { iconCanvas } from './icons.js';
import {
  buildMap,
  DAZZLE_MS,
  GRENADE_MAX_CHARGE_MS,
  STUNNED,
  type Item,
  type SnapPlayerEvent,
  type SnapPlayerView,
  type SnapTypes,
} from '/shared/games/snapshot.js';
import { PhoneStage, frameSize, type PhoneRunner } from './phone3d.js';
import type { PlayerApi } from '/js/common/api.js';

type Api = PlayerApi<SnapTypes>;
type View = SnapPlayerView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/snapshot/snapshot.css');

/** Phone of Schnappschuss Spektakel: the forest in 3D behind the own avatar (first person through the camera while the shutter is held) with the game pad on top. */
export function mount(root: HTMLElement, api: Api) {
  probeMotion();
  return screenRouter<View, Api, SnapPlayerEvent>(
    root,
    api,
    { intro, play, show },
    { cls: 'snap-p' },
  );
}

function tiltOf(api: Api): PpTilt {
  return tiltEl({
    'ask-label': api.t('snapshot.player.allow'),
    'calibrate-label': api.t('snapshot.player.calibrate'),
    'manual-label': api.t('snapshot.player.tilt'),
    max: '40',
  });
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  playerIntro(root, api, {
    game: 'snapshot',
    rules: [2, 3, 4, 5].map((n) => t(`snapshot.intro.rule${n}`, { cooldown: d.cooldown })),
    landscape: true,
  });
  // try the tilt before the round starts (and allow the sensors on iPhones – that needs a tap)
  root
    .querySelector('.g-pintro')
    ?.append(h('div.panel.sn-try', h('div.muted', t('snapshot.player.tilt')), tiltOf(api)));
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

  const stick = joystick({ label: t('snapshot.player.stick') });
  const shutter = padButton(
    { label: t('snapshot.player.shutter'), class: 'sn-shutter' },
    api.emojiImg('📸', 44),
  );
  const itemBtn = padButton({ label: t('snapshot.player.item'), class: 'sn-item' });
  const tilt = tiltOf(api);
  const score = h('span.chip.sn-score');
  const kept = h('span.chip');
  const clockText = h('span');
  const clock = h('span.chip.sn-clock', api.emojiImg('⏱', 14, 'inline'), ' ', clockText);
  const chip = h('span.chip.sn-chip.hidden');
  const album = h('div.sn-palbum');
  const power = h('div.sn-power.hidden', h('div.sn-power-bar'));
  const view = h('div.sn-3d');
  // first person: the photo frame (16:9), dark outside
  const zoomText = h('span.sn-zoom');
  const zoomIcon = api.emojiImg('🔍', 14, 'inline.hidden');
  const pitchText = h('span.sn-pitch');
  const frame = h(
    'div.sn-frame',
    h('div.sn-corner.tl'),
    h('div.sn-corner.tr'),
    h('div.sn-corner.bl'),
    h('div.sn-corner.br'),
    h('div.sn-cross'),
    h('div.sn-rec', '● REC'),
    h('div.sn-frame-info', pitchText, zoomIcon, zoomText),
  );
  const fp = h('div.sn-fp.hidden', frame);
  const dazzle = h('div.sn-dazzle.hidden');
  const stunned = h('div.sn-stunned.hidden');
  const toast = h('div.sn-toast');
  const flash = h('div.sn-pflash');
  const pad = h(
    'div.sn-pad',
    view,
    fp,
    dazzle,
    stunned,
    h(
      'div.sn-hud',
      h('div.sn-hud-l', score, kept),
      h('div.sn-hud-c', clock),
      h('div.sn-hud-r', chip, album),
    ),
    h('div.sn-left', stick),
    h('div.sn-right', tilt, h('div.sn-btns', itemBtn, power, shutter)),
    flash,
    toast,
    matchMedia('(pointer: fine)').matches ? h('div.sn-keys', t('snapshot.player.keys')) : null,
  );
  root.append(pad);
  const release = padSession(pad);
  const gateOff = landscapeOnly(pad);

  let cur = d;
  /** the shutter is held: first person, zooming while the flash is charged */
  let aiming = false;
  let chargeAt = 0;
  let powerRaf = 0;
  const stunnedNow = () => cur.status != null && STUNNED.includes(cur.status);

  // registered before the controller: the photo goes out before the pad says "let go"
  shutter.addEventListener('hold', (e) => {
    if ((e as CustomEvent<boolean>).detail) {
      aiming = true;
      return;
    }
    if (!aiming) return;
    aiming = false;
    if (!shutter.ready || stunnedNow() || dazzledUntil > performance.now()) return;
    api.send({ a: 'shoot' });
    vibrate(35);
    flash.classList.remove('on');
    void flash.offsetWidth;
    flash.classList.add('on');
    // optimistic; the server's readyAt follows with the view
    shutter.cooldown(cur.cooldown * 1000);
  });
  shutter.addEventListener('press', () => vibrate(10));
  shutter.addEventListener('ready', () => vibrate(15));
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
    buttons: [
      { el: shutter, bit: 0, key: ' ' },
      { el: itemBtn, bit: 1, key: 'f' },
    ],
  });
  ctl.start();

  // the forest
  const runners: PhoneRunner[] = d.order.map((pid) => {
    const p = api.player(pid);
    const canvas = (facing: 'front' | 'back') =>
      api.avatarEl(p, { scale: 1, react: false, facing }).querySelector('canvas')!;
    return {
      pid,
      name: p.name,
      color: parseInt((p.color || '#ff4f9a').slice(1, 7), 16),
      front: canvas('front'),
      back: canvas('back'),
    };
  });
  const stage = new PhoneStage(view, {
    map: buildMap(d.seed),
    me: d.me,
    order: d.order,
    runners,
    pad: () => ctl.state,
    aiming: () => aiming,
  });

  let shownItem: Item | null | undefined;
  const drawInfo = (x: V<'play'>) => {
    score.textContent = t('snapshot.player.score', { n: x.score });
    kept.textContent = t('snapshot.player.kept', { n: x.kept });
    clear(album).append(
      ...x.others.map((pid) =>
        h(`span.sn-pface${x.album.includes(pid) ? '.got' : ''}`, faceEl(api.player(pid), 18)),
      ),
    );
    if (x.item !== shownItem) {
      shownItem = x.item;
      clear(itemBtn).append(itemIcon(x.item));
      itemBtn.toggleAttribute('disabled', !x.item);
      itemBtn.title = x.item ? t(`snapshot.pickup.${x.item}`) : t('snapshot.player.noItem');
    }
    const stun = stunnedNow();
    stunned.className = `sn-stunned${stun ? ` ${x.status}` : ' hidden'}`;
    stunned.textContent = stun ? t(`snapshot.status.${x.status}`) : '';
    pad.dataset.status = x.status || '';
    stage.setPickups(x.pickups);
    stage.setHazards(x.hazards);
    const left = x.readyAt - api.serverNow();
    if (left > 50) shutter.cooldown(left);
  };
  drawInfo(d);

  let dazzledUntil = 0;
  const loop = setInterval(() => {
    const now = api.serverNow();
    const left = Math.max(0, Math.ceil((cur.endsAt - now) / 1000));
    clockText.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    const sLeft = Math.ceil((cur.statusUntil - now) / 1000);
    chip.classList.toggle('hidden', !cur.status || sLeft <= 0);
    if (cur.status && sLeft > 0)
      chip.textContent = `${t(`snapshot.status.${cur.status}`)} ${sLeft}s`;
    const dz = dazzledUntil - performance.now();
    dazzle.classList.toggle('hidden', dz <= 0);
    if (dz > 0) dazzle.textContent = `${t('snapshot.player.dazzled')} ${Math.ceil(dz / 1000)}`;
  }, 200);

  // the overlay of the first person view follows the stage every frame
  let raf = 0;
  const overlay = () => {
    raf = requestAnimationFrame(overlay);
    const on = stage.first;
    fp.classList.toggle('hidden', !on);
    pad.classList.toggle('aiming', on);
    if (!on) return;
    const { fw, fh } = frameSize(pad.clientWidth, pad.clientHeight);
    frame.style.width = `${fw}px`;
    frame.style.height = `${fh}px`;
    const z = stage.me.zoom;
    zoomText.textContent = z > 1.05 ? `${z.toFixed(1)}×` : '';
    zoomIcon.classList.toggle('hidden', z <= 1.05);
    const p = stage.me.pitch;
    pitchText.textContent = `${p > 0 ? '▲' : p < 0 ? '▼' : '•'} ${Math.abs(Math.round(p))}°`;
    frame.classList.toggle('cooling', !shutter.ready);
  };
  overlay();

  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  const say = (text: string, cls = '') => {
    clear(toast).append(...api.iconText(text));
    toast.className = `sn-toast show ${cls}`;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2000);
  };
  const names = (pids: string[]) => pids.map((p) => api.player(p).name).join(', ');

  return {
    update(x: V<'play'>) {
      cur = x;
      drawInfo(x);
    },
    onEvent(e: SnapPlayerEvent) {
      if (e.e === 'tick') stage.push(e.s, e.g);
      else if (e.e === 'flash') stage.flash(e.pid);
      else if (e.e === 'boom') stage.boom(e.x, e.y);
      else if (e.e === 'shot') {
        if (!e.caught.length) say(t('snapshot.player.nobody'), 'miss');
        else if (!e.kept)
          say(t('snapshot.player.discarded', { names: names(e.caught.map((c) => c.pid)) }), 'miss');
        else {
          const pts = e.caught.reduce((a, c) => a + c.pts, 0);
          say(
            `${t('snapshot.player.got', { names: names(e.caught.filter((c) => c.counted).map((c) => c.pid)) })} +${pts}`,
            'hit',
          );
          vibrate([40, 40, 80]);
        }
      } else if (e.e === 'snapped') {
        say(
          t(e.front ? 'snapshot.player.snappedFront' : 'snapshot.player.snapped', {
            name: api.player(e.by).name,
          }),
          'snapped',
        );
        vibrate([80, 40, 80]);
        if (dazzledUntil < performance.now()) {
          dazzledUntil = performance.now() + DAZZLE_MS;
          dazzle.classList.remove('hidden', 'pop');
          void dazzle.offsetWidth;
          dazzle.classList.add('pop');
        }
        aiming = false;
      } else if (e.e === 'hit') {
        say(
          e.by === api.me()?.id
            ? t('snapshot.player.hitSelf')
            : t('snapshot.player.hit', { name: api.player(e.by).name }),
          'snapped',
        );
        vibrate([200, 60, 200]);
      } else if (e.e === 'trip') {
        say(
          t(e.kind === 'banana' ? 'snapshot.player.tripBanana' : 'snapshot.player.tripClaymore'),
          'snapped',
        );
        vibrate([120, 40, 120]);
        aiming = false;
      }
    },
    destroy() {
      ctl.stop();
      release();
      gateOff();
      clearInterval(loop);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(powerRaf);
      if (toastTimer) clearTimeout(toastTimer);
      stage.destroy();
    },
  };
}

function doneScreen(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, faceEl } = api;
  root.append(
    h(
      'div.p-center.sn-done',
      api.emojiImg('📸', 72),
      h('div.qp-big', t('snapshot.player.done')),
      h('div.big', t('snapshot.player.kept', { n: d.kept })),
      h(
        'div.sn-palbum',
        h('span.muted', `${t('snapshot.player.album')} `),
        d.others.map((pid) =>
          h(`span.sn-pface${d.album.includes(pid) ? '.got' : ''}`, faceEl(api.player(pid), 28)),
        ),
      ),
    ),
  );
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
      clear(box).append(
        api.emojiImg('🏆', 64),
        h('div.qp-big', t('snapshot.player.final')),
        h('div.big', t('snapshot.player.total', { n: x.total })),
      );
      return;
    }
    const owner = api.player(x.owner);
    clear(btn).append(
      ...api.iconText(x.paused ? t('snapshot.player.go') : t('snapshot.player.stop')),
    );
    btn.classList.toggle('paused', !!x.paused);
    clear(box).append(
      h(
        'div.sn-pshow-owner',
        faceEl(owner, 36),
        h('span', t('snapshot.player.showOf', { name: owner.name })),
        h('span.muted', `${x.idx + 1}/${x.count}`),
      ),
      x.caught.length
        ? h(
            'div.sn-pshow-caught',
            x.caught.map((c) =>
              h(`span.sn-pface${c.counted ? '.got' : ''}`, faceEl(api.player(c.pid), 30)),
            ),
          )
        : h('div.sn-pshow-caught', '…'),
      h('div.big.sn-score', x.pts ? t('snapshot.player.rating', { n: x.pts }) : ''),
      btn,
      h('div.muted', t('snapshot.player.total', { n: x.total })),
    );
  };
  draw(d);
  return { update: draw };
}
