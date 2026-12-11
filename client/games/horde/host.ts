import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro } from '/js/common/ui.js';
import { emoteImg } from '/js/common/pixel.js';
import { HordeStage, VIEW_H, VIEW_W, type Look } from './scene.js';
import { weaponIcon } from './sprites.js';
import {
  P_ALIVE,
  P_DOWN,
  WEAPON,
  WEAPONS,
  ZOMBIES,
  xpFor,
  MAX_LEVEL,
  type HordeHostEvent,
  type HordeHostView,
  type HordeTypes,
  type PlayerRow,
  type WeaponId,
} from '/shared/games/horde.js';
import type { HostApi } from '/js/common/api.js';
import type { Emote } from '/shared/protocol.js';

type Api = HostApi<HordeTypes>;
type View = HordeHostView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/horde/horde.css');

const EMOTE_MS = 2600;

/**
 * TV of Hordenalarm: the arena over the whole screen, the wave and the zombies left on top, one
 * card per player at the bottom (level, health, XP, weapon, points), banners for a new wave, a
 * boss, a cleared wave and the end.
 */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, HordeHostEvent>(
    root,
    api,
    { intro, play },
    { cls: 'horde', reactions: false },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  const weapons = h(
    'div.hd-intro-weapons',
    WEAPONS.map((w) =>
      h(
        'span.hd-intro-weapon',
        weaponIcon(w, 2),
        h('span', t(`horde.weapon.${w}`)),
        h('span.muted', t('horde.intro.level', { n: WEAPON[w].level })),
      ),
    ),
  );
  const rules = [
    t('horde.intro.rule1'),
    t('horde.intro.rule2'),
    h('div', t('horde.intro.rule3'), weapons),
    t('horde.intro.rule4'),
  ];
  const info = [
    d.waves ? t('horde.intro.waves', { n: d.waves }) : t('horde.intro.endless'),
    t(`horde.map.${d.map}`),
    t(`horde.difficulty.${d.difficulty}`),
  ].join(' · ');
  return hostIntro(root, api, { game: 'horde', endsAt: d.endsAt, music: 'tension', rules, info });
}

// ------------------------------------------------------------------ the game

function play(root: HTMLElement, d: V<'play'>, api: Api) {
  const { t, audio, faceEl, avatarEl } = api;
  audio.playMusic('tension');
  audio.setIntensity(0.4);
  const waveChip = h('div.hd-wave');
  const leftChip = h('div.hd-left');
  const phaseChip = h('div.hd-phase');
  const bossBar = h(
    'div.hd-boss.hidden',
    h('div.hd-boss-name', t('horde.board.boss')),
    h('div.hd-boss-track', h('div.hd-boss-fill')),
  );
  const bossFill = bossBar.querySelector('.hd-boss-fill') as HTMLElement;
  const banner = h('div.hd-banner.hidden');
  const labels = h('div.hd-labels');
  const count = h('div.hd-count.hidden');
  const stageBox = h(
    'div.hd-stage',
    { style: { aspectRatio: `${VIEW_W} / ${VIEW_H}` } },
    labels,
    banner,
    bossBar,
  );
  const cards = h('div.hd-cards');
  root.append(
    h(
      'div.hd-play',
      h('div.hd-top', waveChip, leftChip, phaseChip),
      h('div.hd-mid', stageBox),
      cards,
      count,
    ),
  );

  const lookOf = (pid: string): Look => {
    const p = api.player(pid);
    const canvasOf = (facing: 'front' | 'back') =>
      avatarEl(p, { scale: 1, react: false, facing }).querySelector('canvas') as HTMLCanvasElement;
    return { pid, color: p.color || '#ff4f9a', front: canvasOf('front'), back: canvasOf('back') };
  };
  const stage = new HordeStage(stageBox, {
    map: d.map,
    w: d.w,
    h: d.h,
    tiles: d.tiles,
    looks: d.order.map(lookOf),
  });
  let known = new Set(d.order);

  // one card per player: face, name, level, health, XP, weapon, points
  interface Card {
    el: HTMLElement;
    hp: HTMLElement;
    hpText: HTMLElement;
    xp: HTMLElement;
    lvl: HTMLElement;
    gun: HTMLElement;
    pts: HTMLElement;
    weapon: WeaponId | null;
  }
  const cardOf = new Map<string, Card>();
  const makeCard = (pid: string): Card => {
    const p = api.player(pid);
    const hp = h('div.hd-bar-fill.hp');
    const hpText = h('span.hd-hp-text');
    const xp = h('div.hd-bar-fill.xp');
    const lvl = h('span.hd-lvl');
    const gun = h('span.hd-gun');
    const pts = h('span.hd-pts');
    const el = h(
      'div.hd-card',
      { style: { '--c': p.color } },
      faceEl(p, 34),
      h(
        'div.hd-card-body',
        h('div.hd-card-row', h('span.hd-name', p.name), lvl),
        h('div.hd-bar', hp, hpText),
        h('div.hd-bar.thin', xp),
        h('div.hd-card-row', gun, pts),
      ),
    );
    cards.append(el);
    return { el, hp, hpText, xp, lvl, gun, pts, weapon: null };
  };

  let cur = d;

  const draw = (x: V<'play'>) => {
    const prevPhase = cur.phase;
    cur = x;
    for (const pid of x.order) {
      if (!known.has(pid)) stage.addHero(lookOf(pid));
      if (!cardOf.has(pid)) cardOf.set(pid, makeCard(pid));
    }
    known = new Set(x.order);
    clear(waveChip).append(
      x.wave
        ? t(x.waves ? 'horde.board.wave' : 'horde.board.waveEndless', { n: x.wave, total: x.waves })
        : t('horde.board.ready'),
    );
    leftChip.classList.toggle('hidden', x.phase !== 'fight');
    clear(leftChip).append(...api.iconText(`🧟 ${x.left}`));
    for (const hero of x.heroes) {
      const c = cardOf.get(hero.pid);
      if (!c) continue;
      c.lvl.textContent = t('horde.board.level', { n: hero.level });
      c.pts.textContent = String(hero.score);
      const need = hero.level >= MAX_LEVEL ? 0 : xpFor(hero.level);
      c.xp.style.width = `${need ? Math.min(100, (hero.xp / need) * 100) : 100}%`;
    }
    if (x.result)
      showBanner(
        x.result === 'won' ? t('horde.board.won') : t('horde.board.lost', { n: x.wave }),
        x.result,
        0,
      );
    else if (x.phase === 'break' && prevPhase !== 'break')
      showBanner(t('horde.board.clear', { n: x.wave }), 'clear', 2600);
  };

  let bannerTimer: ReturnType<typeof setTimeout> | null = null;
  const showBanner = (text: string, cls: string, ms: number, sub = '') => {
    clear(banner).append(
      h('div.hd-banner-title', ...api.iconText(text)),
      ...(sub ? [h('div.hd-banner-sub', ...api.iconText(sub))] : []),
    );
    banner.className = `hd-banner ${cls}`;
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = ms ? setTimeout(() => banner.classList.add('hidden'), ms) : null;
  };

  draw(d);

  // the clock of the countdown and the break
  let lastN = -1;
  const loop = setInterval(() => {
    const now = api.serverNow();
    const left = cur.phaseEndsAt - now;
    if (cur.phase === 'countdown' && left > 0) {
      const n = Math.ceil(left / 1000);
      count.classList.remove('hidden');
      if (n !== lastN) {
        count.textContent = String(n);
        audio.tick(true);
        lastN = n;
      }
    } else count.classList.add('hidden');
    clear(phaseChip).append(
      ...(cur.phase === 'break' && left > 0
        ? api.iconText(t('horde.board.next', { s: Math.ceil(left / 1000) }))
        : []),
    );
  }, 100);

  /** a text that rises over the stage at a point of the map */
  const label = (x: number, y: number, text: string, cls = '') => {
    const [rx, ry] = stage.rel(x, y);
    const el = h(
      `div.hd-label${cls ? `.${cls}` : ''}`,
      { style: { left: `${rx * 100}%`, top: `${ry * 100}%` } },
      ...api.iconText(text),
    );
    labels.append(el);
    setTimeout(() => el.remove(), 1600);
  };

  /** the cards follow the ticks (health, weapon), ten times a second */
  let cardsAt = 0;
  const updateCards = (rows: PlayerRow[]) => {
    const now = performance.now();
    if (now - cardsAt < 100) return;
    cardsAt = now;
    cur.order.forEach((pid, i) => {
      const r = rows[i];
      const c = cardOf.get(pid);
      if (!r || !c) return;
      const ratio = Math.max(0, Math.min(1, r[4] / Math.max(1, r[5])));
      c.hp.style.width = `${ratio * 100}%`;
      c.hp.classList.toggle('low', ratio <= 0.3);
      c.hpText.textContent = `${r[4]}/${r[5]}`;
      c.el.classList.toggle('down', !!(r[3] & P_DOWN));
      c.el.classList.toggle('dead', !(r[3] & (P_ALIVE | P_DOWN)));
      const w = WEAPONS[r[6]] ?? 'pistol';
      if (w !== c.weapon) {
        c.weapon = w;
        clear(c.gun).append(weaponIcon(w, 2), h('span', t(`horde.weapon.${w}`)));
      }
    });
  };

  // sounds: not more than one per kind and moment
  const last = new Map<string, number>();
  const once = (key: string, ms: number, fn: () => void) => {
    const now = performance.now();
    if (now - (last.get(key) ?? 0) < ms) return;
    last.set(key, now);
    fn();
  };
  const shotSound = (w: WeaponId) =>
    once(`shot-${w}`, 70, () => {
      if (w === 'shotgun') audio.noise({ t: 0, dur: 0.18, vol: 0.14, hp: 300, lp: 2500 });
      else if (w === 'rifle') audio.noise({ t: 0, dur: 0.22, vol: 0.13, hp: 900, lp: 6000 });
      else if (w === 'launcher')
        audio.tone({ freq: 180, t: 0, dur: 0.15, wave: 'square', vol: 0.08, slide: 90 });
      else audio.noise({ t: 0, dur: 0.05, vol: w === 'smg' ? 0.05 : 0.08, hp: 1500, lp: 5000 });
    });

  return {
    onEmote(pid: string, emote: Emote) {
      const el = h('div.hd-emote', emoteImg(emote, 48));
      labels.append(el);
      if (stage.attach(pid, el, EMOTE_MS)) return true;
      el.remove();
      return false;
    },
    update: draw,
    onEvent(e: HordeHostEvent) {
      switch (e.e) {
        case 'tick': {
          stage.push(e);
          updateCards(e.p);
          const boss = e.z.find((z) => ZOMBIES[z[3]] === 'boss');
          bossBar.classList.toggle('hidden', !boss);
          if (boss) bossFill.style.width = `${boss[5]}%`;
          break;
        }
        case 'shot':
          stage.muzzle(e.pid, e.w);
          shotSound(e.w);
          break;
        case 'boom':
          stage.boom(e.x, e.y, e.r);
          once('boom', 80, () => {
            audio.noise({ t: 0, dur: 0.45, vol: 0.22, hp: 60, lp: 1100 });
            audio.knock();
          });
          break;
        case 'kill':
          stage.kill(e.x, e.y, e.kind);
          once('kill', 60, () => audio.noise({ t: 0, dur: 0.08, vol: 0.07, hp: 200, lp: 900 }));
          if (e.kind === 'boss') {
            label(e.x, e.y - 1, t('horde.board.bossDown'), 'big');
            audio.fanfare();
          } else if (e.kind === 'brute') label(e.x, e.y - 1, `+${e.pts}`, 'pts');
          break;
        case 'hit': {
          const at = stage.heroAt(e.pid);
          if (at) stage.hit(at[0], at[1]);
          once(`hit-${e.pid}`, 200, () =>
            audio.tone({ freq: 140, t: 0, dur: 0.08, wave: 'square', vol: 0.06 }),
          );
          break;
        }
        case 'level': {
          const at = stage.heroAt(e.pid);
          if (at) {
            stage.sparkle(at[0], at[1] - 0.5, 0xffd23f);
            label(at[0], at[1] - 1.6, t('horde.board.levelUp', { n: e.level }), 'level');
            if (e.unlock)
              setTimeout(
                () =>
                  label(
                    at[0],
                    at[1] - 1.2,
                    t('horde.board.unlock', { w: t(`horde.weapon.${e.unlock}`) }),
                    'unlock',
                  ),
                500,
              );
          }
          audio.achievement();
          break;
        }
        case 'down': {
          const at = stage.heroAt(e.pid);
          if (at)
            label(
              at[0],
              at[1] - 1.4,
              t('horde.board.down', { name: api.player(e.pid).name }),
              'bad',
            );
          audio.sad();
          break;
        }
        case 'revive': {
          const at = stage.heroAt(e.pid);
          if (at) {
            stage.sparkle(at[0], at[1] - 0.5, 0x6fdc4a);
            label(at[0], at[1] - 1.4, t('horde.board.revived'), 'good');
          }
          audio.join();
          break;
        }
        case 'pickup':
          stage.sparkle(e.x, e.y, e.kind === 'med' ? 0xff4057 : 0x6fdc4a);
          label(e.x, e.y - 0.6, t(`horde.pickup.${e.kind}`), 'good');
          audio.coin();
          break;
        case 'summon':
          stage.summon(e.x, e.y);
          audio.whoosh();
          break;
        case 'wave':
          if (e.boss) {
            showBanner(
              t('horde.board.bossWave', { n: e.n }),
              'boss',
              2600,
              t('horde.board.bossHint'),
            );
            audio.alarm();
            audio.setIntensity(1);
          } else {
            showBanner(t('horde.board.waveStart', { n: e.n }), 'wave', 1800);
            audio.ding();
            audio.setIntensity(Math.min(0.9, 0.4 + e.n * 0.05));
          }
          break;
        case 'clear':
          audio.fanfare();
          audio.setIntensity(0.3);
          break;
      }
    },
    destroy() {
      clearInterval(loop);
      if (bannerTimer) clearTimeout(bannerTimer);
      stage.destroy();
    },
  };
}
