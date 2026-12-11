import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter } from '/js/common/ui.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type {
  ZeitHostView,
  ZeitPlayerInfo,
  ZeitResult,
  ZeitTypes,
} from '/shared/games/zeitstrahl.js';

type Api = HostApi<ZeitTypes>;
type Ev = GamePart<ZeitTypes, 'hostEvent'>;
type View = ZeitHostView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

// the Song Quiz layout (sq-*), plus what differs
useCss('/games/songs/songs.css');
useCss('/games/zeitstrahl/zeitstrahl.css');

/** 1939 → "1939", −44 → "44 v. Chr." */
const yearText = (api: Pick<Api, 't'>, y: number) =>
  y < 0 ? api.t('zeitstrahl.bc', { y: -y }) : String(y);

export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, place, reveal },
    { cls: 'songs zeitstrahl' },
  );
}

function header(api: Api, d: View) {
  const { t, emojiImg } = api;
  return h(
    'div.sq-header',
    h('div.chip.round', t('zeitstrahl.round', { n: d.round, total: d.rounds })),
    'set' in d ? h('div.chip', emojiImg(d.set.icon, 24), d.set.title) : null,
    h('div.chip', t('zeitstrahl.player.target', { n: d.target })),
  );
}

/** A little pixel timeline: a line with ticks, used as the logo. */
function logo(api: Api) {
  return h(
    'div.zs-logo',
    h(
      'div.zs-axis',
      [0, 1, 2, 3, 4].map((i) => h(`div.zs-tick${i === 2 ? '.hot' : ''}`)),
    ),
    h('h1', api.t('zeitstrahl.name')),
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t, audio } = api;
  audio.playMusic('lobby');
  const rules = [1, 2, 3, 4].map((n) => t(`zeitstrahl.intro.rule${n}`, { target: d.target }));
  const bar = h('div.intro-bar-fill');
  root.append(
    h(
      'div.sq-intro',
      logo(api),
      h('div.tagline', t('zeitstrahl.tagline')),
      h(
        'div.panel.rules',
        h('h2', t('zeitstrahl.intro.title')),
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

function playerStrip(players: ZeitPlayerInfo[], api: Api) {
  const { faceEl, emojiImg, t } = api;
  return h(
    'div.sq-players',
    players.map((p) => {
      const prof = api.player(p.pid);
      return h(
        `div.sq-pl${p.answered ? '.done' : ''}`,
        faceEl(prof, 52),
        h('div.n', prof.name),
        h('div.c', t('zeitstrahl.cards', { n: p.cards })),
        p.answered ? h('div.tick', '✔') : null,
        p.guessed ? h('div.mic', emojiImg('🎯', 20)) : null,
      );
    }),
  );
}

function place(root: HTMLElement, d: V<'place'>, api: Api) {
  const { t, audio } = api;
  audio.playMusic('thinking');
  const num = h('div.sq-num');
  const fill = h('div.sq-bar-fill');
  const strip = h('div');
  root.append(
    header(api, d),
    h(
      'div.sq-stage.zs-stage',
      h(
        'div.sq-card.zs-card',
        h('div.sq-card-year.zs-unknown', '????'),
        h('div.sq-card-title.zs-event', d.event),
      ),
      h('div.sq-side', h('div.sq-listen.blink', t('zeitstrahl.when')), num, h('div.sq-bar', fill)),
    ),
    strip,
  );
  const drawStrip = (x: V<'place'>) =>
    clear(strip).append(
      playerStrip(x.players, api),
      h(
        'div.sq-answered',
        t('zeitstrahl.answered', {
          n: x.players.filter((p) => p.answered).length,
          total: x.players.length,
        }),
      ),
    );
  drawStrip(d);

  const total = d.endsAt - api.serverNow();
  let raf = 0;
  let lastSec: number | null = null;
  const loop = () => {
    const left = Math.max(0, d.endsAt - api.serverNow());
    const sec = Math.ceil(left / 1000);
    num.textContent = String(sec);
    fill.style.width = `${(left / total) * 100}%`;
    fill.style.background =
      left / total < 0.2 ? 'var(--red)' : left / total < 0.5 ? 'var(--yellow)' : 'var(--cyan)';
    if (sec !== lastSec && sec <= 5 && sec > 0 && lastSec !== null) audio.tick(true);
    audio.setIntensity(1 - left / total);
    lastSec = sec;
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return {
    update: drawStrip,
    onEvent(e: Ev) {
      if (e.e === 'place') audio.submit();
      if (e.e === 'buy') audio.coin();
    },
    destroy: () => {
      cancelAnimationFrame(raf);
      audio.fadeOutMusic(0.4);
    },
  };
}

function reveal(root: HTMLElement, d: V<'reveal'>, api: Api) {
  const { t, faceEl, audio, emojiImg } = api;
  const c = d.card;
  const results = h(`div.sq-results${d.players.length > 6 ? '.many' : ''}`);
  root.append(
    header(api, d),
    h(
      'div.sq-reveal',
      h(
        'div.sq-card.flip.zs-card',
        h(`div.sq-card-year${c.year < 0 ? '.bc' : ''}`, yearText(api, c.year)),
        h('div.sq-card-title.zs-event', c.text),
        c.info ? h('div.zs-info', c.info) : null,
      ),
    ),
    results,
  );
  audio.ding();

  const span = (r: Partial<ZeitResult>) => {
    if (r.slot == null) return t('zeitstrahl.noAnswer');
    const [a, b] = r.between || [];
    return `${a != null ? yearText(api, a) : '…'} – ${b != null ? yearText(api, b) : '…'}`;
  };
  d.players.forEach((p, i) => {
    const prof = api.player(p.pid);
    const r: Partial<ZeitResult> = p.result || {};
    const detail = span(r);
    results.append(
      h(
        `div.sq-res.slide-up${r.correct ? '.ok' : ''}`,
        { style: { animationDelay: `${0.8 + i * 0.12}s` } },
        faceEl(prof, 44),
        h('div.sq-res-name', prof.name),
        h('div.sq-res-mark', r.correct ? '✔' : '✘'),
        h('div.sq-res-detail', r.bought ? `${detail} (${t('zeitstrahl.bought')})` : detail),
        r.guess != null
          ? h('div.sq-res-named', emojiImg('🎯', 18), yearText(api, r.guess))
          : h('div.sq-res-named'),
        h('div.sq-res-tok', emojiImg('🪙', 18), ` ${p.tokens}${r.token ? ' (+1)' : ''}`),
        h(
          'div.sq-res-cards',
          h(
            'div.sq-prog',
            h('div', {
              style: {
                width: `${Math.min(100, (p.cards / d.target) * 100)}%`,
                background: prof.color,
              },
            }),
          ),
          h('span', t('zeitstrahl.cards', { n: p.cards })),
        ),
      ),
    );
  });
  if (d.winners.length) {
    root.append(
      h(
        'div.sq-win.pop-in',
        t('zeitstrahl.winner', {
          name: d.winners.map((pid) => api.player(pid).name).join(' & '),
          n: d.target,
        }),
      ),
    );
    setTimeout(() => audio.fanfare(), 900);
  }
  return {};
}
