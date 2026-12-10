import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar, standingsBoard } from '/js/common/ui.js';
import type { GamePart } from '/shared/protocol.js';
import type { HostApi } from '/js/common/api.js';
import type { Pose } from '/shared/items.js';
import type {
  Fighter,
  JokeHighlight,
  MutterHostView,
  MutterTypes,
  Roast,
  Turn,
} from '/shared/games/mutter.js';

type Api = HostApi<MutterTypes>;
type Ev = GamePart<MutterTypes, 'hostEvent'>;
type View = MutterHostView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/mutter/mutter.css');

/** TV of "Deine Mutter Battle". */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, write, matchup, battle, matchResult, standings, bracket, summary },
    { cls: 'mutter', onDestroy: () => api.audio.setIntensity(0) },
  );
}

const decode = (b64: string) => {
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
};

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  return hostIntro(root, api, {
    game: 'mutter',
    endsAt: d.endsAt,
    music: 'beatStreet',
    rules: [1, 2, 3, 4].map((n) =>
      t(`mutter.intro.rule${n}`, { bestOf: d.bestOf, wins: Math.floor(d.bestOf / 2) + 1 }),
    ),
    info: h('span.chip', t(`mutter.mode.${d.mode}`)),
  });
}

function write(root: HTMLElement, d: V<'write'>, api: Api) {
  const { t, audio, faceEl, emojiImg } = api;
  audio.playMusic('thinking');
  const bar = timerBar({ label: true, onSecond: (s) => s <= 5 && s > 0 && audio.tick(s <= 3) });
  const faces = h('div.mu-writers');
  root.append(
    h(
      'div.g-center',
      h(
        'div.mu-title',
        emojiImg('✍️', 16, 'inline'),
        ' ',
        t(d.topUp ? 'mutter.write.topUp' : 'mutter.write.title'),
      ),
      h('div.mu-status.blink', t('mutter.write.hint')),
    ),
    bar.el,
    faces,
  );
  const draw = (x: V<'write'>) => {
    bar.set(x.endsAt);
    clear(faces).append(
      ...x.players.map((pid) =>
        h(
          'div.mu-writer',
          faceEl(api.player(pid), 56),
          h('b', t('mutter.write.jokes', { n: x.counts[pid] || 0 })),
        ),
      ),
    );
  };
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'written') audio.submit();
    },
    destroy: () => bar.stop(),
  };
}

function stageChip(api: Api, d: { stage: { kind: string; match: number; matches: number } }) {
  const { t } = api;
  return h(
    'div.chip',
    `${t(`mutter.stage.${d.stage.kind}`)} · ${d.stage.match}/${d.stage.matches}`,
  );
}

function matchup(root: HTMLElement, d: V<'matchup'>, api: Api) {
  const { audio, avatarEl, t } = api;
  audio.stopMusic();
  audio.drumroll(1.2);
  const side = (f: Fighter, cls: string) => {
    const p = api.player(f.pid);
    return h(
      `div.mu-mu-side.${cls}`,
      { style: { '--c': p.color } },
      h('div.mu-face', avatarEl(p, { pose: 'angry', scale: 7 })),
      h('div.mu-name', p.name),
      h('div.mu-score', api.emojiImg('🔥', 24), String(f.score)),
    );
  };
  root.append(
    h(
      'div.g-header',
      stageChip(api, d),
      h('div.chip', t('mutter.settings.bestOfN', { n: d.bestOf })),
    ),
    h('div.mu-matchup', side(d.a, 'left'), h('div.mu-vs.slam', 'VS'), side(d.b, 'right')),
  );
  const timer = setTimeout(() => audio.buzzer(), 1200);
  return { destroy: () => clearTimeout(timer) };
}

/** Round pips of a fighter (best of X: rounds needed to win). */
const pips = (won: number, bestOf: number) => {
  const need = Math.floor(bestOf / 2) + 1;
  return h(
    'div.mu-pips',
    Array.from({ length: need }, (_, i) => h(`span${i < won ? '.on' : ''}`)),
  );
};

/** One side of the arena: effects, avatar, name, rounds, score. */
interface Side {
  pid: string;
  el: HTMLElement;
  body: HTMLElement;
  fx: HTMLElement;
  /** over the avatar: sunglasses */
  over: HTMLElement;
  info: HTMLElement;
  pose: Pose;
}

function battle(root: HTMLElement, d: V<'battle'>, api: Api) {
  const { t, audio, avatarEl, emojiImg } = api;
  audio.playMusic('beatStreet');
  audio.setIntensity(0.3);
  const header = h('div.g-header');
  const arena = h('div.mu-arena');
  const stage = h('div.mu-stage');
  const bubble = h('div.panel.mu-bubble');
  const status = h('div.mu-turn-status');
  const bar = timerBar({ label: true });
  const counts = h('div.mu-counts');
  root.append(header, arena, h('div.mu-mid', status, bubble, counts), bar.el);
  arena.append(stage);
  const timers: ReturnType<typeof setTimeout>[] = [];
  const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));

  const sides: Record<string, Side> = {};
  const makeSide = (f: Fighter, cls: 'left' | 'right') => {
    const p = api.player(f.pid);
    const fx = h('div.mu-fx');
    const body = h('div.mu-body');
    const over = h('div.mu-over');
    const info = h('div.mu-info');
    const el = h(
      `div.mu-fighter.${cls}`,
      { style: { '--c': p.color } },
      h('div.mu-wrap', fx, body, over),
      h('div.mu-name', p.name),
      info,
    );
    sides[f.pid] = { pid: f.pid, el, body, fx, over, info, pose: 'idle' };
    return el;
  };
  stage.append(makeSide(d.a, 'left'), h('div.mu-vs', 'VS'), makeSide(d.b, 'right'));

  const setPose = (s: Side, pose: Pose) => {
    if (s.pose === pose && s.body.firstChild) return;
    s.pose = pose;
    clear(s.body).append(avatarEl(api.player(s.pid), { pose, scale: 7, react: false }));
  };
  /** fighter states: 'cool1..3' for the attacker, 'roast1..3' for the target, 'flop' / 'laugh' */
  const setFx = (s: Side, state: string | null) => {
    s.el.className = s.el.className.replace(/\bfx-\S+/g, '').trim();
    clear(s.fx);
    clear(s.over);
    if (!state) return;
    s.el.classList.add(`fx-${state}`);
    if (state.startsWith('cool')) s.over.append(h('div.mu-shades', h('i'), h('i')));
    if (state === 'cool2' || state === 'cool3') s.fx.append(h('div.mu-flames'));
    if (state === 'cool3') s.fx.append(h('div.mu-aura'), h('div.mu-aura.two'));
    if (state === 'roast3') {
      s.fx.append(h('div.mu-boom', emojiImg('💥', 140)));
      later(900, () => s.fx.append(h('div.mu-skeleton', emojiImg('💀', 110))));
      later(2000, () => s.fx.append(h('div.mu-ash')));
    }
  };

  let cur = d;
  let turnN = -1;
  let words: HTMLElement[] = [];
  let raf = 0;
  let fire = 0;
  let boo = 0;

  const drawCounts = () =>
    clear(counts).append(
      h('span', emojiImg('🔥', 28), String(fire)),
      h('span', emojiImg('🍅', 28), String(boo)),
    );

  const drawInfo = (x: V<'battle'>) => {
    for (const f of [x.a, x.b]) {
      const s = sides[f.pid];
      clear(s.info).append(
        pips(f.rounds, x.bestOf),
        h('div.mu-stat', emojiImg('🔥', 20), String(f.score)),
        h('div.mu-left.muted', t('mutter.battle.left', { n: f.left })),
      );
      if (f.streak >= 2)
        s.info.append(h('div.mu-hype.pop-in', t('mutter.battle.hype', { n: f.streak })));
    }
  };

  const drawHeader = (x: V<'battle'>) =>
    clear(header).append(
      stageChip(api, x),
      x.suddenDeath
        ? h('div.chip.mu-sd.blink', t('mutter.battle.suddenDeath'))
        : h('div.chip', t('mutter.battle.round', { n: x.round, total: x.bestOf })),
    );

  /** The joke in the bubble, split into words that pop in. */
  const drawText = (tn: Turn) => {
    clear(bubble);
    const p = api.player(tn.pid);
    bubble.style.setProperty('--c', p.color);
    bubble.classList.toggle('right', tn.pid === cur.b.pid);
    if (tn.state === 'pick') {
      bubble.append(h('div.mu-wait.blink', t('mutter.battle.picking', { name: p.name })));
      words = [];
      return;
    }
    if (tn.state === 'countdown') {
      bubble.append(h('div.mu-wait.blink', t('mutter.battle.countdown', { name: p.name })));
      words = [];
      return;
    }
    if (tn.freestyle) {
      bubble.append(
        h('div.mu-tag', emojiImg('🎤', 16, 'inline'), ' ', t('mutter.battle.freestyle')),
      );
      bubble.append(
        h(
          `div.mu-joke${tn.text ? '' : '.muted'}`,
          tn.text ??
            (tn.state === 'freestyle' ? t('mutter.battle.listening') : t('mutter.battle.noText')),
        ),
      );
      words = [];
      return;
    }
    const line = h('div.mu-joke');
    words = (tn.text || '').split(/\s+/).map((w) => h('span.mu-w.hide', `${w} `));
    line.append(...words);
    bubble.append(line);
  };

  const tick = () => {
    const tn = cur.turn;
    if (tn && words.length && tn.readMs) {
      const k = ((api.serverNow() - tn.deliverAt) / tn.readMs) * words.length;
      words.forEach((w, i) => {
        const show = i < k || tn.state !== 'deliver';
        if (show && w.classList.contains('hide')) {
          w.classList.remove('hide');
          w.classList.add('pop');
        }
      });
    }
    raf = requestAnimationFrame(tick);
  };

  /** After the vote: the roast plays out on both avatars. */
  const roast = (tn: Turn) => {
    const atk = sides[tn.pid];
    const tgt = sides[tn.target];
    const r = tn.roast as Roast;
    if (r === -1) {
      setPose(atk, 'sad');
      setPose(tgt, 'laughing');
      setFx(atk, 'flop');
      audio.sad();
    } else if (r === 0) {
      setPose(atk, 'thinking');
      setPose(tgt, 'idle');
    } else {
      setPose(atk, 'proud');
      setFx(atk, `cool${r}`);
      setPose(tgt, r === 1 ? 'angry' : 'sad');
      setFx(tgt, `roast${r}`);
      if (r === 3) audio.fanfare();
      else audio.ding();
    }
    const label = r === -1 ? 'flop' : r ? `roast${r}` : null;
    if (label) bubble.append(h(`div.mu-stamp.pop-in.r${r}`, t(`mutter.battle.${label}`)));
    if (tn.judged)
      bubble.append(
        h('div.chip.mu-judge', emojiImg('🤖', 16, 'inline'), ' ', t('mutter.battle.judged')),
      );
  };

  const draw = (x: V<'battle'>) => {
    cur = x;
    drawHeader(x);
    drawInfo(x);
    const tn = x.turn;
    if (!tn) {
      bar.set(0);
      return;
    }
    if (tn.n !== turnN) {
      turnN = tn.n;
      fire = tn.fire;
      boo = tn.boo;
      for (const s of Object.values(sides)) {
        setFx(s, null);
        setPose(s, s.pid === tn.pid ? 'thinking' : 'idle');
      }
    }
    fire = Math.max(fire, tn.fire);
    boo = Math.max(boo, tn.boo);
    drawCounts();
    bar.set(tn.state === 'done' ? 0 : tn.endsAt);
    status.textContent = tn.state === 'vote' ? t('mutter.battle.vote') : '';
    status.classList.toggle('blink', tn.state === 'vote');
    if (tn.state === 'done') {
      if (!bubble.querySelector('.mu-stamp')) {
        if (!bubble.querySelector('.mu-joke')) drawText(tn);
        roast(tn);
      }
      return;
    }
    if (tn.state === 'deliver' || tn.state === 'freestyle') setPose(sides[tn.pid], 'proud');
    drawText(tn);
  };
  draw(d);
  for (const s of Object.values(sides)) if (!s.body.firstChild) setPose(s, 'idle');
  tick();

  /** a 🔥 rises from the attacker, a 🍅 flies at them and splats */
  const throwAt = (kind: 'fire' | 'boo') => {
    const tn = cur.turn;
    if (!tn) return;
    const s = sides[tn.pid];
    const el = h(
      kind === 'fire' ? 'span.mu-float' : 'span.mu-tomato',
      { style: { left: `${20 + Math.random() * 60}%` } },
      emojiImg(kind === 'fire' ? '🔥' : '🍅', 48),
    );
    s.fx.append(el);
    later(1600, () => el.remove());
  };

  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'react' && cur.turn?.n === e.n) {
        if (e.kind === 'fire') fire++;
        else boo++;
        drawCounts();
        throwAt(e.kind);
        audio.pop();
      } else if (e.e === 'read' && cur.turn?.n === e.n) {
        const tn = cur.turn;
        later(Math.max(0, tn.deliverAt - api.serverNow()), () =>
          audio.playVoice(decode(e.audio), 0.3),
        );
      } else if (e.e === 'round') {
        if (e.winner) {
          const p = api.player(e.winner);
          status.textContent = e.hype
            ? `${t('mutter.battle.won', { name: p.name })} · ${t('mutter.battle.hype', { n: e.streak })}`
            : t('mutter.battle.won', { name: p.name });
          audio.setIntensity(Math.min(1, 0.3 + e.streak * 0.15));
          if (e.hype) audio.coin();
        } else status.textContent = t('mutter.battle.tie');
      }
    },
    destroy() {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      bar.stop();
    },
  };
}

function matchResult(root: HTMLElement, d: V<'matchResult'>, api: Api) {
  const { t, audio, avatarEl, crownEl } = api;
  audio.fadeOutMusic(1);
  audio.fanfare();
  const w = api.player(d.winner);
  const l = api.player(d.loser);
  const wf = d.a.pid === d.winner ? d.a : d.b;
  const lf = d.a.pid === d.winner ? d.b : d.a;
  root.append(
    h('div.g-header', stageChip(api, d)),
    h(
      'div.mu-result',
      h(
        'div.mu-res-side.won',
        { style: { '--c': w.color } },
        h('div.mu-crown', crownEl()),
        avatarEl(w, { pose: 'laughing', scale: 8 }),
        h('div.mu-name', w.name),
      ),
      h(
        'div.mu-res-mid',
        h('div.mu-title', t('mutter.result.winner', { name: w.name })),
        h('div.mu-rounds', t('mutter.result.rounds', { a: wf.rounds, b: lf.rounds })),
      ),
      h(
        'div.mu-res-side.lost',
        { style: { '--c': l.color } },
        avatarEl(l, { pose: 'sad', scale: 6 }),
        h('div.mu-name', l.name),
      ),
    ),
  );
  return {};
}

function standings(root: HTMLElement, d: V<'standings'>, api: Api) {
  const { t } = api;
  root.append(standingsBoard(api, d.standings, { title: t(`mutter.standings.${d.title}`) }));
  if (d.title === 'qualifier' && d.last)
    root.append(h('div.mu-note', t('mutter.standings.advance')));
  return {};
}

function bracket(root: HTMLElement, d: V<'bracket'>, api: Api) {
  const { t, faceEl, audio } = api;
  audio.playMusic('thinking');
  const slot = (pid: string | null, won: boolean, lost: boolean) => {
    if (!pid) return h('div.mu-slot.empty', '?');
    const p = api.player(pid);
    return h(
      `div.mu-slot${won ? '.won' : ''}${lost ? '.lost' : ''}`,
      { style: { '--c': p.color } },
      faceEl(p, 32),
      h('span', p.name),
    );
  };
  const final = d.stages[d.stages.length - 1]?.matches[0];
  root.append(h('div.mu-title', t('mutter.bracket.title')));
  root.append(
    h(
      'div.mu-bracket',
      d.stages.map((s) =>
        h(
          'div.mu-col',
          h('div.lbl', t(`mutter.stage.${s.kind}`)),
          s.matches.map((m) =>
            h(
              'div.panel.mu-match',
              slot(m.a, !!m.winner && m.winner === m.a, !!m.winner && m.winner !== m.a),
              slot(m.b, !!m.winner && m.winner === m.b, !!m.winner && m.winner !== m.b),
            ),
          ),
        ),
      ),
    ),
  );
  if (final?.winner)
    root.append(
      h(
        'div.mu-champ.pop-in',
        t('mutter.bracket.champion', { name: api.player(final.winner).name }),
      ),
    );
  return {};
}

function summary(root: HTMLElement, d: V<'summary'>, api: Api) {
  const { t, faceEl, emojiImg, audio } = api;
  audio.playMusic('thinking');
  const card = (label: string, x: JokeHighlight | null, cls: string) => {
    if (!x) return null;
    const p = api.player(x.pid);
    return h(
      `div.panel.mu-hl.${cls}.slide-up`,
      { style: { '--c': p.color } },
      h('div.lbl', label),
      h('div.mu-joke', x.text ?? t('mutter.battle.noText')),
      h(
        'div.mu-by',
        faceEl(p, 32),
        h('span', p.name),
        h('b', `${x.net > 0 ? '+' : ''}${x.net}`),
        emojiImg('🔥', 20),
      ),
    );
  };
  root.append(
    h('div.mu-title', t('mutter.summary.title')),
    h(
      'div.mu-hls',
      card(t('mutter.summary.best'), d.best, 'best'),
      card(t('mutter.summary.worst'), d.worst, 'worst'),
    ),
  );
  return {};
}
