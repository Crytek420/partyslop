import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar, standingsBoard } from '/js/common/ui.js';
import { Highway, Lyrics, type Trail } from './highway.js';
import { Backing } from './backing.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type {
  KaraokeHostView,
  KaraokeTypes,
  LineRating,
  Singer,
  TurnResult,
} from '/shared/games/karaoke.js';

type Api = HostApi<KaraokeTypes>;
type Ev = GamePart<KaraokeTypes, 'hostEvent'>;
type View = KaraokeHostView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;
/** The music is loaded on the "ready" screen and keeps playing into the "sing" screen. */
type KApi = Api & { shared: { backing: Backing | null; key: string } };

useCss('/games/karaoke/karaoke.css');

export const PART_COLORS = ['#3ee0d0', '#ff4f9a'];

/** TV of "Karaoke". */
export function mount(root: HTMLElement, api: Api) {
  const shared = { backing: null as Backing | null, key: '' };
  return screenRouter<View, KApi, Ev>(
    root,
    { ...api, shared },
    { intro, ready, sing, rate, result },
    {
      cls: 'karaoke',
      onDestroy: () => {
        shared.backing?.stop();
        shared.backing = null;
      },
    },
  );
}

/** "Brummbär" … "Superstar" for a pitch score. */
export function rankName(t: Api['t'], score: number) {
  return t(`karaoke.ranks.r${Math.min(4, Math.floor(score / 2000))}`);
}

function intro(root: HTMLElement, d: V<'intro'>, api: KApi) {
  const { t } = api;
  const rules =
    d.judge === 'audience'
      ? [t('karaoke.intro.rule1'), t(`karaoke.intro.${d.mode}`), t('karaoke.intro.audience')]
      : [t('karaoke.intro.rule1'), t('karaoke.intro.rule2'), t(`karaoke.intro.${d.mode}`)];
  return hostIntro(root, api, {
    game: 'karaoke',
    endsAt: d.endsAt,
    rules,
    info: t(`karaoke.modes.${d.mode}`),
  });
}

function songHead(api: KApi, d: V<'ready' | 'sing' | 'rate' | 'result'>) {
  const { t } = api;
  return h(
    'div.k-head',
    h('div.chip.round', t('karaoke.turnOf', { round: d.round, turn: d.turn, turns: d.turns })),
    h('div.k-song', h('b', d.song.title), h('span.muted', ` – ${d.song.artist}`)),
    d.song.audio ? null : h('div.chip', t('karaoke.melody')),
  );
}

function singerCard(api: KApi, s: Singer, extra: Node | string | null = null) {
  const p = api.player(s.pid);
  return h(
    `div.k-singer.part${s.part}`,
    { 'data-pid': s.pid },
    api.avatarEl(p, { pose: 'happy', scale: 4 }),
    h('div.k-name', p.name),
    extra,
  );
}

/** Loads the music for the turn (once per turn, also on a reconnect in the middle). */
function backingFor(
  api: KApi,
  d: V<'ready' | 'sing'>,
  parts: V<'sing'>['parts'] | null,
  vocals: number,
) {
  const key = `${d.turn}`;
  if (api.shared.key !== key || !api.shared.backing) {
    api.shared.backing?.stop();
    api.shared.backing = new Backing(d.song, parts || [], vocals);
    api.shared.key = key;
    api.shared.backing.prepare();
  }
  const b = api.shared.backing;
  if (parts) b.parts = parts;
  b.vocals = vocals;
  return b;
}

function ready(root: HTMLElement, d: V<'ready'>, api: KApi) {
  const { t, audio } = api;
  audio.playMusic('thinking');
  backingFor(api, d, null, 0.8);
  const bar = timerBar();
  const singers = h('div.k-singers');
  const sit = h('div.muted.k-sitout');
  root.append(
    h(
      'div.k-ready.center-screen',
      songHead(api, d),
      h('h2.k-nextup', t('karaoke.nextUp')),
      singers,
      sit,
      h('div.muted.blink', t('karaoke.getReady')),
      bar.el,
    ),
  );
  const draw = (x: V<'ready'>) => {
    clear(singers);
    for (const s of x.singers) {
      singers.append(
        singerCard(
          api,
          s,
          h(
            'div.k-ready-state',
            x.singers.length > 1 || x.mode === 'duet'
              ? h('span.chip', t('karaoke.part', { n: s.part + 1 }))
              : null,
            s.ready
              ? h('span.k-ok', s.mic ? api.emojiImg('🎤', 16, 'inline') : null, '✔')
              : h('span.muted.blink', '…'),
          ),
        ),
      );
    }
    sit.textContent = x.sitOut ? t('karaoke.sitOut', { name: api.player(x.sitOut).name }) : '';
    bar.set(x.endsAt);
  };
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'ready') audio.blip();
    },
    destroy: () => bar.stop(),
  };
}

function sing(root: HTMLElement, d: V<'sing'>, api: KApi) {
  const { t, audio } = api;
  const backing = backingFor(api, d, d.parts, d.vocals);
  const lanes = d.parts.length > 1 && d.singers.some((s) => s.part === 1) ? [0, 1] : [0];
  const highway = new Highway(d.parts, { lanes, colors: PART_COLORS, tol: 1 });
  const trails = new Map<string, Trail>();
  for (const s of d.singers)
    trails.set(s.pid, {
      part: s.part,
      color: api.player(s.pid).color || PART_COLORS[s.part],
      frames: [],
    });
  const lyrics = lanes.map((p) => new Lyrics(d.parts[p], `kl.part${p}`));
  const chips = new Map<string, { score: HTMLElement; pop: HTMLElement }>();
  const singersEl = h('div.k-live');
  for (const s of d.singers) {
    const p = api.player(s.pid);
    const score = h(
      'div.k-live-score',
      ...(s.mic ? ['0'] : [api.emojiImg('🎤', 16, 'inline'), '✖']),
    );
    const pop = h('div.k-pop');
    chips.set(s.pid, { score, pop });
    singersEl.append(
      h(
        `div.k-live-singer.part${s.part}`,
        api.faceEl(p, 40),
        h('div.k-live-name', p.name),
        score,
        pop,
      ),
    );
  }
  const count = h('div.k-count');
  root.append(
    h(
      'div.k-sing',
      songHead(api, d),
      singersEl,
      h('div.k-stage', highway.canvas, count),
      h(
        'div.k-lyrics',
        lyrics.map((l) => l.el),
      ),
    ),
  );
  backing.onBlocked = (retry) => {
    const btn = h(
      'button.btn.yellow.big.k-play',
      {
        onclick: () => {
          retry();
          btn.remove();
        },
      },
      '▶',
    );
    root.append(btn);
  };
  backing.start(d.startAt);
  let raf = 0;
  const loop = () => {
    const now = backing.now(d.startAt);
    const first = d.parts.flat()[0]?.t ?? d.song.from;
    const left = Math.ceil((first - now) / 1000);
    count.textContent = left > 0 && left <= 3 ? String(left) : '';
    highway.render(now, [...trails.values()]);
    for (const l of lyrics) l.render(now);
    raf = requestAnimationFrame(loop);
  };
  loop();
  return {
    onEvent(e: Ev) {
      if (e.e === 'pitch') {
        const tr = trails.get(e.pid);
        if (tr) tr.frames.push(...e.f);
      } else if (e.e === 'line') {
        const c = chips.get(e.pid);
        if (!c) return;
        c.score.textContent = api.fmt(e.score);
        showPop(c.pop, t(`karaoke.rating.${e.rating}`), e.rating);
        if (e.rating === 'perfect') audio.ding();
      }
    },
    destroy() {
      cancelAnimationFrame(raf);
      // the music stops when the turn is over
      api.shared.backing?.stop();
      api.shared.backing = null;
    },
  };
}

function showPop(el: HTMLElement, text: string, rating: LineRating) {
  el.textContent = text;
  el.className = `k-pop ${rating}`;
  void el.offsetWidth;
  el.classList.add('show');
}

function stars(n: number | null, size = 'big') {
  if (n == null) return null;
  const full = Math.round(n);
  return h(
    `div.k-stars.${size}`,
    '★'.repeat(full) + '☆'.repeat(5 - full),
    h('span.k-stars-n', n.toFixed(1).replace('.', ',')),
  );
}

function rate(root: HTMLElement, d: V<'rate'>, api: KApi) {
  const { t, audio } = api;
  audio.playMusic('thinking');
  const bar = timerBar({ label: true });
  const voted = h('div.k-voted');
  root.append(
    h(
      'div.k-rate.center-screen',
      songHead(api, d),
      h('h1.k-rate-title', t('karaoke.rateTitle')),
      h(
        'div.k-singers',
        d.singers.map((s) => singerCard(api, s)),
      ),
      h('div.k-big-stars', '★ ★ ★ ★ ★'),
      voted,
      bar.el,
    ),
  );
  const draw = (x: V<'rate'>) => {
    voted.textContent = t('karaoke.voted', { n: x.voted, m: x.voters });
    bar.set(x.endsAt);
  };
  draw(d);
  return { update: draw, destroy: () => bar.stop() };
}

function resultCard(api: KApi, r: TurnResult, judge: V<'result'>['judge']) {
  const { t } = api;
  const p = api.player(r.pid);
  const pitch =
    r.pitch != null
      ? h(
          'div.k-res-pitch',
          h('div.k-res-label', t('karaoke.pitch')),
          h('div.k-meter', h('div.k-meter-fill', { style: { '--w': `${r.pitch / 100}%` } })),
          h('div.k-res-num', api.fmt(r.pitch)),
          h('div.k-rank', rankName(t, r.pitch)),
        )
      : null;
  return h(
    `div.k-res.part${r.part}.pop-in`,
    api.avatarEl(p, {
      pose: r.points >= 7000 ? 'proud' : r.points >= 4000 ? 'happy' : 'sad',
      scale: 5,
    }),
    h('div.k-name', p.name),
    pitch,
    judge !== 'pitch'
      ? h(
          'div.k-res-stars',
          h('div.k-res-label', t('karaoke.stars')),
          stars(r.stars) || h('span.muted', '–'),
        )
      : null,
    h('div.k-res-points', t('karaoke.points', { n: api.fmt(r.points) })),
  );
}

function result(root: HTMLElement, d: V<'result'>, api: KApi) {
  const { audio } = api;
  const best = Math.max(0, ...d.results.map((r) => r.points));
  if (best >= 7000) audio.fanfare();
  else audio.ding();
  root.append(
    h(
      'div.k-result',
      songHead(api, d),
      h(
        'div.k-res-row',
        d.results.map((r) => resultCard(api, r, d.judge)),
      ),
      standingsBoard(api, d.scores, { label: (s) => api.fmt(s) }),
    ),
  );
  return {};
}
