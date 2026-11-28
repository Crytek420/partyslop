import { h, clear } from './dom.js';
import { t, points } from './i18n.js';
import { serverNow } from './ws.js';
import { emojiImg, faceEl } from './pixel.js';

/** Loads a game stylesheet once. */
export function useCss(href) {
  if (!document.querySelector(`link[href="${href}"]`)) document.head.append(h('link', { rel: 'stylesheet', href }));
}

/**
 * The usual game module: views carry `screen` and `key`; a new key rebuilds the screen,
 * the same key calls the screen's update(). Screens are factories (root, data, api) => {update?, onEvent?, destroy?}.
 */
export function screenRouter(root, api, screens, { cls = '', fallback = null, onDestroy = null, reactions = true } = {}) {
  let sub = null;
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
      const f = screens[data.screen] || fallback;
      if (!f) {
        sub = null;
        return;
      }
      sub = { key: data.key, screen: data.screen, ...(f(root, data, api) || {}) };
    },
    onEvent(e) {
      sub?.onEvent?.(e);
    },
    destroy() {
      sub?.destroy?.();
      onDestroy?.();
    },
  };
}

/** A button that asks "Sicher?" before doing something destructive. */
export function confirmBtn(cls, label, fn) {
  const b = h(`button.${cls}`, {
    onclick: () => {
      if (b.dataset.sure) {
        fn();
        b.textContent = label;
        delete b.dataset.sure;
        return;
      }
      b.dataset.sure = '1';
      b.textContent = t('common.sure');
      setTimeout(() => { if (b.dataset.sure) { delete b.dataset.sure; b.textContent = label; } }, 3000);
    },
  }, label);
  return b;
}

/**
 * Countdown bar that empties until `endsAt` (server time). `onSecond(sec)` fires once per
 * remaining second (for ticking sounds), `onEnd` once at zero.
 */
export function timerBar({ cls = 'tbar', onSecond = null, onEnd = null, label = false } = {}) {
  const fill = h('div.tbar-fill');
  const text = label ? h('div.tbar-label') : null;
  const el = h(`div.${cls}`, h('div.tbar-track', fill), text);
  let raf = null;
  let endsAt = null;
  let total = 1;
  let lastSec = null;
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
export function hostIntro(root, api, { game, icon, logo = null, rules, info, endsAt, music = 'thinking' }) {
  api.audio.playMusic(music);
  const bar = h('div.intro-bar-fill');
  root.append(h('div.intro.center-screen.g-intro',
    h('div.g-logo', logo || emojiImg(icon, 72), h('h1', t(`${game}.name`))),
    h('div.muted.tagline', t(`${game}.tagline`)),
    h('div.panel.rules',
      h('h2', t('common.howTo')),
      h('ol', rules.map((r, i) => h('li.slide-up', { style: { animationDelay: `${i * 0.6}s` } }, r)))),
    info ? h('div.chip.info', info) : null,
    h('div.intro-bar', bar)));
  const total = Math.max(1, endsAt - serverNow());
  let raf;
  const loop = () => {
    const left = Math.max(0, endsAt - serverNow());
    bar.style.width = `${100 - (left / total) * 100}%`;
    if (left > 0) raf = requestAnimationFrame(loop);
  };
  loop();
  return { destroy: () => cancelAnimationFrame(raf) };
}

/** Phone intro: icon, "get ready" and the rules. */
export function playerIntro(root, api, { icon, rules, title = t('common.getReady') }) {
  root.append(h('div.p-center.g-pintro',
    typeof icon === 'string' ? emojiImg(icon, 80) : icon,
    h('div.qp-big', title),
    h('div.panel', h('ol.qp-rules', rules.map((r) => h('li', r)))),
    h('div.muted', t('common.watchScreen'))));
  return {};
}

/** Simple centered phone message. */
export function playerMessage(root, text, { icon = null, blink = true } = {}) {
  root.append(h('div.p-center', icon ? emojiImg(icon, 72) : null, h(`div.big${blink ? '.blink' : ''}`, text)));
  return {};
}

/** Ranks scores (ties share a rank): [{ pid, score, rank }] sorted best first. */
export function rankScores(entries) {
  const arr = [...entries].sort((a, b) => b.score - a.score);
  let last = null;
  let rank = 0;
  arr.forEach((r, i) => {
    if (r.score !== last) rank = i + 1;
    r.rank = rank;
    last = r.score;
  });
  return arr;
}

/** TV standings with bars: standings = [{ pid, score, rank, delta? }] */
export function standingsBoard(api, standings, { title = t('common.standings'), label = (s) => points(s) } = {}) {
  const max = Math.max(1, ...standings.map((s) => s.score));
  const compact = standings.length > 8;
  const list = h(`div.g-standings${standings.length > 12 ? '.cols2' : ''}`);
  standings.forEach((s, i) => {
    const p = api.player(s.pid);
    const fill = h('div.bar-fill', { style: { width: '0%', background: p.color } });
    list.append(h(`div.g-stand-row.slide-up${compact ? '.compact' : ''}`, { style: { animationDelay: `${i * 0.08}s` } },
      h('div.place', `${s.rank}.`),
      faceEl(p, compact ? 28 : 40),
      h('div.sname', p.name),
      h('div.bar', fill),
      h('div.sc', label(s.score)),
      h('div.delta', s.delta ? `+${s.delta}` : '')));
    setTimeout(() => { fill.style.width = `${(Math.max(0, s.score) / max) * 100}%`; }, 200 + i * 80);
  });
  return h('div.g-standings-wrap', h('h2.g-standings-title', title), list);
}

/** Team scoreboard for team games: teams = [{ id, name, color, members, score }] */
export function teamsBar(api, teams, { active = null, faces = true } = {}) {
  return h('div.g-teams', teams.map((tm) => h(`div.g-team${tm.id === active ? '.active' : ''}`, { style: { '--team': tm.color } },
    h('div', h('div.tname', tm.name), faces ? h('div.row', tm.members.map((pid) => faceEl(api.player(pid), 22))) : null),
    h('div.tscore', String(tm.score)))));
}

/** Row of player faces that light up once they are done (answered, voted, …). */
export function doneFaces(api, pids, done) {
  const el = h('div.g-faces');
  for (const pid of pids) {
    const p = api.player(pid);
    el.append(h(`div.g-face${done.has(pid) ? '.done' : ''}`, faceEl(p, 40), h('div.n', p.name), done.has(pid) ? h('div.tick', '✔') : null));
  }
  return el;
}
