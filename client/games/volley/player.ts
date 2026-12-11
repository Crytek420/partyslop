import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro } from '/js/common/ui.js';
import { joystick, padButton, padSession } from '/js/common/controller/index.js';
import { landscapeOnly } from '/js/common/landscape.js';
import type {
  VolleyMsg,
  VolleyPlayerEvent,
  VolleyPlayerView,
  VolleyTypes,
} from '/shared/games/volley.js';
import type { PlayerApi } from '/js/common/api.js';

type Api = PlayerApi<VolleyTypes>;
type View = VolleyPlayerView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/volley/volley.css');

/** the emote cooldown of the game (server/games/volley emoteCooldown) */
const EMOTE_CD = 5000;
/** at most this often a message with the stick (ms), and at least this often (heartbeat) */
const RATE = 50;
const HEARTBEAT = 1000;

/**
 * Phone of Krabbenvolley: a pad held sideways. The left half is a stick (only sideways counts:
 * walk), the right half one big jump button – the longer it is held, the higher the crab jumps.
 * The court is on the TV; the phone shows the team, the score and whether you serve, and buzzes
 * when your crab touches the ball. On a computer: A/D or ←/→ walk, W, ↑ or Space jump.
 */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, VolleyPlayerEvent>(
    root,
    api,
    { intro, play },
    { cls: 'volley-p' },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  playerIntro(root, api, {
    game: 'volley',
    rules: [t('volley.intro.rule1'), t('volley.player.pad')],
    landscape: true,
  });
  root
    .querySelector('.g-pintro')
    ?.prepend(
      h(
        'div.vb-pteam',
        { style: { '--team': d.color } },
        t('volley.player.you', { team: d.teamName }),
      ),
    );
  return {};
}

/** The emotes of the server; after one, all wait out the cooldown. */
function emoteStrip(api: Api): HTMLElement {
  const strip = h('div.vb-emotes');
  const list = api.emotes();
  if (!list.length) strip.classList.add('hidden');
  let until = 0;
  for (const e of list) {
    strip.append(
      h(
        'button.vb-emote-btn',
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

/** Sends the stick and the jump button: a jump at once, the stick at most every RATE ms. */
function sender(send: (m: VolleyMsg) => void) {
  const st = { x: 0, j: 0 };
  let sent = { x: 0, j: 0 };
  let sentAt = 0;
  const flush = () => {
    sent = { x: Math.round(st.x * 100) / 100, j: st.j };
    sentAt = performance.now();
    send({ a: 'in', ...sent });
  };
  const timer = setInterval(() => {
    if (Math.abs(st.x - sent.x) > 0.04 || st.j !== sent.j || performance.now() - sentAt > HEARTBEAT)
      flush();
  }, RATE);
  return {
    st,
    flush,
    jump(on: boolean) {
      const j = on ? 1 : 0;
      if (j === st.j) return;
      st.j = j;
      flush();
    },
    stop: () => clearInterval(timer),
  };
}

function play(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, vibrate } = api;
  const stick = joystick({ label: t('volley.player.move') });
  const jump = padButton(
    { label: t('volley.player.jump'), class: 'vb-jump' },
    h('span.vb-jump-ico', '▲'),
    h('span.vb-jump-txt', t('volley.player.jump')),
  );
  const own = h('div.vb-pscore.own');
  const other = h('div.vb-pscore.other');
  const team = h('div.vb-pteamname');
  const status = h('div.vb-status');
  const count = h('div.vb-pcount.hidden');
  const pad = h(
    'div.vb-pad',
    h('div.vb-phud', h('div.vb-phud-l', team, own), status, h('div.vb-phud-r', other)),
    h('div.vb-zone.left', stick, h('div.vb-zone-hint', '◀ ', t('volley.player.move'), ' ▶')),
    h('div.vb-zone.right', jump),
    h('div.vb-center', emoteStrip(api)),
    count,
    ...(matchMedia('(pointer: fine)').matches ? [h('div.vb-keys', t('volley.player.keys'))] : []),
  );
  root.append(pad);
  const release = padSession(pad);
  const gateOff = landscapeOnly(pad);

  const io = sender((m) => api.send(m));
  stick.addEventListener('stick', (e) => {
    io.st.x = (e as CustomEvent<{ x: number; y: number }>).detail.x;
  });
  jump.addEventListener('hold', (e) => {
    const on = (e as CustomEvent<boolean>).detail;
    io.jump(on);
    if (on) vibrate(6);
  });

  // the keyboard: A/D or the arrows walk, W / ↑ / Space jump
  const keys = new Set<string>();
  const keyState = () => {
    const r = keys.has('d') || keys.has('ArrowRight') ? 1 : 0;
    const l = keys.has('a') || keys.has('ArrowLeft') ? 1 : 0;
    stick.setValue(r - l, 0);
    io.st.x = r - l;
    io.jump(keys.has('w') || keys.has('ArrowUp') || keys.has(' '));
  };
  const onKey = (down: boolean) => (e: KeyboardEvent) => {
    const tg = e.target as HTMLElement | null;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!['a', 'd', 'w', ' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp'].includes(k)) return;
    e.preventDefault();
    if (down) keys.add(k);
    else keys.delete(k);
    keyState();
  };
  const kd = onKey(true),
    ku = onKey(false);
  const blur = () => {
    keys.clear();
    keyState();
  };
  window.addEventListener('keydown', kd);
  window.addEventListener('keyup', ku);
  window.addEventListener('blur', blur);

  let cur = d;
  const draw = (x: V<'play'>) => {
    cur = x;
    pad.style.setProperty('--team', x.color);
    pad.style.setProperty('--other', x.otherColor);
    team.textContent = x.teamName;
    own.textContent = String(x.score[0]);
    other.textContent = String(x.score[1]);
    let msg = '';
    let cls = '';
    if (x.winner !== null) {
      const won = x.winner === x.side;
      msg = won ? t('volley.player.setWon') : t('volley.player.setLost');
      cls = won ? 'good' : 'bad';
    } else if (x.serving) {
      msg = t('volley.player.serve');
      cls = 'serve';
    } else if (x.phase === 'point' && x.last) {
      const won = x.last.side === x.side;
      msg = won ? t('volley.player.won') : t('volley.player.lost');
      cls = won ? 'good' : 'bad';
    }
    clear(status).append(...api.iconText(msg));
    status.className = `vb-status${cls ? ` ${cls}` : ''}`;
    pad.classList.toggle('serving', x.serving);
  };
  draw(d);

  const loop = setInterval(() => {
    const left = cur.phaseEndsAt - api.serverNow();
    const counting = cur.phase === 'countdown' && left > 0;
    count.classList.toggle('hidden', !counting);
    if (counting) count.textContent = String(Math.ceil(left / 1000));
  }, 200);

  return {
    update: draw,
    onEvent(e: VolleyPlayerEvent) {
      if (e.e === 'touch') vibrate(15);
      else if (e.e === 'point') vibrate(e.won ? [30, 40, 30] : 90);
    },
    destroy() {
      io.stop();
      io.st.x = 0;
      io.st.j = 0;
      io.flush();
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('blur', blur);
      release();
      gateOff();
      clearInterval(loop);
    },
  };
}
