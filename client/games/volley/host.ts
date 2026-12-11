import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, teamsBar } from '/js/common/ui.js';
import { emoteImg } from '/js/common/pixel.js';
import { VolleyStage, VIEW_H, VIEW_W, type Look } from './scene.js';
import {
  C_CPU,
  TOUCH_MAX,
  type SideInfo,
  type VolleyHostEvent,
  type VolleyHostView,
  type VolleyTypes,
} from '/shared/games/volley.js';
import type { HostApi } from '/js/common/api.js';
import type { Emote } from '/shared/protocol.js';
import type { Chip } from '/js/common/audio.js';

type Api = HostApi<VolleyTypes>;
type View = VolleyHostView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/volley/volley.css');

const EMOTE_MS = 2600;

/**
 * TV of Krabbenvolley: the scoreboard on top (both teams with their faces and points, the set
 * target, who serves), the beach below with the crabs, their names over them and the touches of
 * each side; banners for points, aces, spikes, set balls and the end. The sea rushes, the gulls cry.
 */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, VolleyHostEvent>(
    root,
    api,
    { intro, play },
    { cls: 'volley', reactions: false },
  );
}

const asTeams = (sides: SideInfo[]) =>
  sides.map((s) => ({
    id: s.team,
    name: s.name,
    color: s.color,
    members: s.members,
    score: s.score,
  }));

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  const rules = [
    t('volley.intro.rule1'),
    t('volley.intro.rule2'),
    d.touches ? t('volley.intro.rule3') : t('volley.intro.rule3free'),
    t('volley.intro.rule4'),
  ];
  const info = [t('volley.intro.points', { n: d.points }), t(`volley.pace.${d.pace}`)].join(' · ');
  const r = hostIntro(root, api, { game: 'volley', endsAt: d.endsAt, music: 'sunny', rules, info });
  root.querySelector('.g-intro')?.append(teamsBar(api, asTeams(d.sides)));
  return r;
}

// ------------------------------------------------------------------ sounds

/** The sea: rushing noise that swells every few seconds (needs the unlocked audio context). */
function seaSound(audio: Chip): () => void {
  let stop: (() => void) | null = null;
  let done = false;
  const start = () => {
    const c = audio.ctx;
    if (!c || !audio.noiseBuf || done) return false;
    const src = c.createBufferSource();
    src.buffer = audio.noiseBuf;
    src.loop = true;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 400;
    const g = c.createGain();
    g.gain.value = 0.012;
    src.connect(lp).connect(g).connect(audio.sfxBus);
    src.start();
    let timer: ReturnType<typeof setTimeout>;
    const swell = () => {
      const t = c.currentTime;
      const up = 1.4 + Math.random() * 0.8;
      const down = 2.4 + Math.random() * 1.2;
      const peak = 0.045 + Math.random() * 0.03;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(peak, t + up);
      g.gain.linearRampToValueAtTime(0.012, t + up + down);
      lp.frequency.cancelScheduledValues(t);
      lp.frequency.setValueAtTime(lp.frequency.value, t);
      lp.frequency.linearRampToValueAtTime(950, t + up);
      lp.frequency.linearRampToValueAtTime(400, t + up + down);
      timer = setTimeout(swell, (up + down + 0.5 + Math.random() * 2.5) * 1000);
    };
    swell();
    stop = () => {
      clearTimeout(timer);
      const t = c.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0, t + 0.4);
      src.stop(t + 0.5);
    };
    return true;
  };
  // the TV unlocks its audio on the first click: try until then
  const poll = setInterval(() => {
    if (start()) clearInterval(poll);
  }, 1000);
  if (start()) clearInterval(poll);
  return () => {
    done = true;
    clearInterval(poll);
    stop?.();
  };
}

function gullCry(audio: Chip) {
  const c = audio.ctx;
  if (!c) return;
  const t = c.currentTime;
  const n = 2 + Math.floor(Math.random() * 2);
  for (let k = 0; k < n; k++) {
    const f = 1500 + Math.random() * 300;
    audio.tone({ freq: f, slide: f * 0.62, t: t + k * 0.2, dur: 0.17, wave: 'square', vol: 0.025 });
    audio.tone({
      freq: f * 1.5,
      slide: f * 0.9,
      t: t + k * 0.2,
      dur: 0.12,
      wave: 'triangle',
      vol: 0.02,
    });
  }
}

function whistle(audio: Chip, long = false) {
  const c = audio.ctx;
  if (!c) return;
  const t = c.currentTime;
  audio.tone({ freq: 2450, t, dur: long ? 0.55 : 0.22, wave: 'sine', vol: 0.08, vibrato: true });
  audio.tone({ freq: 2470, t, dur: long ? 0.55 : 0.22, wave: 'triangle', vol: 0.04 });
  audio.noise({ t, dur: long ? 0.5 : 0.2, vol: 0.02, hp: 3500 });
}

// ------------------------------------------------------------------ the game

function play(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, audio, faceEl } = api;
  audio.playMusic('sunny');
  audio.setIntensity(0.3);

  // the scoreboard
  const sideBox = (side: number) => {
    const score = h('div.vb-score');
    const faces = h('div.vb-faces');
    const name = h('div.vb-tname');
    const serve = h('div.vb-serveball', '🏐');
    const el = h(`div.vb-side.s${side}`, h('div.vb-side-txt', name, faces), serve, score);
    return { el, score, faces, name, serve, pids: '' };
  };
  const boxes = [sideBox(0), sideBox(1)];
  const target = h('div.vb-target');
  const serveTxt = h('div.vb-serve');
  const setPt = h('div.vb-setpoint.hidden');
  const board = h(
    'div.vb-board',
    boxes[0].el,
    h('div.vb-mid-info', target, serveTxt, setPt),
    boxes[1].el,
  );

  // the stage with its overlays
  const tags = h('div.vb-tags');
  const dots = [0, 1].map((s) =>
    h(
      `div.vb-dots.s${s}.hidden`,
      Array.from({ length: TOUCH_MAX }, () => h('span.vb-dot')),
    ),
  );
  const banner = h('div.vb-banner.hidden');
  const count = h('div.vb-count.hidden');
  const stageBox = h(
    'div.vb-stage',
    { style: { aspectRatio: `${VIEW_W} / ${VIEW_H}` } },
    tags,
    ...dots,
    banner,
    count,
  );
  root.append(h('div.vb-play', board, h('div.vb-mid', stageBox)));

  const lookOf = (pid: string): Look => ({ pid, color: api.player(pid).color || '#ff4f9a' });
  const stage = new VolleyStage(stageBox, d.order.map(lookOf));
  const stopSea = seaSound(audio);
  stage.onGull = () => gullCry(audio);

  // name tags over the crabs
  interface Tag {
    el: HTMLElement;
    cpu: HTMLElement;
    emote: HTMLElement;
    emoteUntil: number;
  }
  const tagOf = new Map<string, Tag>();
  const makeTag = (pid: string, side: number, color: string) => {
    const p = api.player(pid);
    const cpu = h('span.vb-cpu.hidden', t('volley.board.cpu'));
    const emote = h('div.vb-tag-emote');
    const el = h(
      'div.vb-tag',
      { style: { '--team': color } },
      emote,
      h('div.vb-tag-in', faceEl(p, 14), h('span.vb-tag-name', p.name), cpu),
    );
    el.dataset.side = String(side);
    tags.append(el);
    const tag = { el, cpu, emote, emoteUntil: 0 };
    tagOf.set(pid, tag);
    return tag;
  };
  stage.onLabel = (pid, rx, ry, visible) => {
    const tag = tagOf.get(pid);
    if (!tag) return;
    tag.el.style.left = `${rx * 100}%`;
    tag.el.style.top = `${ry * 100}%`;
    tag.el.classList.toggle('hidden', !visible);
  };

  let cur = d;
  let known = new Set<string>();

  const draw = (x: V<'play'>) => {
    const prev = cur;
    cur = x;
    x.order.forEach((pid, i) => {
      if (!known.has(pid)) stage.addCrab(lookOf(pid));
      if (!tagOf.has(pid)) makeTag(pid, x.sideOf[i], x.sides[x.sideOf[i]]?.color ?? '#fff');
    });
    known = new Set(x.order);
    for (const s of x.sides) {
      const b = boxes[s.side];
      b.el.style.setProperty('--team', s.color);
      b.name.textContent = s.name;
      if (b.score.textContent !== String(s.score)) {
        b.score.textContent = String(s.score);
        b.score.classList.remove('bump');
        void b.score.offsetWidth;
        b.score.classList.add('bump');
      }
      const key = s.members.join(',');
      if (key !== b.pids) {
        b.pids = key;
        clear(b.faces).append(...s.members.map((pid) => faceEl(api.player(pid), 22)));
      }
      b.serve.classList.toggle('on', x.serveSide === s.side && x.phase !== 'over');
    }
    target.textContent = t('volley.board.to', { n: x.points });
    const serving = x.phase === 'serve' || x.phase === 'countdown';
    clear(serveTxt).append(
      ...(serving && x.server
        ? [
            h('span', t('volley.board.serve', { name: api.player(x.server).name })),
            h('span.vb-hint', t('volley.board.serveHint')),
          ]
        : []),
    );
    setPt.classList.toggle('hidden', x.setPoint < 0 || x.phase === 'over');
    if (x.setPoint >= 0) {
      setPt.textContent = t('volley.board.setPoint', { team: x.sides[x.setPoint].name });
      setPt.style.setProperty('--team', x.sides[x.setPoint].color);
    }
    for (const s of [0, 1]) dots[s].classList.toggle('hidden', !x.touches);
    if (x.winner !== null && prev.winner === null) {
      const w = x.sides[x.winner];
      const o = x.sides[1 - x.winner];
      showBanner(
        t('volley.board.won', { team: w.name }),
        w.color,
        0,
        `${w.score} : ${o.score}`,
        'win',
      );
      stage.confetti(x.winner);
      stage.cheer(x.winner, x.sideOf);
      audio.fanfare();
    }
  };

  let bannerTimer: ReturnType<typeof setTimeout> | null = null;
  const showBanner = (text: string, color: string, ms: number, sub = '', cls = '') => {
    clear(banner).append(
      h('div.vb-banner-title', ...api.iconText(text)),
      ...(sub ? [h('div.vb-banner-sub', ...api.iconText(sub))] : []),
    );
    banner.className = `vb-banner${cls ? ` ${cls}` : ''}`;
    banner.style.setProperty('--team', color);
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = ms ? setTimeout(() => banner.classList.add('hidden'), ms) : null;
  };

  draw(d);

  // the countdown before the first serve
  let lastN = -1;
  const loop = setInterval(() => {
    const left = cur.phaseEndsAt - api.serverNow();
    if (cur.phase === 'countdown' && left > 0) {
      const n = Math.ceil(left / 1000);
      count.classList.remove('hidden');
      if (n !== lastN) {
        count.textContent = String(n);
        audio.tick(true);
        lastN = n;
      }
    } else count.classList.add('hidden');
    const now = performance.now();
    for (const tag of tagOf.values())
      if (tag.emoteUntil && now > tag.emoteUntil) {
        tag.emoteUntil = 0;
        clear(tag.emote);
      }
  }, 100);

  // sounds: not more than one per kind and moment
  const last = new Map<string, number>();
  const once = (key: string, ms: number, fn: () => void) => {
    const now = performance.now();
    if (now - (last.get(key) ?? 0) < ms) return;
    last.set(key, now);
    fn();
  };

  return {
    onEmote(pid: string, emote: Emote) {
      const tag = tagOf.get(pid);
      if (!tag || tag.el.classList.contains('hidden')) return false;
      clear(tag.emote).append(emoteImg(emote, 40));
      tag.emoteUntil = performance.now() + EMOTE_MS;
      return true;
    },
    update: draw,
    onEvent(e: VolleyHostEvent) {
      switch (e.e) {
        case 'tick': {
          stage.push(e);
          for (const s of [0, 1]) {
            const n = e.s === s ? e.n : 0;
            dots[s]
              .querySelectorAll('.vb-dot')
              .forEach((el, k) => el.classList.toggle('on', k < n));
            dots[s].classList.toggle('full', n >= TOUCH_MAX);
          }
          cur.order.forEach((pid, i) => {
            const r = e.c[i];
            const tag = tagOf.get(pid);
            if (r && tag) tag.cpu.classList.toggle('hidden', !(r[4] & C_CPU));
          });
          break;
        }
        case 'touch': {
          stage.touch(e.i, e.x, e.y, e.power, e.spike);
          const f = 300 + Math.min(500, e.power) * 0.6;
          once('touch', 50, () => {
            audio.tone({ freq: f, slide: f * 0.5, t: 0, dur: 0.09, wave: 'triangle', vol: 0.16 });
            audio.noise({ t: 0, dur: 0.04, vol: 0.05, hp: 2000 });
          });
          if (e.spike) {
            audio.noise({ t: 0, dur: 0.25, vol: 0.12, hp: 200, lp: 3000 });
            audio.tone({ freq: 180, slide: 60, t: 0, dur: 0.2, wave: 'square', vol: 0.08 });
            const [rx, ry] = stage.rel(e.x, e.y);
            pop(t('volley.board.spike'), rx, ry, 'spike');
          }
          break;
        }
        case 'jump':
          once(`jump${e.i}`, 120, () =>
            audio.tone({ freq: 260, slide: 520, t: 0, dur: 0.08, wave: 'square', vol: 0.03 }),
          );
          stage.jump(e.i);
          break;
        case 'net':
          stage.netHit();
          once('net', 100, () => audio.noise({ t: 0, dur: 0.18, vol: 0.12, hp: 100, lp: 900 }));
          break;
        case 'wall':
          once('wall', 100, () =>
            audio.tone({ freq: 220, t: 0, dur: 0.05, wave: 'triangle', vol: 0.06 }),
          );
          break;
        case 'sand':
          stage.sand(e.x);
          audio.noise({ t: 0, dur: 0.35, vol: 0.18, hp: 80, lp: 700 });
          audio.knock();
          break;
        case 'point': {
          const s = cur.sides[e.side];
          whistle(audio);
          stage.cheer(e.side, cur.sideOf);
          let sub = '';
          if (e.ace && e.by) sub = t('volley.board.ace', { name: api.player(e.by).name });
          else if (e.reason === 'touches') sub = t('volley.board.touches');
          else if (e.rally >= 6) sub = t('volley.board.rally', { n: e.rally });
          else if (e.by) sub = api.player(e.by).name;
          showBanner(
            t('volley.board.point', { team: s?.name ?? '' }),
            s?.color ?? '#fff',
            1900,
            sub,
          );
          if (e.ace) audio.achievement();
          else audio.ding();
          break;
        }
        case 'serve':
          once('serve', 400, () => whistle(audio));
          break;
      }
    },
    destroy() {
      clearInterval(loop);
      if (bannerTimer) clearTimeout(bannerTimer);
      stopSea();
      stage.destroy();
    },
  };

  /** a word that pops up over the court and floats away */
  function pop(text: string, rx: number, ry: number, cls: string) {
    const el = h(
      `div.vb-pop.${cls}`,
      { style: { left: `${rx * 100}%`, top: `${ry * 100}%` } },
      text,
    );
    tags.append(el);
    setTimeout(() => el.remove(), 1200);
  }
}
