import { h, clear } from '/js/common/dom.js';
import { SongPlayer } from './song-player.js';
import type { SongPlayerInfo, SongResult } from '/shared/games/songs.js';
import type { SubScreen } from '/js/common/ui.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type { SongHostView, SongTypes } from '/shared/games/songs.js';

type Api = HostApi<SongTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<SongTypes, 'hostEvent'>;
type View = SongHostView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

const CSS = '/games/songs/songs.css';
if (!document.querySelector(`link[href="${CSS}"]`))
  document.head.append(h('link', { rel: 'stylesheet', href: CSS }));

const LABEL_COLORS = ['#ff4f9a', '#ffd23f', '#3ee0d0', '#6fdc4a', '#4a8cff', '#ff9a3c', '#b36bff'];

/** 32x32 pixel vinyl record. */
function vinyl(scale: number, label: string) {
  const c = h('canvas.px.vinyl');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const d = Math.hypot(x - 15.5, y - 15.5);
      if (d > 15.5) continue;
      let col = d > 14.5 ? '#0d0820' : Math.floor(d) % 3 === 0 ? '#2a2438' : '#17121f';
      if (d < 6.5) col = label;
      if (d < 5.5 && d > 4.5) col = '#fff6';
      if (d < 1.5) col = '#0d0820';
      // printed text on the label: the only asymmetric detail, so the 90° spin steps show
      if ((y === 12 && x >= 14 && x <= 17) || (y === 19 && x >= 14 && x <= 16)) col = '#0d082066';
      if (col.length > 7) {
        // translucent detail: paint it over the label colour
        ctx.fillStyle = label;
        ctx.fillRect(x, y, 1, 1);
      }
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  c.style.width = `${32 * scale}px`;
  c.style.height = `${32 * scale}px`;
  return c;
}

export function mount(root: HTMLElement, api: Api) {
  // the player survives screen changes so the song keeps playing during the reveal
  const ytBox = h('div.sq-yt', h('div.sq-yt-cover', '♪'));
  document.body.append(ytBox);
  const player = new SongPlayer(ytBox);
  const { audio } = api;
  // a music quiz needs sound: music muted in an earlier game comes back at 50 %
  if (audio.musicMuted || audio.musicLevel === 0) {
    audio.setMusicLevel(0.5);
    audio.setMusicMuted(false);
  }
  // the clips follow the music slider – and while one is on, the music shows "Song Quiz" as the
  // track (never the real title, that would spoil the answer)
  player.setGain(audio.externalVol);
  let screen: View['screen'] | null = null;
  let mutedEl: HTMLElement | null = null;
  /** turned to zero while a song plays: say so (like the autoplay block) */
  const checkMuted = () => {
    const silent = audio.externalVol === 0 && (screen === 'listen' || player.playing);
    if (!silent) {
      mutedEl?.remove();
      mutedEl = null;
      return;
    }
    if (mutedEl) return;
    mutedEl = h(
      'button.btn.big.yellow.sq-blocked',
      {
        onclick: () => {
          audio.unlock();
          audio.setMusicLevel(0.5);
          audio.setMusicMuted(false);
        },
      },
      ...api.iconText(api.t('songs.muted')),
    );
    document.body.append(mutedEl);
  };
  const offVolume = audio.onVolumeChange(() => {
    player.setGain(audio.externalVol);
    checkMuted();
  });
  // Song Quiz routes its screens itself: they share the song player
  let sub: (SubScreen<View, Ev> & { key: string }) | null = null;
  let blockedEl: HTMLElement | null = null;
  player.onStart = () => {
    blockedEl?.remove();
    blockedEl = null;
  };
  player.onBlocked = (resume) => {
    blockedEl?.remove();
    const btn = h(
      'button.btn.big.yellow.sq-blocked',
      {
        onclick: () => {
          resume();
          btn.remove();
          blockedEl = null;
        },
      },
      ...api.iconText(api.t('songs.clickToPlay')),
    );
    blockedEl = btn;
    document.body.append(btn);
  };

  return {
    update(data: View) {
      if (sub && sub.key === data.key) {
        sub.update?.(data);
        return;
      }
      sub?.destroy?.();
      clear(root);
      root.className = 'screen songs';
      screen = data.screen;
      if (screen === 'listen') audio.setExternalTrack('songQuiz');
      const s =
        data.screen === 'intro'
          ? intro(root, data, api)
          : data.screen === 'listen'
            ? listen(root, data, api, player)
            : reveal(root, data, api, player);
      sub = { key: data.key, ...(s as SubScreen<View, Ev>) };
      checkMuted();
    },
    onEvent(e: Ev) {
      sub?.onEvent?.(e);
    },
    destroy() {
      sub?.destroy?.();
      player.destroy();
      ytBox.remove();
      blockedEl?.remove();
      mutedEl?.remove();
      offVolume();
      audio.setExternalTrack(null);
    },
  };
}

function header(api: Api, d: V<'listen'> | V<'reveal'> | V<'intro'>) {
  const { t, emojiImg } = api;
  return h(
    'div.sq-header',
    h('div.chip.round', t('songs.round', { n: d.round, total: d.rounds })),
    'list' in d ? h('div.chip', emojiImg(d.list.icon, 24), d.list.title) : null,
    d.mode === 'timeline' ? h('div.chip', t('songs.player.target', { n: d.target })) : null,
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t, emojiImg, audio } = api;
  audio.playMusic('lobby');
  const rules =
    d.mode === 'timeline'
      ? [1, 2, 3, 4].map((n) => t(`songs.intro.timeline${n}`, { target: d.target }))
      : [1, 2, 3].map((n) => t(`songs.intro.year${n}`));
  const bar = h('div.intro-bar-fill');
  root.append(
    h(
      'div.sq-intro',
      h('div.sq-logo', vinyl(4, '#ff4f9a'), h('h1', t('songs.name'))),
      h('div.tagline', t(`songs.modes.${d.mode}`)),
      h(
        'div.panel.rules',
        h('h2', t('songs.intro.title')),
        h(
          'ol',
          rules.map((r, i) => h('li.slide-up', { style: { animationDelay: `${i * 0.6}s` } }, r)),
        ),
      ),
      h('div.intro-bar', bar),
    ),
  );
  const total = d.endsAt - api.serverNow();
  let raf = 0;
  const loop = () => {
    const left = Math.max(0, d.endsAt - api.serverNow());
    bar.style.width = `${100 - (left / total) * 100}%`;
    if (left > 0) raf = requestAnimationFrame(loop);
  };
  loop();
  return {
    destroy: () => {
      cancelAnimationFrame(raf);
      audio.fadeOutMusic(0.6);
    },
  };
}

function playerStrip(d: { players: SongPlayerInfo[] }, api: Api, mode: string) {
  const { faceEl, emojiImg } = api;
  const strip = h('div.sq-players');
  for (const p of d.players) {
    const prof = api.player(p.pid);
    const done = p.answered;
    strip.append(
      h(
        `div.sq-pl${done ? '.done' : ''}`,
        faceEl(prof, 52),
        h('div.n', prof.name),
        h(
          'div.c',
          mode === 'timeline' ? api.t('songs.cards', { n: p.cards }) : api.points(p.points),
        ),
        done ? h('div.tick', '✔') : null,
        p.named ? h('div.mic', emojiImg('🎤', 20)) : null,
      ),
    );
  }
  return strip;
}

function listen(root: HTMLElement, d: V<'listen'>, api: Api, player: SongPlayer) {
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
    h(
      'div.sq-stage',
      disc,
      h(
        'div.sq-side',
        h('div.sq-listen.blink', noSource ? t('songs.noSource') : t('songs.listen')),
        num,
        h('div.sq-bar', fill),
        eq,
      ),
    ),
    strip,
  );
  const drawStrip = (x: V<'listen'>) =>
    clear(strip).append(
      playerStrip(x, api, x.mode),
      h(
        'div.sq-answered',
        t('songs.answered', {
          n: x.players.filter((p) => p.answered).length,
          total: x.players.length,
        }),
      ),
    );
  drawStrip(d);

  player.play(d.source, d.startAt);
  const total = d.endsAt - api.serverNow();
  let raf = 0;
  let lastEq = 0;
  let lastSec: number | null = null;
  const loop = (now: number) => {
    const left = Math.max(0, d.endsAt - api.serverNow());
    const sec = Math.ceil(left / 1000);
    num.textContent = String(sec);
    fill.style.width = `${(left / total) * 100}%`;
    fill.style.background =
      left / total < 0.2 ? 'var(--red)' : left / total < 0.5 ? 'var(--yellow)' : 'var(--cyan)';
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
    onEvent(e: Ev) {
      if (e.e === 'place' || e.e === 'year') audio.submit();
      if (e.e === 'buy') audio.coin();
    },
    destroy: () => cancelAnimationFrame(raf),
  };
}

function reveal(root: HTMLElement, d: V<'reveal'>, api: Api, player: SongPlayer) {
  const { t, fmt, faceEl, audio, emojiImg } = api;
  const timeline = d.mode === 'timeline';
  const song = d.song;
  const cardEl = h(
    'div.sq-card.flip',
    h('div.sq-card-year', String(song.year)),
    h('div.sq-card-artist', song.artist),
    h('div.sq-card-title', song.title),
  );
  const results = h(`div.sq-results${d.players.length > 6 ? '.many' : ''}`);
  root.append(
    header(api, d),
    h(
      'div.sq-reveal',
      h('div.sq-disc.slow', vinyl(5, LABEL_COLORS[d.round % LABEL_COLORS.length])),
      cardEl,
    ),
    results,
  );
  audio.ding();
  // keep the music going for a few seconds, then fade out slowly
  setTimeout(() => player.stop(5000), 3500);

  d.players.forEach((p, i) => {
    const prof = api.player(p.pid);
    const r: Partial<SongResult> = p.result || {};
    let detail: string;
    if (timeline) {
      if (r.slot == null) detail = t('songs.noAnswer');
      else {
        const [a, b] = r.between || [];
        detail = `${a ?? '…'} – ${b ?? '…'}`;
      }
    } else detail = r.guess != null ? `${r.guess} (±${r.diff})` : t('songs.noAnswer');
    const progress = timeline
      ? h(
          'div.sq-prog',
          h('div', {
            style: {
              width: `${Math.min(100, (p.cards / d.target) * 100)}%`,
              background: prof.color,
            },
          }),
        )
      : null;
    results.append(
      h(
        `div.sq-res.slide-up${r.correct ? '.ok' : ''}`,
        { style: { animationDelay: `${0.8 + i * 0.12}s` } },
        faceEl(prof, 44),
        h('div.sq-res-name', prof.name),
        h('div.sq-res-mark', r.correct ? '✔' : '✘'),
        h('div.sq-res-detail', r.bought ? `${detail} (${t('songs.bought')})` : detail),
        r.named?.title || r.named?.artist
          ? h('div.sq-res-named', emojiImg('🎤', 18), t('songs.named'))
          : h('div'),
        timeline
          ? h('div.sq-res-tok', emojiImg('🪙', 18), ` ${p.tokens}${r.token ? ' (+1)' : ''}`)
          : h('div.sq-res-pts', `+${r.points || 0}`),
        timeline
          ? h('div.sq-res-cards', progress, h('span', t('songs.cards', { n: p.cards })))
          : h('div.sq-res-cards', fmt(p.points)),
      ),
    );
  });
  if (d.winners?.length) {
    root.append(
      h(
        'div.sq-win.pop-in',
        t('songs.winner', {
          name: d.winners.map((pid) => api.player(pid).name).join(' & '),
          n: d.target,
        }),
      ),
    );
    setTimeout(() => audio.fanfare(), 900);
  }
  return {};
}
