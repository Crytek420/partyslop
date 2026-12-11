import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro } from '/js/common/ui.js';
import { joystick, padButton, padSession, type PpJoystick } from '/js/common/controller/index.js';
import { landscapeOnly } from '/js/common/landscape.js';
import {
  WEAPONS,
  type HordeMsg,
  type HordePlayerEvent,
  type HordePlayerView,
  type HordeTypes,
  type MeRow,
  type WeaponId,
} from '/shared/games/horde.js';
import { weaponIcon } from './sprites.js';
import type { PlayerApi } from '/js/common/api.js';

type Api = PlayerApi<HordeTypes>;
type View = HordePlayerView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/horde/horde.css');

/** the emote cooldown of the game (server/games/horde emoteCooldown) */
const EMOTE_CD = 5000;
/** at most this often a message with the sticks (ms), and at least this often (heartbeat) */
const RATE = 50;
const HEARTBEAT = 1000;

/**
 * Phone of Hordenalarm: a twin-stick pad. The left stick walks, the right one aims and shoots
 * (pushed far enough), the button in the middle switches weapons. The arena is on the TV; the
 * phone shows the own health, level, XP and ammo, and buzzes when a zombie bites.
 * On a computer: WASD walks, the arrow keys shoot, Q / E (or Space) switch weapons.
 */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, HordePlayerEvent>(root, api, { intro, play }, { cls: 'horde-p' });
}

function intro(root: HTMLElement, _d: V<'intro'>, api: Api) {
  const { t } = api;
  playerIntro(root, api, {
    game: 'horde',
    rules: [t('horde.intro.rule1'), t('horde.player.pad')],
    landscape: true,
  });
  return {};
}

/** The emotes of the server; after one, all wait out the cooldown. */
function emoteStrip(api: Api): HTMLElement {
  const strip = h('div.hd-emotes');
  const list = api.emotes();
  if (!list.length) strip.classList.add('hidden');
  let until = 0;
  for (const e of list) {
    strip.append(
      h(
        'button.hd-emote-btn',
        {
          onclick: () => {
            const now = Date.now();
            if (now < until) return;
            until = now + EMOTE_CD;
            api.emote(e.id);
            api.vibrate(8);
            strip.classList.remove('cool');
            void strip.offsetWidth;
            strip.classList.add('cool');
            setTimeout(() => strip.classList.remove('cool'), EMOTE_CD);
          },
        },
        api.emoteImg(e, 28),
      ),
    );
  }
  return strip;
}

/** Sends the two sticks: when they change (at most every RATE ms) and as a heartbeat. */
function sticks(send: (m: HordeMsg) => void) {
  const st = { mx: 0, my: 0, ax: 0, ay: 0 };
  let sent = { ...st };
  let sentAt = 0;
  const r = (v: number) => Math.round(v * 100) / 100;
  const flush = () => {
    sent = { mx: r(st.mx), my: r(st.my), ax: r(st.ax), ay: r(st.ay) };
    sentAt = performance.now();
    send({ a: 'in', ...sent });
  };
  const timer = setInterval(() => {
    const changed =
      Math.abs(st.mx - sent.mx) > 0.04 ||
      Math.abs(st.my - sent.my) > 0.04 ||
      Math.abs(st.ax - sent.ax) > 0.04 ||
      Math.abs(st.ay - sent.ay) > 0.04;
    if (changed || performance.now() - sentAt > HEARTBEAT) flush();
  }, RATE);
  return { st, flush, stop: () => clearInterval(timer) };
}

function play(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, vibrate, faceEl } = api;
  const move = joystick({ label: t('horde.player.move') }, t('horde.player.move'));
  const aim = joystick({ label: t('horde.player.aim') }, t('horde.player.aim'));
  const swap = padButton(
    { label: t('horde.player.swap'), class: 'hd-swap' },
    h('span.hd-swap-ico', '⇄'),
  );
  const gunBox = h('div.hd-pgun');
  const ammo = h('div.hd-pammo');
  const hpFill = h('div.hd-bar-fill.hp');
  const hpText = h('span.hd-hp-text');
  const xpFill = h('div.hd-bar-fill.xp');
  const lvl = h('span.hd-plvl');
  const wave = h('span.chip.hd-pwave');
  const status = h('div.hd-status.hidden');
  const count = h('div.hd-pcount.hidden');
  const toast = h('div.hd-toast');
  const pad = h(
    'div.hd-pad',
    h(
      'div.hd-phud',
      h('div.hd-phud-l', faceEl(api.player(d.me), 30), lvl),
      h('div.hd-phud-c', h('div.hd-bar', hpFill, hpText), h('div.hd-bar.thin', xpFill)),
      h('div.hd-phud-r', wave),
    ),
    h('div.hd-zone.left', move),
    h('div.hd-zone.right', aim),
    h('div.hd-center', h('div.hd-gunbox', gunBox, ammo), swap, emoteStrip(api)),
    status,
    count,
    toast,
    ...(matchMedia('(pointer: fine)').matches ? [h('div.hd-keys', t('horde.player.keys'))] : []),
  );
  root.append(pad);
  const release = padSession(pad);
  const gateOff = landscapeOnly(pad);

  const io = sticks((m) => api.send(m));
  const onStick = (el: PpJoystick, which: 'm' | 'a') =>
    el.addEventListener('stick', (e) => {
      const { x, y } = (e as CustomEvent<{ x: number; y: number }>).detail;
      if (which === 'm') {
        io.st.mx = x;
        io.st.my = y;
      } else {
        io.st.ax = x;
        io.st.ay = y;
      }
    });
  onStick(move, 'm');
  onStick(aim, 'a');
  const cycle = (dir: number) => {
    api.send({ a: 'weapon', d: dir });
    vibrate(10);
  };
  swap.addEventListener('press', () => cycle(1));

  // the keyboard: WASD walks, the arrows shoot, Q/E or Space switch
  const keys = new Set<string>();
  const keyStick = () => {
    const axis = (pos: string[], neg: string[]) =>
      (pos.some((k) => keys.has(k)) ? 1 : 0) - (neg.some((k) => keys.has(k)) ? 1 : 0);
    const norm = (x: number, y: number): [number, number] => {
      const l = Math.hypot(x, y);
      return l > 1 ? [x / l, y / l] : [x, y];
    };
    const [mx, my] = norm(axis(['d'], ['a']), axis(['s'], ['w']));
    const [ax, ay] = norm(axis(['ArrowRight'], ['ArrowLeft']), axis(['ArrowDown'], ['ArrowUp']));
    move.setValue(mx, my);
    aim.setValue(ax, ay);
  };
  const onKey = (down: boolean) => (e: KeyboardEvent) => {
    const tg = e.target as HTMLElement | null;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) {
      e.preventDefault();
      if (down) keys.add(k);
      else keys.delete(k);
      keyStick();
    } else if (down && !e.repeat && (k === 'q' || k === 'e' || k === ' ' || k === 'Tab')) {
      e.preventDefault();
      cycle(k === 'q' ? -1 : 1);
    }
  };
  const kd = onKey(true),
    ku = onKey(false);
  const blur = () => {
    keys.clear();
    keyStick();
  };
  window.addEventListener('keydown', kd);
  window.addEventListener('keyup', ku);
  window.addEventListener('blur', blur);

  let cur = d;
  let weapon: WeaponId | null = null;
  const showWeapon = (w: WeaponId) => {
    if (w === weapon) return;
    weapon = w;
    clear(gunBox).append(weaponIcon(w, 3), h('span.hd-pgun-name', t(`horde.weapon.${w}`)));
  };
  const drawMe = (me: MeRow) => {
    const [hp, max, wi, am, level, xp, need] = me;
    const r = Math.max(0, Math.min(1, hp / Math.max(1, max)));
    hpFill.style.width = `${r * 100}%`;
    hpFill.classList.toggle('low', r <= 0.3);
    hpText.textContent = `${hp}/${max}`;
    xpFill.style.width = `${need ? Math.min(100, (xp / need) * 100) : 100}%`;
    lvl.textContent = t('horde.board.level', { n: level });
    showWeapon(WEAPONS[wi] ?? 'pistol');
    ammo.textContent = am < 0 ? '∞' : String(am);
    ammo.classList.toggle('empty', am === 0);
  };

  const draw = (x: V<'play'>) => {
    cur = x;
    wave.textContent = x.wave
      ? t(x.waves ? 'horde.board.wave' : 'horde.board.waveEndless', { n: x.wave, total: x.waves })
      : t('horde.board.ready');
    lvl.textContent = t('horde.board.level', { n: x.level });
    showWeapon(x.weapon);
    swap.classList.toggle('hidden', x.weapons.length < 2);
    pad.classList.toggle('down', x.down);
    let msg = '';
    if (x.result === 'won') msg = t('horde.player.won');
    else if (x.result === 'lost') msg = t('horde.player.lost', { n: x.wave });
    else if (x.down) msg = t('horde.player.down');
    else if (x.phase === 'break') msg = t('horde.player.break');
    clear(status).append(...api.iconText(msg));
    status.classList.toggle('hidden', !msg);
    status.className = `hd-status${msg ? '' : ' hidden'}${x.result ? ` ${x.result}` : x.down ? ' bad' : ''}`;
  };
  draw(d);

  const loop = setInterval(() => {
    const left = cur.phaseEndsAt - api.serverNow();
    const counting = cur.phase === 'countdown' && left > 0;
    count.classList.toggle('hidden', !counting);
    if (counting) count.textContent = String(Math.ceil(left / 1000));
  }, 200);

  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  const say = (text: string, cls = '') => {
    clear(toast).append(...api.iconText(text));
    toast.className = `hd-toast show ${cls}`;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2000);
  };

  return {
    update: draw,
    onEvent(e: HordePlayerEvent) {
      if (e.e === 'tick') drawMe(e.me);
      else if (e.e === 'hit') vibrate(35);
      else if (e.e === 'down') {
        vibrate([250, 80, 250]);
        say(t('horde.player.downToast'), 'bad');
      } else if (e.e === 'revive') {
        vibrate([40, 40, 40]);
        say(t('horde.player.revived'), 'good');
      } else if (e.e === 'level') {
        vibrate([30, 30, 60]);
        say(
          e.unlock
            ? t('horde.player.levelUnlock', { n: e.level, w: t(`horde.weapon.${e.unlock}`) })
            : t('horde.player.level', { n: e.level }),
          'good',
        );
      } else if (e.e === 'pickup') {
        vibrate(20);
        say(t(`horde.pickup.${e.kind}`), 'good');
      }
    },
    destroy() {
      io.stop();
      io.st.mx = io.st.my = io.st.ax = io.st.ay = 0;
      io.flush();
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('blur', blur);
      release();
      gateOff();
      clearInterval(loop);
      if (toastTimer) clearTimeout(toastTimer);
    },
  };
}
