import { h, clear } from './dom.js';
import { t, points } from './i18n.js';
import { serverNow } from './ws.js';
import { emojiImg, faceEl, gameIcon } from './pixel.js';
import { landscapeHint } from './landscape.js';
import type { Child } from './dom.js';
import type { BaseApi, GameScreen, HostApi } from './api.js';
import type { Standing } from '/shared/games/common.js';
import type { Emote } from '/shared/protocol.js';

/** Every game view has a screen name and a key (a new key rebuilds the screen). */
export interface View {
  screen: string;
  key: string;
}

/** What a screen factory may return (all optional). */
export interface SubScreen<D, E> {
  update?(data: D): void;
  onEvent?(e: E): void;
  destroy?(): void;
  /** TV: an emote of a player – true when this screen shows it itself (see GameScreen.onEmote) */
  onEmote?(pid: string, emote: Emote): boolean;
}

/** One factory per screen name; each gets the view data of its screen. */
export type Screens<D extends View, A, E = unknown> = {
  [S in D['screen']]?: (
    root: HTMLElement,
    data: Extract<D, { screen: S }>,
    api: A,
  ) => SubScreen<Extract<D, { screen: S }>, E> | void;
};

export interface RouterOptions<D, A, E> {
  cls?: string;
  /** for screens without their own factory */
  fallback?: ((root: HTMLElement, data: D, api: A) => SubScreen<D, E> | void) | null;
  onDestroy?: (() => void) | null;
  /** false: avatars don't act out emote emotions */
  reactions?: boolean;
  /** big things drawn with CSS that emotes must not cover (a board, a figure) – see emoteKeepOut */
  keepOut?: string;
}

/** Loads a game stylesheet once. */
export function useCss(href: string) {
  if (!document.querySelector(`link[href="${href}"]`))
    document.head.append(h('link', { rel: 'stylesheet', href }));
}

/**
 * The usual game module: views carry `screen` and `key`; a new key rebuilds the screen,
 * the same key calls the screen's update(). Screens are factories (root, data, api) => {update?, onEvent?, destroy?}.
 */
export function screenRouter<D extends View, A, E = unknown>(
  root: HTMLElement,
  api: A,
  screens: Screens<D, A, E>,
  {
    cls = '',
    fallback = null,
    onDestroy = null,
    reactions = true,
    keepOut = '',
  }: RouterOptions<D, A, E> = {},
): GameScreen<D, E> {
  let sub: (SubScreen<D, E> & View) | null = null;
  return {
    // false: avatars on this game's TV screens don't act out the emotions of emotes
    reactions,
    update(data) {
      if (sub && sub.key === data.key && sub.screen === data.screen) {
        sub.update?.(data);
        return;
      }
      sub?.destroy?.();
      clear(root);
      if (cls) root.className = `screen ${cls}`;
      const f = (screens[data.screen as D['screen']] || fallback) as
        | ((root: HTMLElement, data: D, api: A) => SubScreen<D, E> | void)
        | null;
      if (!f) {
        sub = null;
        return;
      }
      sub = { key: data.key, screen: data.screen, ...(f(root, data, api) || {}) };
    },
    onEvent(e) {
      sub?.onEvent?.(e);
    },
    onEmote(pid, emote) {
      return sub?.onEmote?.(pid, emote) ?? false;
    },
    emoteKeepOut: () => (keepOut ? [...root.querySelectorAll(keepOut)] : []),
    destroy() {
      sub?.destroy?.();
      onDestroy?.();
    },
  };
}

/** BETA badge next to a game name in the game selection (GameInfo.beta); nothing for other games. */
export function betaBadge(beta: boolean | undefined): HTMLElement | null {
  return beta ? h('span.badge-beta', { title: t('common.betaHint') }, t('common.beta')) : null;
}

/**
 * ♥ in the top right of a game card (GameInfo.favorite): toggles the game as a favorite of the VIP.
 * A span, not a button – the remote's game cards are buttons themselves; the click doesn't select the game.
 */
export function favButton(on: boolean, toggle: () => void): HTMLElement {
  const label = t(on ? 'common.unfavorite' : 'common.favorite');
  return h(
    `span.fav-btn${on ? '.on' : ''}`,
    {
      role: 'button',
      tabindex: '0',
      title: label,
      'aria-label': label,
      'aria-pressed': String(on),
      onclick: (e: Event) => {
        e.stopPropagation();
        toggle();
      },
      onkeydown: (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          toggle();
        }
      },
    },
    emojiImg('❤️', 18),
  );
}

/** A button that asks "Sicher?" before doing something destructive. */
export function confirmBtn(cls: string, label: string, fn: () => void): HTMLButtonElement {
  const b = h(
    `button.${cls}`,
    {
      onclick: () => {
        if (b.dataset.sure) {
          fn();
          b.textContent = label;
          delete b.dataset.sure;
          return;
        }
        b.dataset.sure = '1';
        b.textContent = t('common.sure');
        setTimeout(() => {
          if (b.dataset.sure) {
            delete b.dataset.sure;
            b.textContent = label;
          }
        }, 3000);
      },
    },
    label,
  );
  return b;
}

/**
 * Countdown bar that empties until `endsAt` (server time). `onSecond(sec)` fires once per
 * remaining second (for ticking sounds), `onEnd` once at zero.
 */
export interface TimerBar {
  el: HTMLElement;
  /** counts down to `at` (server time); null empties the bar */
  set(at: number | null | undefined): void;
  stop(): void;
}

export function timerBar({
  cls = 'tbar',
  onSecond = null,
  onEnd = null,
  label = false,
}: {
  cls?: string;
  onSecond?: ((sec: number) => void) | null;
  onEnd?: (() => void) | null;
  label?: boolean;
} = {}): TimerBar {
  const fill = h('div.tbar-fill');
  const text = label ? h('div.tbar-label') : null;
  const el = h(`div.${cls}`, h('div.tbar-track', fill), text);
  let raf: number | null = null;
  let endsAt: number | null | undefined = null;
  let total = 1;
  let lastSec: number | null = null;
  const loop = () => {
    raf = null;
    if (!endsAt) {
      fill.style.width = '0%';
      return;
    }
    const left = Math.max(0, endsAt - serverNow());
    const f = left / total;
    fill.style.width = `${f * 100}%`;
    fill.style.background = f < 0.2 ? 'var(--red)' : f < 0.5 ? 'var(--yellow)' : 'var(--cyan)';
    const sec = Math.ceil(left / 1000);
    if (text) text.textContent = String(sec);
    if (sec !== lastSec) {
      if (lastSec !== null) onSecond?.(sec);
      lastSec = sec;
    }
    if (left > 0) raf = requestAnimationFrame(loop);
    else onEnd?.();
  };
  return {
    el,
    set(at) {
      if (at === endsAt) return;
      endsAt = at;
      total = Math.max(1, (at || 0) - serverNow());
      lastSec = null;
      if (raf) cancelAnimationFrame(raf);
      loop();
    },
    stop() {
      if (raf) cancelAnimationFrame(raf);
      raf = null;
    },
  };
}

/** TV intro: logo, tagline, rules sliding in, info chip and a progress bar until `endsAt`. */
export function hostIntro(
  root: HTMLElement,
  api: HostApi<any>,
  {
    game,
    logo = null,
    rules,
    info,
    endsAt,
    music = 'thinking',
  }: { game: string; logo?: Child; rules: Child[]; info?: Child; endsAt: number; music?: string },
) {
  api.audio.playMusic(music);
  const bar = h('div.intro-bar-fill');
  root.append(
    h(
      'div.intro.center-screen.g-intro',
      h('div.g-logo', logo || gameIcon(game, 72), h('h1', t(`${game}.name`))),
      h('div.muted.tagline', t(`${game}.tagline`)),
      h(
        'div.panel.rules',
        h('h2', t('common.howTo')),
        h(
          'ol',
          rules.map((r, i) => h('li.slide-up', { style: { animationDelay: `${i * 0.6}s` } }, r)),
        ),
      ),
      info ? h('div.chip.info', info) : null,
      h('div.intro-bar', bar),
    ),
  );
  const total = Math.max(1, endsAt - serverNow());
  let raf = 0;
  const loop = () => {
    const left = Math.max(0, endsAt - serverNow());
    bar.style.width = `${100 - (left / total) * 100}%`;
    if (left > 0) raf = requestAnimationFrame(loop);
  };
  loop();
  return { destroy: () => cancelAnimationFrame(raf) };
}

/**
 * Phone intro: the game's icon, "get ready" and the rules. `landscape`: the play screens of this
 * game are landscapeOnly – the intro tells the players beforehand.
 */
export function playerIntro(
  root: HTMLElement,
  api: unknown,
  {
    game,
    rules,
    title = t('common.getReady'),
    landscape = false,
  }: { game: string; rules: Child[]; title?: string; landscape?: boolean },
) {
  root.append(
    h(
      'div.p-center.g-pintro',
      gameIcon(game, 80),
      h('div.qp-big', title),
      h(
        'div.panel',
        h(
          'ol.qp-rules',
          rules.map((r) => h('li', r)),
        ),
      ),
      h('div.muted', t('common.watchScreen')),
      landscape ? landscapeHint() : null,
    ),
  );
  return {};
}

/** Simple centered phone message. */
export function playerMessage(
  root: HTMLElement,
  text: string,
  { icon = null, blink = true }: { icon?: string | null; blink?: boolean } = {},
) {
  root.append(
    h('div.p-center', icon ? emojiImg(icon, 72) : null, h(`div.big${blink ? '.blink' : ''}`, text)),
  );
  return {};
}

/** Ranks scores (ties share a rank): [{ pid, score, rank }] sorted best first. */
export function rankScores<T extends { score: number }>(entries: T[]): (T & { rank: number })[] {
  const arr = [...entries].sort((a, b) => b.score - a.score) as (T & { rank: number })[];
  let last: number | null = null;
  let rank = 0;
  arr.forEach((r, i) => {
    if (r.score !== last) rank = i + 1;
    r.rank = rank;
    last = r.score;
  });
  return arr;
}

/** TV standings with bars: standings = [{ pid, score, rank, delta? }] */
export function standingsBoard(
  api: BaseApi,
  standings: (Standing & { delta?: number })[],
  {
    title = t('common.standings'),
    label = (s: number) => points(s),
  }: { title?: string; label?: (score: number) => string } = {},
): HTMLElement {
  const max = Math.max(1, ...standings.map((s) => s.score));
  const compact = standings.length > 8;
  const list = h(`div.g-standings${standings.length > 12 ? '.cols2' : ''}`);
  standings.forEach((s, i) => {
    const p = api.player(s.pid);
    const fill = h('div.bar-fill', { style: { width: '0%', background: p.color } });
    list.append(
      h(
        `div.g-stand-row.slide-up${compact ? '.compact' : ''}`,
        { style: { animationDelay: `${i * 0.08}s` } },
        h('div.place', `${s.rank}.`),
        faceEl(p, compact ? 28 : 40),
        h('div.sname', p.name),
        h('div.bar', fill),
        h('div.sc', label(s.score)),
        h('div.delta', s.delta ? `+${s.delta}` : ''),
      ),
    );
    setTimeout(
      () => {
        fill.style.width = `${(Math.max(0, s.score) / max) * 100}%`;
      },
      200 + i * 80,
    );
  });
  return h('div.g-standings-wrap', h('h2.g-standings-title', title), list);
}

/** Team scoreboard for team games: teams = [{ id, name, color, members, score }] */
export function teamsBar(
  api: BaseApi,
  teams: { id: number; name: string; color: string; members: string[]; score: number }[],
  { active = null, faces = true }: { active?: number | null; faces?: boolean } = {},
): HTMLElement {
  return h(
    'div.g-teams',
    teams.map((tm) =>
      h(
        `div.g-team${tm.id === active ? '.active' : ''}`,
        { style: { '--team': tm.color } },
        h(
          'div',
          h('div.tname', tm.name),
          faces
            ? h(
                'div.row',
                tm.members.map((pid) => faceEl(api.player(pid), 22)),
              )
            : null,
        ),
        h('div.tscore', String(tm.score)),
      ),
    ),
  );
}

/** Row of player faces that light up once they are done (answered, voted, …). */
export function doneFaces(api: BaseApi, pids: string[], done: Set<string>): HTMLElement {
  const el = h('div.g-faces');
  for (const pid of pids) {
    const p = api.player(pid);
    el.append(
      h(
        `div.g-face${done.has(pid) ? '.done' : ''}`,
        faceEl(p, 40),
        h('div.n', p.name),
        done.has(pid) ? h('div.tick', '✔') : null,
      ),
    );
  }
  return el;
}

/** Display name of a background music track (SONGS key), e.g. "beatDusty" → "Dusty Beat". */
export function trackName(key: string | null | undefined): string {
  if (!key) return t('music.nothing');
  const name = t(`music.tracks.${key}`);
  return name === `music.tracks.${key}`
    ? key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase())
    : name;
}
