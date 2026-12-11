import { h, clear, wheelScrollsX } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro } from '/js/common/ui.js';
import { Controller, joystick, padButton, padSession } from '/js/common/controller/index.js';
import { pingMeter } from '/js/common/ping.js';
import { landscapeOnly } from '/js/common/landscape.js';
import type { BlastPlayerEvent, BlastPlayerView, BlastTypes, Kit } from '/shared/games/blast.js';
import { itemCanvas } from './sprites.js';
import type { PlayerApi } from '/js/common/api.js';

type Api = PlayerApi<BlastTypes>;
type View = BlastPlayerView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/blast/blast.css');

/**
 * Phone of Bombenstimmung: a game pad (stick, bomb, detonator) – the arena is on the TV. The phone
 * shows the own kit and the ping, buzzes on explosions nearby, sends emotes (shown over the own
 * head on the TV) and turns into the ghost pad once its player is out. ⚙: the size of the pad
 * and which hand holds the stick (kept on the phone).
 */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, BlastPlayerEvent>(
    root,
    api,
    { intro, play, watch, break: breakScreen },
    { cls: 'blast-p' },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  playerIntro(root, api, {
    game: 'blast',
    rules: [1, 2, ...(d.ghosts ? [5] : [])].map((n) => t(`blast.intro.rule${n}`)),
    landscape: true,
  });
  return {};
}

function icon(kind: Parameters<typeof itemCanvas>[0], k = 2): HTMLCanvasElement {
  const c = itemCanvas(kind, k);
  c.className = 'bl-icon';
  return c;
}

function kitChips(kit: Kit): Node[] {
  const out: Node[] = [
    h('span.chip.bl-kit', icon('bomb'), `×${kit.bombs}`),
    h('span.chip.bl-kit', icon('range'), `×${kit.range}`),
  ];
  if (kit.speed) out.push(h('span.chip.bl-kit', icon('speed'), `×${kit.speed}`));
  for (const k of ['boots', 'fuse', 'pierce', 'bubble'] as const)
    if (kit[k]) out.push(h('span.chip.bl-kit', icon(k)));
  return out;
}

// ------------------------------------------------------------------ pad settings

type Size = 's' | 'm' | 'l';
interface PadPrefs {
  size: Size;
  lefty: boolean;
}
const PREFS_KEY = 'blast.pad';
/** the emote cooldown of the game (server/games/blast emoteCooldown) */
const EMOTE_CD = 5000;

function loadPrefs(): PadPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return { size: ['s', 'm', 'l'].includes(p.size) ? p.size : 'm', lefty: !!p.lefty };
  } catch {
    return { size: 'm', lefty: false };
  }
}

function savePrefs(p: PadPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* private mode */
  }
}

/** The ⚙ panel: three sizes and the hand for the stick. */
function settingsPanel(
  api: Api,
  prefs: PadPrefs,
  apply: () => void,
): { gear: HTMLElement; panel: HTMLElement } {
  const { t } = api;
  const panel = h('div.bl-settings.hidden');
  const render = () => {
    const opt = (on: boolean, label: string, fn: () => void) =>
      h(
        `button.bl-opt${on ? '.on' : ''}`,
        {
          onclick: (e: Event) => {
            e.stopPropagation();
            fn();
            savePrefs(prefs);
            apply();
            render();
          },
        },
        label,
      );
    clear(panel).append(
      h('div.bl-set-title', t('blast.player.settings')),
      h('div.bl-set-label', t('blast.player.size')),
      h(
        'div.bl-set-row',
        ...(['s', 'm', 'l'] as const).map((z) =>
          opt(prefs.size === z, t(`blast.player.size_${z}`), () => {
            prefs.size = z;
          }),
        ),
      ),
      h('div.bl-set-label', t('blast.player.hand')),
      h(
        'div.bl-set-row',
        opt(!prefs.lefty, t('blast.player.righty'), () => {
          prefs.lefty = false;
        }),
        opt(prefs.lefty, t('blast.player.lefty'), () => {
          prefs.lefty = true;
        }),
      ),
      h(
        'button.bl-opt.bl-set-close',
        { onclick: () => panel.classList.add('hidden') },
        t('blast.player.close'),
      ),
    );
  };
  render();
  const gear = h(
    'button.chip.bl-gear',
    { 'aria-label': t('blast.player.settings'), onclick: () => panel.classList.toggle('hidden') },
    api.emojiImg('⚙️', 22),
  );
  return { gear, panel };
}

/** The emotes of the server at the bottom of the pad; after one, all wait out the cooldown. */
function emoteStrip(api: Api): HTMLElement {
  const strip = h('div.bl-emotes');
  wheelScrollsX(strip);
  const list = api.emotes();
  if (!list.length) strip.classList.add('hidden');
  let until = 0;
  for (const e of list) {
    strip.append(
      h(
        'button.bl-emote-btn',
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
        api.emoteImg(e, 32),
      ),
    );
  }
  return strip;
}

function play(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, vibrate, faceEl } = api;
  const stick = joystick({ label: t('blast.player.stick') });
  const bombBtn = padButton(
    { label: t('blast.player.bomb'), class: 'bl-bomb' },
    api.emojiImg('💣', 52),
  );
  const fuseBtn = padButton({ label: t('blast.player.fuse'), class: 'bl-fuse' }, icon('fuse', 3));
  const badge = h('span.chip.bl-badge');
  const kitBox = h('div.bl-kitbox');
  const curse = h('span.chip.bl-curse.hidden');
  const clockText = h('span');
  const clock = h('span.chip.bl-pclock', api.emojiImg('⏱', 14, 'inline'), ' ', clockText);
  const status = h('div.bl-status.hidden');
  const count = h('div.bl-pcount.hidden');
  const toast = h('div.bl-toast');
  const ping = pingMeter(api);
  const prefs = loadPrefs();
  const pad = h('div.bl-pad');
  const applyPrefs = () => {
    pad.classList.remove('size-s', 'size-m', 'size-l');
    pad.classList.add(`size-${prefs.size}`);
    pad.classList.toggle('lefty', prefs.lefty);
    stick.setAttribute('radius', String({ s: 56, m: 66, l: 78 }[prefs.size]));
  };
  const { gear, panel } = settingsPanel(api, prefs, applyPrefs);
  applyPrefs();
  pad.append(
    h(
      'div.bl-hud',
      h('div.bl-hud-l', badge),
      h('div.bl-hud-c', h('div.bl-hud-row', clock, ping.el), kitBox, curse),
      h('div.bl-hud-r', gear, faceEl(api.player(d.me), 30)),
    ),
    status,
    h('div.bl-left', stick),
    h('div.bl-right', fuseBtn, bombBtn),
    emoteStrip(api),
    count,
    toast,
    panel,
    ...(matchMedia('(pointer: fine)').matches ? [h('div.bl-keys', t('blast.player.keys'))] : []),
  );
  root.append(pad);
  const release = padSession(pad);
  const gateOff = landscapeOnly(pad);

  bombBtn.addEventListener('press', () => vibrate(12));
  fuseBtn.addEventListener('press', () => vibrate(12));
  const ctl = new Controller({
    send: (s) => api.send({ a: 'pad', ...s }),
    stick,
    buttons: [
      { el: bombBtn, bit: 0, key: ' ' },
      { el: fuseBtn, bit: 1, key: 'f' },
    ],
  });
  ctl.start();

  let cur = d;

  const draw = (x: V<'play'>) => {
    cur = x;
    clear(badge).append(
      ...api.iconText(
        x.arenas > 1
          ? t('blast.player.arena', { name: x.arenaName })
          : x.final
            ? '🏆'
            : `${x.round}/${x.rounds}`,
      ),
    );
    badge.style.setProperty('--tc', x.team?.color || 'transparent');
    clear(kitBox).append(...(x.alive ? kitChips(x.kit) : []));
    // the bomb button: a gift for a ghost (once), nothing for players who are out
    const ghostPad = !x.alive && x.ghost;
    clear(bombBtn).append(ghostPad ? api.emojiImg('🎁', 48) : api.emojiImg('💣', 52));
    // nothing to press once the arena is decided
    bombBtn.classList.toggle('hidden', x.over || (!x.alive && !(ghostPad && x.gift)));
    fuseBtn.classList.toggle('hidden', x.over || !x.alive || !x.kit.fuse);
    bombBtn.setAttribute('label', ghostPad ? t('blast.player.gift') : t('blast.player.bomb'));
    pad.classList.toggle('ghost', ghostPad);
    pad.classList.toggle('out', !x.alive);
    let msg = '';
    if (x.over && x.place === 1) msg = t('blast.player.won');
    else if (!x.alive) {
      const why = x.by ? t('blast.player.outBy', { name: api.player(x.by).name }) : '';
      msg = [
        why || t('blast.player.out'),
        x.place ? t('blast.player.place', { n: x.place }) : '',
        ghostPad && !x.over ? t(x.gift ? 'blast.player.ghost' : 'blast.player.ghostUsed') : '',
      ]
        .filter(Boolean)
        .join(' · ');
    } else if (x.over) msg = x.place ? t('blast.player.place', { n: x.place }) : '';
    clear(status).append(...api.iconText(msg));
    status.classList.toggle('hidden', !msg);
    status.classList.toggle('won', x.over && x.place === 1);
  };
  draw(d);

  const loop = setInterval(() => {
    const now = api.serverNow();
    const toGo = cur.goAt - now;
    count.classList.toggle('hidden', toGo <= 0);
    if (toGo > 0) count.textContent = String(Math.ceil(toGo / 1000));
    const left = Math.max(0, cur.endsAt - now);
    clockText.textContent = `${Math.floor(left / 60000)}:${String(Math.ceil(left / 1000) % 60).padStart(2, '0')}`;
    clock.classList.toggle('hot', now >= cur.suddenAt);
    const cLeft = Math.ceil((cur.curseUntil - now) / 1000);
    curse.classList.toggle('hidden', !cur.curse || cLeft <= 0 || !cur.alive);
    if (cur.curse && cLeft > 0) curse.textContent = `${t(`blast.curse.${cur.curse}`)} ${cLeft}s`;
  }, 200);

  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  const say = (text: string, cls = '') => {
    clear(toast).append(...api.iconText(text));
    toast.className = `bl-toast show ${cls}`;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 1800);
  };

  return {
    update: draw,
    onEvent(e: BlastPlayerEvent) {
      // (the ticks are for bots – the arena is on the TV)
      if (e.e === 'near') vibrate(30);
      else if (e.e === 'out') {
        vibrate([220, 80, 220]);
        say(
          e.by
            ? t('blast.player.outBy', { name: api.player(e.by).name })
            : e.how === 'wall'
              ? t('blast.player.outWall')
              : e.how === 'sleep'
                ? t('blast.player.outSleep')
                : t('blast.player.outSelf'),
          'bad',
        );
      } else if (e.e === 'kill') {
        vibrate([40, 40, 40]);
        say(t('blast.player.kill', { name: api.player(e.pid).name }), 'good');
      } else if (e.e === 'pickup') {
        vibrate(20);
        say(
          e.curse ? t(`blast.curse.${e.curse}`) : t(`blast.item.${e.kind}`),
          e.curse ? 'bad' : 'good',
        );
      } else if (e.e === 'pop') {
        vibrate(120);
        say(t('blast.player.pop'), 'bad');
      }
    },
    destroy() {
      ctl.stop();
      ping.stop();
      release();
      gateOff();
      clearInterval(loop);
      if (toastTimer) clearTimeout(toastTimer);
    },
  };
}

function watch(root: HTMLElement, d: V<'watch'>, api: Api) {
  const { t } = api;
  root.append(
    h(
      'div.p-center.bl-pwatch',
      api.emojiImg('📺', 72),
      h(
        'div.qp-big',
        t(d.reason === 'final' ? 'blast.player.watchFinal' : 'blast.player.watchLate'),
      ),
    ),
  );
  return {};
}

function breakScreen(root: HTMLElement, d: V<'break'>, api: Api) {
  const { t } = api;
  const lines: Node[] = [];
  if (d.place)
    lines.push(
      h(
        'div.qp-big',
        d.place === 1 ? api.emojiImg('🏆', 16, 'inline') : t('blast.player.place', { n: d.place }),
      ),
      h('div.big.bl-ppts', t('blast.player.pts', { n: d.pts })),
    );
  lines.push(h('div.muted', t('blast.player.total', { n: d.total, rank: d.rank })));
  if (d.move === 'up') lines.push(h('div.bl-pmove.up', t('blast.player.up')));
  else if (d.move === 'down') lines.push(h('div.bl-pmove.down', t('blast.player.down')));
  if (d.next === 'final')
    lines.push(
      h(
        'div.bl-pmove',
        ...api.iconText(t(d.finalist ? 'blast.player.finalist' : 'blast.player.notFinalist')),
      ),
    );
  if (d.next === 'end') lines.push(h('div.muted', t('blast.player.end')));
  root.append(h('div.p-center.bl-pbreak', ...lines));
  return {};
}
