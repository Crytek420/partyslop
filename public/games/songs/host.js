import { h, clear } from '/js/common/dom.js';
import { SongPlayer } from './song-player.js';

const CSS = '/games/songs/songs.css';
if (!document.querySelector(`link[href="${CSS}"]`)) document.head.append(h('link', { rel: 'stylesheet', href: CSS }));

const LABEL_COLORS = ['#ff4f9a', '#ffd23f', '#3ee0d0', '#6fdc4a', '#4a8cff', '#ff9a3c', '#b36bff'];

/** 32x32 pixel vinyl record. */
function vinyl(scale, label) {
  const c = h('canvas.px.vinyl');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d');
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const d = Math.hypot(x - 15.5, y - 15.5);
      if (d > 15.5) continue;
      let col = d > 14.5 ? '#0d0820' : (Math.floor(d) % 3 === 0 ? '#2a2438' : '#17121f');
      if (d < 6.5) col = label;
      if (d < 5.5 && d > 4.5) col = '#fff6';
      if (d < 1.5) col = '#0d0820';
      // shine
      if (d > 7 && d < 14 && x - y > 6 && x - y < 9) col = '#4a4260';
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  c.style.width = `${32 * scale}px`;
  c.style.height = `${32 * scale}px`;
  return c;
}

export function mount(root, api) {
  // the player survives screen changes so the song keeps playing during the reveal
  const ytBox = h('div.sq-yt', h('div.sq-yt-cover', '♪'));
  document.body.append(ytBox);
  const player = new SongPlayer(ytBox);
  let sub = null;
  let blockedEl = null;
  player.onStart = () => {
    blockedEl?.remove();
    blockedEl = null;
  };
  player.onBlocked = (resume) => {
    blockedEl?.remove();
    blockedEl = h('button.btn.big.yellow.sq-blocked', { onclick: () => { resume(); blockedEl.remove(); blockedEl = null; } }, api.t('songs.clickToPlay'));
    document.body.append(blockedEl);
  };

  return {
    update(data) {
      if (sub && sub.key === data.key) {
        sub.update?.(data);
        return;
      }
      sub?.destroy?.();
      clear(root);
      root.className = 'screen songs';
      const f = { intro, listen, reveal }[data.screen];
      sub = { key: data.key, ...f(root, data, api, player) };
    },
    onEvent(e) {
      sub?.onEvent?.(e);
    },
    destroy() {
      sub?.destroy?.();
      player.destroy();
      ytBox.remove();
      blockedEl?.remove();
    },
  };
}

function header(api, d) {
  const { t, emojiImg } = api;
  return h('div.sq-header',
    h('div.chip.round', t('songs.round', { n: d.round, total: d.rounds })),
    d.list ? h('div.chip', emojiImg(d.list.icon, 24), d.list.title) : null,
    d.mode === 'timeline' ? h('div.chip', t('songs.player.target', { n: d.target })) : null);
}

function intro(root, d, api) {
  const { t, emojiImg, audio } = api;
  audio.playMusic('lobby');
  const rules = d.mode === 'timeline' ? [1, 2, 3, 4].map((n) => t(`songs.intro.timeline${n}`, { target: d.target })) : [1, 2, 3].map((n) => t(`songs.intro.year${n}`));
  const bar = h('div.intro-bar-fill');
  root.append(h('div.sq-intro',
    h('div.sq-logo', vinyl(4, '#ff4f9a'), h('h1', t('songs.name'))),
    h('div.tagline', t(`songs.modes.${d.mode}`)),
    h('div.panel.rules', h('h2', t('songs.intro.title')), h('ol', rules.map((r, i) => h('li.slide-up', { style: { animationDelay: `${i * 0.6}s` } }, r)))),
    h('div.intro-bar', bar)));
  const total = d.endsAt - api.serverNow();
  let raf;
  const loop = () => {
    const left = Math.max(0, d.endsAt - api.serverNow());
    bar.style.width = `${100 - (left / total) * 100}%`;
    if (left > 0) raf = requestAnimationFrame(loop);
  };
  loop();
  return { destroy: () => { cancelAnimationFrame(raf); audio.fadeOutMusic(0.6); } };
}

function playerStrip(d, api, mode) {
  const { faceEl, emojiImg } = api;
  const strip = h('div.sq-players');
  for (const p of d.players) {
    const prof = api.player(p.pid);
    const done = p.answered;
    strip.append(h(`div.sq-pl${done ? '.done' : ''}`,
      faceEl(prof, 52),
      h('div.n', prof.name),
      h('div.c', mode === 'timeline' ? api.t('songs.cards', { n: p.cards }) : api.points(p.points)),
      done ? h('div.tick', '✔') : null,
      p.named ? h('div.mic', emojiImg('🎤', 20)) : null));
  }
  return strip;
}

function listen(root, d, api, player) {
  const { t, audio } = api;
  audio.stopMusic();
  const label = LABEL_COLORS[d.round % LABEL_COLORS.length];
  const disc = h('div.sq-disc', vinyl(9, label));
  const bars = Array.from({ length: 18 }, () => h('div.sq-eq-bar'));
  const eq = h('div.sq-eq', bars);
  const num = h('div.sq-num');
  const fill = h('div.sq-bar-fill');
  const strip = h('div');
  const noSource = !d.source;
  root.append(
    header(api, d),
    h('div.sq-stage',
      disc,
      h('div.sq-side', h('div.sq-listen.blink', noSource ? t('songs.noSource') : t('songs.listen')), num, h('div.sq-bar', fill), eq)),
    strip);
  const drawStrip = (x) => clear(strip).append(playerStrip(x, api, x.mode), h('div.sq-answered', t('songs.answered', { n: x.players.filter((p) => p.answered).length, total: x.players.length })));
  drawStrip(d);

  player.play(d.source, d.startAt);
  const total = d.endsAt - api.serverNow();
  let raf;
  let lastEq = 0;
  let lastSec = null;
  const loop = (now) => {
    const left = Math.max(0, d.endsAt - api.serverNow());
    const sec = Math.ceil(left / 1000);
    num.textContent = String(sec);
    fill.style.width = `${(left / total) * 100}%`;
    fill.style.background = left / total < 0.2 ? 'var(--red)' : left / total < 0.5 ? 'var(--yellow)' : 'var(--cyan)';
    if (sec !== lastSec && sec <= 5 && sec > 0 && lastSec !== null) audio.tick(true);
    lastSec = sec;
    if (now - lastEq > 110) {
      lastEq = now;
      const on = player.playing;
      bars.forEach((b, i) => {
        const base = on ? 0.25 + Math.random() * 0.75 * (1 - Math.abs(i - 8) / 14) : 0.06;
        b.style.height = `${Math.round(base * 8) * 12.5}%`;
      });
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return {
    update: drawStrip,
    onEvent(e) {
      if (e.e === 'place' || e.e === 'year') audio.submit();
      if (e.e === 'buy') audio.coin();
    },
    destroy: () => cancelAnimationFrame(raf),
  };
}

function reveal(root, d, api, player) {
  const { t, fmt, faceEl, audio, emojiImg } = api;
  const timeline = d.mode === 'timeline';
  const song = d.song;
  const cardEl = h('div.sq-card.flip',
    h('div.sq-card-year', String(song.year)),
    h('div.sq-card-artist', song.artist),
    h('div.sq-card-title', song.title));
  const results = h(`div.sq-results${d.players.length > 6 ? '.many' : ''}`);
  root.append(header(api, d), h('div.sq-reveal', h('div.sq-disc.slow', vinyl(5, LABEL_COLORS[d.round % LABEL_COLORS.length])), cardEl), results);
  audio.ding();
  // keep the music going for a few seconds, then fade out
  setTimeout(() => player.stop(2500), 4500);

  d.players.forEach((p, i) => {
    const prof = api.player(p.pid);
    const r = p.result || {};
    let detail;
    if (timeline) {
      if (r.slot == null) detail = t('songs.noAnswer');
      else {
        const [a, b] = r.between || [];
        detail = `${a ?? '…'} – ${b ?? '…'}`;
      }
    } else detail = r.guess != null ? `${r.guess} (±${r.diff})` : t('songs.noAnswer');
    const progress = timeline ? h('div.sq-prog', h('div', { style: { width: `${Math.min(100, (p.cards / d.target) * 100)}%`, background: prof.color } })) : null;
    results.append(h(`div.sq-res.slide-up${r.correct ? '.ok' : ''}`, { style: { animationDelay: `${0.8 + i * 0.12}s` } },
      faceEl(prof, 44),
      h('div.sq-res-name', prof.name),
      h('div.sq-res-mark', r.correct ? '✔' : '✘'),
      h('div.sq-res-detail', r.bought ? `${detail} (${t('songs.bought')})` : detail),
      r.named?.title || r.named?.artist ? h('div.sq-res-named', emojiImg('🎤', 18), t('songs.named')) : h('div'),
      timeline ? h('div.sq-res-tok', emojiImg('🪙', 18), ` ${p.tokens}${r.token ? ' (+1)' : ''}`) : h('div.sq-res-pts', `+${r.points || 0}`),
      timeline ? h('div.sq-res-cards', progress, h('span', t('songs.cards', { n: p.cards }))) : h('div.sq-res-cards', fmt(p.points))));
  });
  if (d.winners?.length) {
    root.append(h('div.sq-win.pop-in', t('songs.winner', { name: d.winners.map((pid) => api.player(pid).name).join(' & '), n: d.target })));
    setTimeout(() => audio.fanfare(), 900);
  }
  return {};
}
