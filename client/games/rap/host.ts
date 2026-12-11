import { h, clear } from '/js/common/dom.js';
import {
  useCss,
  screenRouter,
  hostIntro,
  timerBar,
  doneFaces,
  standingsBoard,
} from '/js/common/ui.js';
import type { Child } from '/js/common/dom.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi, BaseApi } from '/js/common/api.js';
import type { Bar, RapHostView, RapTypes } from '/shared/games/rap.js';

type Api = HostApi<RapTypes>;
/** Fire-and-forget events of the game. */
type Ev = GamePart<RapTypes, 'hostEvent'>;
type View = RapHostView;
/** The view data of one screen. */
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/rap/rap.css');

/** TV of "Reimschlacht". */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, words, write, prep, battle, vote, result, scores },
    {
      cls: 'rap',
      onDestroy: () => api.audio.setIntensity(0),
      keepOut: '.rp-lyrics, .rp-col',
    },
  );
}

/** The setup line of a bar, with the opponent's word marked in their colour. */
export function setupEl(api: BaseApi, b: Bar, cls = 'rp-line rp-setup') {
  const by = b.wordBy ? api.player(b.wordBy) : null;
  return h(
    `div.${cls.split(' ').join('.')}`,
    b.pre,
    h('span.rp-word', { style: by ? { '--by': by.color } : {} }, b.word),
    b.post,
  );
}

/** The punchline of a bar (or the stutter when there is none). */
export function punchEl(api: BaseApi, b: Bar, { cls = 'rp-line rp-punch', tag = true } = {}) {
  return h(
    `div.${cls.split(' ').join('.')}${b.punch ? '' : '.stutter'}`,
    b.punch ?? [api.t('rap.stutter'), ' ', api.emojiImg('😶', 28, 'rp-emo')],
    tag && b.rhymes ? h('span.rp-rhyme-tag', api.emojiImg('🎯', 22, 'rp-emo')) : null,
  );
}

function verseEl(api: BaseApi, bars: Bar[]) {
  return h(
    'div.rp-verse',
    bars.flatMap((b) => [setupEl(api, b), punchEl(api, b)]),
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  const rules = [1, 2, 3, 4, 5].map((n) =>
    t(`rap.intro.rule${n}${n === 2 && d.words !== 'opponent' ? 'Self' : ''}`),
  );
  return hostIntro(root, api, {
    game: 'rap',
    endsAt: d.endsAt,
    rules,
    music: 'beatDusty',
    info: t(d.voice ? 'rap.intro.infoVoice' : 'rap.intro.info', { rounds: d.rounds }),
  });
}

function header(api: Api, d: { round: number; rounds: number }, extra: Child = null) {
  return h(
    'div.g-header',
    h('div.chip.round', api.t('common.round', { n: d.round, total: d.rounds })),
    extra,
  );
}

/** Words / punchlines being written: who is done, a timer. */
function waiting(
  root: HTMLElement,
  d: V<'words'> | V<'write'>,
  api: Api,
  icon: string,
  text: string,
) {
  const { audio } = api;
  audio.playMusic('thinking');
  const bar = timerBar({
    label: true,
    onSecond: (s) => {
      if (s <= 5 && s > 0) audio.tick(s <= 3);
    },
  });
  bar.set(d.endsAt);
  const faces = h('div');
  root.append(
    header(api, d),
    h(
      'div.g-center',
      h('div.rp-big-title', api.emojiImg(icon, 16, 'inline')),
      h('div.rp-status.blink', text),
    ),
    bar.el,
    faces,
  );
  const draw = (x: V<'words'> | V<'write'>) =>
    clear(faces).append(doneFaces(api, x.players, new Set(x.done)));
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'done') audio.submit();
    },
    destroy: () => bar.stop(),
  };
}

const words = (root: HTMLElement, d: V<'words'>, api: Api) =>
  waiting(root, d, api, '🎲', api.t(d.words === 'opponent' ? 'rap.words' : 'rap.wordsSelf'));
const write = (root: HTMLElement, d: V<'write'>, api: Api) =>
  waiting(root, d, api, '✍️', api.t('rap.writing'));

function prep(root: HTMLElement, d: V<'prep'>, api: Api) {
  api.audio.fadeOutMusic(1);
  root.append(
    header(api, d),
    h(
      'div.g-center',
      h('div.rp-big-title.rp-pulse', api.emojiImg('🎙️', 16, 'inline')),
      h('div.rp-status.blink', api.t('rap.prep')),
    ),
  );
  return {};
}

function battle(root: HTMLElement, d: V<'battle'>, api: Api) {
  const { t, audio, avatarEl, emojiImg } = api;
  // the beat starts with the battle: bar 1 is now, the lines fall on whole bars
  audio.stopMusic();
  audio.playMusic(d.battle % 2 ? 'beatDusty' : 'beatStreet');
  audio.setIntensity(0);
  let cur = d;
  const fire = [...d.fire];
  const boo = [...d.boo];
  const stage = h('div.rp-stage');
  const lyrics = h('div.panel.rp-lyrics');
  root.append(
    header(api, d, h('div.chip', t('rap.battle', { n: d.battle, total: d.battles }))),
    h('div.rp-topic', d.topic),
    stage,
    lyrics,
  );
  const slots: { counts: HTMLElement; fx: HTMLElement }[] = [];
  const timers: ReturnType<typeof setTimeout>[] = [];
  let raf = 0;

  const drawStage = (x: V<'battle'>) => {
    clear(stage);
    slots.length = 0;
    x.rappers.forEach((pid, r) => {
      if (r) stage.append(h('div.rp-vs', t('rap.vs')));
      const p = api.player(pid);
      const on = x.active === r;
      const pose = x.active < 0 ? 'angry' : on ? 'proud' : 'idle';
      const counts = h('div.rp-counts');
      const fx = h('div.rp-fx');
      stage.append(
        h(
          `div.rp-rapper${on ? '.active' : x.active >= 0 ? '.dim' : ''}`,
          { style: { '--c': p.color } },
          fx,
          h('div.rp-spot'),
          h('div.rp-bob', avatarEl(p, { pose, scale: x.rappers.length > 2 ? 5 : 6 })),
          h('div.rp-name', p.name),
          counts,
        ),
      );
      slots.push({ counts, fx });
      drawCounts(r);
    });
  };
  const drawCounts = (r: number) => {
    const s = slots[r];
    if (s)
      clear(s.counts).append(
        h('span', emojiImg('🔥', 22), String(fire[r])),
        h('span', emojiImg('🍅', 22), String(boo[r])),
      );
  };

  /** The verse on stage: line k appears at its bar, word by word. */
  let lines: { el: HTMLElement; words: HTMLElement[]; start: number; rhyme: boolean }[] = [];
  let callout: HTMLElement | null = null;
  const drawLyrics = (x: V<'battle'>) => {
    clear(lyrics);
    lines = [];
    callout = null;
    if (x.active < 0) {
      lyrics.append(
        h(
          'div.rp-callout.pop-in',
          x.rappers.map((pid, r) => [
            r ? h('span.rp-vs', t('rap.vs')) : null,
            h('span', { style: { color: api.player(pid).color } }, api.player(pid).name),
          ]),
        ),
      );
      return;
    }
    const v = x.verses[x.active];
    const tm = x.timing[x.active];
    const p = api.player(v.pid);
    callout = h(
      'div.rp-callout.pop-in',
      { style: { color: p.color } },
      api.emojiImg('🎤', 16, 'inline'),
      ` ${p.name}`,
    );
    lyrics.append(callout);
    v.bars.forEach((b, k) => {
      for (const [j, el] of [
        [0, setupEl(api, b)],
        [1, punchEl(api, b, { tag: false })],
      ] as const) {
        // split into words (keeping the marked word as one) so they can appear one by one
        const parts: HTMLElement[] = [];
        for (const node of [...el.childNodes]) {
          if (node.nodeType === Node.TEXT_NODE) {
            for (const w of (node.textContent || '').split(/(\s+)/))
              if (w) parts.push(h('span.rp-w', w));
          } else parts.push(node as HTMLElement);
        }
        clear(el).append(...parts);
        for (const w of parts) w.classList.add('rp-hide');
        el.classList.add('rp-hide');
        lyrics.append(el);
        lines.push({
          el,
          words: parts,
          start: tm.at + (k * 2 + j) * tm.lineMs,
          rhyme: j === 1 && b.rhymes,
        });
      }
    });
  };

  const tick = () => {
    const now = api.serverNow();
    const tm = cur.active >= 0 ? cur.timing[cur.active] : null;
    if (tm && callout) callout.classList.toggle('gone', now >= tm.at);
    for (const ln of lines) {
      if (now < ln.start) continue;
      ln.el.classList.remove('rp-hide');
      ln.el.classList.toggle('now', now < ln.start + (tm?.lineMs ?? 0));
      const n = Math.floor(((now - ln.start) / ((tm?.lineMs ?? 1) * 0.75)) * ln.words.length) + 1;
      ln.words.forEach((w, i) => w.classList.toggle('rp-hide', i >= n));
      if (n >= ln.words.length && ln.rhyme && !ln.el.classList.contains('rhymed')) {
        ln.el.classList.add('rhymed');
        ln.el.append(h('span.rp-rhyme.pop-in', t('rap.rhyme')));
        audio.coin();
      }
    }
    raf = requestAnimationFrame(tick);
  };

  const draw = (x: V<'battle'>) => {
    const verseChanged = x.active !== cur.active || !lines.length;
    cur = x;
    x.fire.forEach((n, r) => (fire[r] = Math.max(fire[r], n)));
    x.boo.forEach((n, r) => (boo[r] = Math.max(boo[r], n)));
    drawStage(x);
    if (verseChanged) drawLyrics(x);
  };
  draw(d);
  tick();

  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'react') {
        (e.kind === 'fire' ? fire : boo)[e.to]++;
        drawCounts(e.to);
        const fx = slots[e.to]?.fx;
        if (!fx) return;
        const el = h(
          'span.rp-float',
          { style: { left: `${10 + Math.random() * 70}%` } },
          emojiImg(e.kind === 'fire' ? '🔥' : '🍅', 44),
        );
        fx.append(el);
        timers.push(setTimeout(() => el.remove(), 1800));
        audio.pop();
      }
      if (e.e === 'verse' && e.audio) {
        const bin = atob(e.audio);
        const buf = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
        const at = cur.timing[e.i]?.at ?? api.serverNow();
        timers.push(
          setTimeout(
            () => {
              audio.playVoice(buf.buffer, 0.45);
            },
            Math.max(0, at - api.serverNow()),
          ),
        );
      }
    },
    destroy() {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
    },
  };
}

function vote(root: HTMLElement, d: V<'vote'>, api: Api) {
  const { t, audio, emojiImg, faceEl } = api;
  audio.playMusic(d.battle % 2 ? 'beatDusty' : 'beatStreet');
  const bar = timerBar({ label: true });
  const cols = h('div.rp-cols');
  const foot = h('div.rp-foot');
  root.append(
    header(api, d, h('div.chip', t('rap.battle', { n: d.battle, total: d.battles }))),
    h('div.rp-topic.small', d.topic),
    cols,
    bar.el,
    foot,
  );
  const draw = (x: V<'vote'>) => {
    bar.set(x.endsAt);
    clear(cols).classList.toggle('three', x.options.length > 2);
    x.options.forEach((o, i) => {
      const p = api.player(o.pid);
      cols.append(
        h(
          `div.panel.rp-col.slide-up${o.censored ? '.censored' : ''}`,
          { style: { animationDelay: `${i * 0.15}s`, '--c': p.color } },
          h('div.rp-who', faceEl(p, 40), h('span', p.name)),
          o.censored ? h('div.rp-line.muted', t('rap.censored')) : verseEl(api, o.bars),
          o.censored
            ? null
            : h(
                'button.btn.ghost.small.rp-censor',
                { title: t('rap.censor'), onclick: () => api.game({ a: 'censor', id: o.id }) },
                emojiImg('🚫', 16),
              ),
        ),
      );
    });
    clear(foot).append(
      doneFaces(api, x.voters, new Set(x.done)),
      h(
        'div.muted.rp-count',
        `${t('rap.votes', { n: x.done.length, total: x.voters.length })}${x.audience ? ` · ${t('rap.audienceVotes', { n: x.audience })}` : ''}`,
      ),
    );
  };
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'vote') audio.blip();
    },
    destroy: () => bar.stop(),
  };
}

function result(root: HTMLElement, d: V<'result'>, api: Api) {
  const { t, audio, faceEl, emojiImg, avatarEl } = api;
  audio.fadeOutMusic(1.5);
  const cols = h(`div.rp-cols.results${d.options.length > 2 ? '.three' : ''}`);
  root.append(
    header(api, d, h('div.chip', t('rap.battle', { n: d.battle, total: d.battles }))),
    h('div.rp-topic.small', d.topic),
    cols,
  );
  const timers: ReturnType<typeof setTimeout>[] = [];
  d.options.forEach((o, i) => {
    const p = api.player(o.pid);
    const won = d.winner === o.pid;
    const voters = h('div.rp-voters');
    cols.append(
      h(
        `div.panel.rp-col.pop-in${won ? '.won' : ''}${o.censored ? '.censored' : ''}`,
        { style: { animationDelay: `${i * 0.2}s`, '--c': p.color } },
        h(
          'div.rp-author',
          avatarEl(p, { pose: won ? 'laughing' : o.points ? 'happy' : 'disappointed', scale: 2 }),
          h('span', p.name),
          h(`b${o.points ? '' : '.zero'}`, `+${o.points}`),
        ),
        o.censored ? h('div.rp-line.muted', t('rap.censored')) : verseEl(api, o.bars),
        h(
          'div.rp-badges',
          o.rhymes ? h('span.chip', t('rap.rhymes', { n: o.rhymes })) : null,
          h('span', emojiImg('🔥', 20), String(o.fire)),
          h('span', emojiImg('🍅', 20), String(o.boo)),
        ),
        voters,
        d.sweep === o.pid ? h('div.rp-stamp.pop-in', t('rap.micdrop')) : null,
      ),
    );
    o.voters.forEach((v, k) =>
      timers.push(
        setTimeout(
          () => {
            voters.append(h('span.pop-in', faceEl(api.player(v), 34)));
            audio.blip();
          },
          600 + k * 200,
        ),
      ),
    );
    if (o.audience)
      timers.push(
        setTimeout(
          () => voters.append(h('span.rp-aud', emojiImg('👀', 26), `×${o.audience}`)),
          700 + o.voters.length * 200,
        ),
      );
  });
  if (d.forfeit) root.append(h('div.rp-note', t('rap.forfeit')));
  else if (!d.winner) root.append(h('div.rp-note', t('rap.draw')));
  timers.push(setTimeout(() => (d.sweep ? audio.fanfare() : audio.ding()), 1000));
  return { destroy: () => timers.forEach(clearTimeout) };
}

function scores(root: HTMLElement, d: V<'scores'>, api: Api) {
  root.append(
    standingsBoard(api, d.standings, {
      title: api.t(d.last ? 'common.finalStandings' : 'common.standings'),
    }),
  );
  return {};
}
