import { h, clear, append } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';
import { serverNow } from '/js/common/ws.js';
import { mic, type MicFrame } from '/js/common/mic.js';
import { noteName, pitchDistance, foldToOctave } from '/shared/pitch.js';
import { Highway, Lyrics, type Trail } from './highway.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import type { KaraokePlayerView, KaraokeTypes, KNote } from '/shared/games/karaoke.js';

type Api = PlayerApi<KaraokeTypes>;
type Ev = GamePart<KaraokeTypes, 'playerEvent'>;
type View = KaraokePlayerView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/karaoke/karaoke.css');

const PART_COLORS = ['#3ee0d0', '#ff4f9a'];
const TOL = { easy: 1.6, medium: 1, hard: 0.6 };
const SEND_MS = 100;

/** Phone of "Karaoke": the microphone of the singers, the star rating of everybody else. */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, ready, sing, rate, result },
    { cls: 'karaoke-p', fallback: (r) => playerMessage(r, api.t('common.wait')) },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  const rules =
    d.judge === 'audience'
      ? [t(`karaoke.intro.${d.mode}`), t('karaoke.intro.audience')]
      : [t('karaoke.intro.rule1'), t('karaoke.intro.rule2'), t(`karaoke.intro.${d.mode}`)];
  return playerIntro(root, api, { game: 'karaoke', rules });
}

function songLine(d: V<'ready' | 'sing' | 'rate' | 'result'>) {
  return h('div.kp-song', h('b', d.song.title), h('div.muted', d.song.artist));
}

/** Live microphone check: the note you sing and a level meter. */
function micCheck(api: Api) {
  const note = h('div.kp-note', '–');
  const level = h('div.kp-level-fill');
  const el = h(
    'div.panel.kp-check',
    h('div.muted', api.t('karaoke.player.micCheck')),
    note,
    h('div.kp-level', level),
  );
  const off = mic.listen((f) => {
    level.style.width = `${Math.min(100, f.rms * 600)}%`;
    if (f.midi != null) note.textContent = noteName(f.midi);
  });
  return { el, destroy: off };
}

function ready(root: HTMLElement, d: V<'ready'>, api: Api) {
  const { t, vibrate, emojiImg } = api;
  if (d.role === 'wait') {
    const names = d.singers.map((s) => api.player(s.pid).name).join(' & ');
    root.append(
      h(
        'div.p-center',
        h(
          'div.kp-faces',
          d.singers.map((s) => api.faceEl(api.player(s.pid), 56)),
        ),
        h('div.qp-big', t('karaoke.player.waitFor', { names })),
        songLine(d),
        d.sitOut ? h('div.panel.kp-sitout', t('karaoke.player.sitOut')) : null,
      ),
    );
    return {};
  }
  const partner = d.singers.find((s) => s.pid !== api.me()?.id);
  const body = h('div.p-center.kp-ready');
  root.append(body);
  let check: { el: HTMLElement; destroy: () => void } | null = null;
  const send = (withMic: boolean) => {
    vibrate(20);
    api.send({ a: 'ready', mic: withMic });
  };
  const draw = (x: V<'ready'>) => {
    if (x.role !== 'singer') return;
    // 📳 your turn to sing
    api.attention(x.ready ? null : { key: `${x.key}:sing`, turn: true });
    check?.destroy();
    check = null;
    append(clear(body), [
      emojiImg('🎤', 64),
      h('div.qp-big', t('karaoke.player.yourTurn')),
      songLine(x),
      x.mode === 'duet' && partner
        ? h('div.chip', t('karaoke.player.duetWith', { name: api.player(partner.pid).name }))
        : null,
      x.mode !== 'stage'
        ? h(`div.chip.kp-part.part${x.part}`, t('karaoke.player.yourPart', { n: x.part + 1 }))
        : null,
    ]);
    if (x.ready) {
      body.append(h('div.big.blink', t('karaoke.player.ready')));
      if (mic.status === 'on') {
        check = micCheck(api);
        body.append(check.el);
      }
      return;
    }
    if (!x.usesMic) {
      body.append(
        h('button.btn.green.big.block', { onclick: () => send(false) }, t('karaoke.player.letsGo')),
      );
      return;
    }
    const status = mic.check();
    const err = h('div.kp-err');
    if (status === 'insecure') err.textContent = t('karaoke.player.micInsecure');
    const on = h(
      'button.btn.green.big.block',
      {
        onclick: async () => {
          on.disabled = true;
          const s = await mic.start();
          if (s === 'on') send(true);
          else {
            on.disabled = false;
            err.textContent = t(
              s === 'insecure' ? 'karaoke.player.micInsecure' : 'karaoke.player.micDenied',
            );
          }
        },
      },
      emojiImg('🎤', 22),
      t('karaoke.player.micOn'),
    );
    if (status !== 'insecure' && status !== 'unsupported') body.append(on);
    body.append(
      err,
      h('button.btn.ghost.block', { onclick: () => send(false) }, t('karaoke.player.noMic')),
    );
  };
  draw(d);
  return { update: draw, destroy: () => check?.destroy() };
}

/** Keeps the screen on while singing (where supported). */
function wakeLock(): () => void {
  let lock: { release(): Promise<void> } | null = null;
  const nav = navigator as Navigator & {
    wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> };
  };
  nav.wakeLock
    ?.request('screen')
    .then((l) => {
      lock = l;
    })
    .catch(() => {});
  return () => {
    lock?.release().catch(() => {});
  };
}

function sing(root: HTMLElement, d: V<'sing'>, api: Api) {
  const { t } = api;
  if (d.role === 'listen') {
    root.append(
      h(
        'div.p-center',
        h(
          'div.kp-faces',
          d.singers.map((s) => api.faceEl(api.player(s.pid), 64)),
        ),
        songLine(d),
        h(
          'div.big',
          t(d.judge === 'pitch' ? 'karaoke.player.listenPitch' : 'karaoke.player.listen'),
        ),
      ),
    );
    return {};
  }
  const me = d;
  const release = wakeLock();
  const color = PART_COLORS[me.part] || PART_COLORS[0];
  const highway = new Highway([me.lines], {
    lanes: [0],
    colors: [color],
    tol: TOL[me.difficulty],
    past: 1200,
    ahead: 3000,
    cls: 'kp-canvas',
  });
  const trail: Trail = { part: 0, color: '#ffffff', frames: [] };
  const lyrics = new Lyrics(me.lines, 'kl.kp-lyrics');
  const hint = h('div.kp-hint');
  const pop = h('div.k-pop');
  const score = h('div.kp-score', me.mic ? '0' : t('karaoke.player.noMicHint'));
  root.append(
    h(
      'div.kp-sing',
      h('div.kp-top', songLine(d), score),
      h('div.kp-stage', highway.canvas, hint, pop),
      lyrics.el,
    ),
  );
  const notes: KNote[] = me.lines.flatMap((l) => l.n);
  const songMs = (serverTime: number) => me.song.from + (serverTime - me.startAt);
  // pitch frames → server every 100 ms
  let queue: number[] = [];
  let lastT = -Infinity;
  const off = me.mic
    ? mic.listen((f: MicFrame) => {
        const t0 = Math.round(songMs(serverNow() - (performance.now() - f.at)));
        if (t0 <= lastT || t0 < me.song.from || t0 > me.song.to) return;
        lastT = t0;
        const m10 = f.midi != null ? Math.round(f.midi * 10) : 0;
        queue.push(t0, m10);
        trail.frames.push(t0, m10);
      })
    : () => {};
  const flush = setInterval(() => {
    if (!queue.length) return;
    api.send({ a: 'pitch', f: queue });
    queue = [];
  }, SEND_MS);
  let raf = 0;
  const loop = () => {
    const now = songMs(serverNow());
    highway.render(now, [trail]);
    lyrics.render(now);
    // "höher / tiefer": compare the last sung pitch with the current note
    const n = notes.find(
      (x) => x.t <= now && now < x.t + x.d && x.k !== 'f' && x.k !== 'r' && x.k !== 'R',
    );
    const f = trail.frames;
    const last = f.length ? f[f.length - 1] / 10 : 0;
    if (n && last && now - f[f.length - 2] < 300) {
      const folded = foldToOctave(last, n.p);
      const dist = pitchDistance(last, n.p);
      hint.textContent =
        dist <= TOL[me.difficulty]
          ? '✔'
          : folded < n.p
            ? `▲ ${t('karaoke.player.higher')}`
            : `▼ ${t('karaoke.player.lower')}`;
      hint.className = `kp-hint ${dist <= TOL[me.difficulty] ? 'ok' : 'off'}`;
    } else hint.textContent = '';
    raf = requestAnimationFrame(loop);
  };
  loop();
  return {
    onEvent(e: Ev) {
      if (e.e !== 'line') return;
      score.textContent = api.fmt(e.score);
      pop.textContent = t(`karaoke.rating.${e.rating}`);
      pop.className = `k-pop ${e.rating}`;
      void pop.offsetWidth;
      pop.classList.add('show');
      if (e.rating === 'perfect') api.vibrate([20, 40, 20]);
    },
    destroy() {
      off();
      clearInterval(flush);
      if (queue.length) api.send({ a: 'pitch', f: queue });
      cancelAnimationFrame(raf);
      release();
    },
  };
}

function rate(root: HTMLElement, d: V<'rate'>, api: Api) {
  const { t, vibrate } = api;
  const bar = timerBar();
  if (d.role === 'wait') {
    const singing = d.singers.some((s) => s.pid === api.me()?.id);
    root.append(
      h(
        'div.p-center',
        songLine(d),
        h('div.big.blink', t(singing ? 'karaoke.player.rateWait' : 'common.wait')),
        bar.el,
      ),
    );
    bar.set(d.endsAt);
    return { destroy: () => bar.stop() };
  }
  // the audience shares one view, so the own vote is remembered here
  let mine: number | null = d.stars;
  const row = h('div.kp-stars');
  const msg = h('div.muted');
  root.append(
    h(
      'div.p-center.kp-rate',
      h(
        'div.kp-faces',
        d.singers.map((s) => api.faceEl(api.player(s.pid), 56)),
      ),
      songLine(d),
      h('div.qp-big', t('karaoke.player.rate')),
      row,
      msg,
      d.weight > 1 ? h('div.chip', t('karaoke.player.sitOut')) : null,
      bar.el,
    ),
  );
  const draw = (x: V<'rate'>) => {
    if (x.role === 'rater' && x.stars != null) mine = x.stars;
    clear(row);
    for (let n = 1; n <= 5; n++) {
      row.append(
        h(
          `button.kp-star${mine != null && n <= mine ? '.on' : ''}`,
          {
            onclick: () => {
              vibrate(15);
              mine = n;
              api.send({ a: 'rate', stars: n });
              draw(x);
            },
          },
          '★',
        ),
      );
    }
    msg.textContent = mine != null ? t('karaoke.player.rated', { n: mine }) : '';
    api.attention(mine == null ? { key: x.key, endsAt: x.endsAt } : null);
    bar.set(x.endsAt);
  };
  draw(d);
  return { update: draw, destroy: () => bar.stop() };
}

function result(root: HTMLElement, d: V<'result'>, api: Api) {
  const { t } = api;
  root.append(
    h(
      'div.p-center',
      songLine(d),
      h(
        'div.kp-faces',
        d.results.map((r) =>
          h(
            'div.kp-res',
            api.faceEl(api.player(r.pid), 56),
            r.pitch != null
              ? h('div', api.emojiImg('🎯', 16, 'inline'), ` ${api.fmt(r.pitch)}`)
              : null,
            r.stars != null ? h('div', `★ ${r.stars.toFixed(1).replace('.', ',')}`) : null,
            h('div.kp-res-pts', `+${api.fmt(r.points)}`),
          ),
        ),
      ),
      d.mine != null
        ? h(
            'div.panel',
            h('div.muted', t('karaoke.player.yourPoints')),
            h('div.qp-big', `+${api.fmt(d.mine)}`),
          )
        : null,
    ),
  );
  return {};
}
