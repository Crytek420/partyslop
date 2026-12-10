import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, playerMessage, timerBar } from '/js/common/ui.js';
import { textEntry } from '/js/common/textinput.js';
import { startMicStream, type MicStream } from '/js/common/micstream.js';
import type { GamePart } from '/shared/protocol.js';
import type { PlayerApi } from '/js/common/api.js';
import {
  MAX_BOO,
  MAX_FIRE,
  MIC_RATE,
  type FighterPhone,
  type MutterAudienceView,
  type MutterPlayerView,
  type MutterTypes,
  type VoterPhone,
} from '/shared/games/mutter.js';

type Api = PlayerApi<MutterTypes>;
type Ev = GamePart<MutterTypes, 'playerEvent'>;
type View = MutterPlayerView | MutterAudienceView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/mutter/mutter.css');

/** Phone of "Deine Mutter Battle" (also the audience's). */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, Ev>(
    root,
    api,
    { intro, write, battle, wait, standings },
    { fallback: (r) => playerMessage(r, api.t('mutter.player.wait')) },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t } = api;
  return playerIntro(root, api, {
    game: 'mutter',
    rules: [1, 2, 3, 4].map((n) =>
      t(`mutter.intro.rule${n}`, { bestOf: d.bestOf, wins: Math.floor(d.bestOf / 2) + 1 }),
    ),
  });
}

function write(root: HTMLElement, d: V<'write'>, api: Api) {
  const { t, vibrate } = api;
  const bar = timerBar();
  const count = h('div.mu-count');
  const starters = h('div.mu-starters');
  const list = h('div.mu-mine');
  const entry = textEntry({
    placeholder: t('mutter.player.placeholder'),
    max: d.max,
    multiline: true,
    sendLabel: t('mutter.player.add'),
    vibrate,
    deadline: d.endsAt,
    onSubmit: (text) => api.send({ a: 'write', text }),
  });
  root.append(
    h(
      'div.g-col.mup',
      bar.el,
      count,
      entry.el,
      h(
        'div.mu-starters-head',
        h('div.lbl', t('mutter.player.starters')),
        h(
          'button.btn.ghost.small.mu-shuffle',
          {
            onclick: () => {
              vibrate(8);
              api.send({ a: 'shuffle' });
            },
          },
          api.emojiImg('🔀', 16, 'inline'),
          ' ',
          t('mutter.player.shuffle'),
        ),
      ),
      starters,
      list,
    ),
  );
  const draw = (x: V<'write'>) => {
    bar.set(x.endsAt);
    entry.setDeadline(x.endsAt);
    api.attention(x.jokes.length < x.target ? { key: x.key, endsAt: x.endsAt } : null);
    count.textContent = t('mutter.player.count', { n: x.jokes.length, target: x.target });
    count.classList.toggle('ok', x.jokes.length >= x.target);
    clear(starters).append(
      ...x.starters.map((s) =>
        h(
          'button.chip.mu-starter',
          {
            onclick: () => {
              entry.set(`${s} `);
              entry.focus();
            },
          },
          s,
        ),
      ),
    );
    clear(list).append(
      ...[...x.jokes]
        .reverse()
        .map((j) =>
          h(
            'div.card.mu-joke-item',
            h('span', j.text),
            h(
              'button.btn.ghost.small',
              { onclick: () => api.send({ a: 'remove', id: j.id }) },
              '✕',
            ),
          ),
        ),
    );
  };
  draw(d);
  entry.focus();
  return { update: draw, destroy: () => bar.stop() };
}

/** 🔥 up to three times, 🍅 once – per joke. */
function reactPad(api: Api, box: HTMLElement, turnN: number, endsAt: number) {
  const { emojiImg, vibrate } = api;
  let fire = 0;
  let boo = 0;
  const btn = (kind: 'fire' | 'boo') =>
    h(
      `button.btn.mu-react.${kind}`,
      {
        onclick: (e: Event) => {
          if (kind === 'fire' ? fire >= MAX_FIRE : boo >= MAX_BOO) return;
          if (kind === 'fire') fire++;
          else boo++;
          vibrate(10);
          api.send({ a: 'react', kind });
          const b = e.currentTarget as HTMLElement;
          b.classList.remove('hit');
          void b.offsetWidth;
          b.classList.add('hit');
          draw();
        },
      },
      emojiImg(kind === 'fire' ? '🔥' : '🍅', 72),
      h('span.mu-left'),
    );
  const f = btn('fire');
  const b = btn('boo');
  const bar = timerBar();
  bar.set(endsAt);
  const draw = () => {
    f.querySelector('.mu-left')!.textContent = `${fire}/${MAX_FIRE}`;
    b.querySelector('.mu-left')!.textContent = `${boo}/${MAX_BOO}`;
    f.toggleAttribute('disabled', fire >= MAX_FIRE);
    b.toggleAttribute('disabled', boo >= MAX_BOO);
  };
  draw();
  box.append(bar.el, h('div.mu-reacts', f, b));
  return {
    turnN,
    set(x: { fire: number; boo: number }) {
      fire = Math.max(fire, x.fire);
      boo = Math.max(boo, x.boo);
      draw();
    },
    stop: () => bar.stop(),
  };
}

function battle(root: HTMLElement, d: V<'battle'>, api: Api) {
  const { t, vibrate, emojiImg, faceEl } = api;
  const box = h('div.p-center.mup');
  root.append(box);
  let pad: ReturnType<typeof reactPad> | null = null;
  let mic: MicStream | null = null;
  let micFor = -1;
  let shown = '';
  let countdown: ReturnType<typeof setInterval> | undefined;
  const stopMic = () => {
    mic?.stop();
    mic = null;
  };

  const voterView = (x: V<'battle'> & VoterPhone) => {
    const sig = `v${x.turnN}${x.voteOpen}`;
    if (sig === shown) return;
    shown = sig;
    pad?.stop();
    pad = null;
    clear(box);
    const a = api.player(x.a);
    const b = api.player(x.b);
    box.append(
      h(
        'div.mu-vsline',
        faceEl(a, 36),
        h('span', t('mutter.player.vs', { a: a.name, b: b.name })),
        faceEl(b, 36),
      ),
    );
    if (x.voteOpen && x.attacker) {
      box.append(h('div.big', t('mutter.player.rate', { name: api.player(x.attacker).name })));
      pad = reactPad(api, box, x.turnN, x.endsAt);
      api.attention({ key: `${x.key}-${x.turnN}`, endsAt: x.endsAt });
    } else box.append(h('div.muted.blink', t('mutter.player.react')));
  };

  const fighterView = (x: V<'battle'> & FighterPhone) => {
    const opp = api.player(x.opponent);
    const sig = `f${x.turnN}${x.state}${x.myTurn}${x.canVote}${x.state === 'freestyle' && x.myTurn ? x.text : ''}`;
    if (sig === shown) return;
    const sameFreestyle = shown.startsWith(`f${x.turnN}freestyle`) && x.state === 'freestyle';
    shown = sig;
    if (x.state !== 'freestyle' || !x.myTurn) stopMic();
    clearInterval(countdown);
    if (!sameFreestyle) {
      pad?.stop();
      pad = null;
      clear(box);
    }
    if (x.myTurn && x.state === 'pick') {
      vibrate([40, 30, 40]);
      api.attention({ key: `${x.key}-${x.turnN}`, endsAt: x.endsAt, turn: true });
      const bar = timerBar();
      bar.set(x.endsAt);
      box.append(
        bar.el,
        h('div.big', t('mutter.player.yourTurn')),
        h(
          'div.mu-picks',
          x.jokes.map((j) =>
            h(
              'button.card.choice.mu-pick',
              { onclick: () => api.send({ a: 'pick', id: j.id }) },
              j.text,
            ),
          ),
        ),
        h(
          'button.btn.mu-free',
          { onclick: () => api.send({ a: 'freestyle' }) },
          emojiImg('🎤', 24),
          ' ',
          t('mutter.player.freestyle'),
        ),
      );
      return;
    }
    if (x.myTurn && x.state === 'countdown') {
      vibrate([80, 40, 80]);
      const num = h('div.mu-countdown');
      const tickDown = () => {
        num.textContent = t('mutter.player.forced', {
          n: Math.max(0, Math.ceil((x.endsAt - api.serverNow()) / 1000)),
        });
      };
      tickDown();
      countdown = setInterval(tickDown, 200);
      box.append(
        num,
        h(
          'button.btn.mu-free',
          { onclick: () => api.send({ a: 'freestyle' }) },
          emojiImg('🎤', 24),
          ' ',
          t('mutter.player.freestyle'),
        ),
      );
      return;
    }
    if (x.myTurn && x.state === 'freestyle') {
      if (!sameFreestyle) {
        const note = h('div.muted');
        const live = h('div.mu-live');
        box.append(
          h('div.mu-mic.pulse', emojiImg('🎤', 72)),
          h('div.big', t(x.transcribe ? 'mutter.player.speak' : 'mutter.player.speakNoMic')),
          live,
          note,
          h(
            'button.btn.yellow.mu-stop',
            {
              onclick: () => {
                stopMic();
                api.send({ a: 'stop' });
              },
            },
            t('mutter.player.stop'),
          ),
        );
        // the tap on "Freestyle" was the user gesture – the mic may start now
        if (x.transcribe && micFor !== x.turnN) {
          micFor = x.turnN;
          startMicStream(MIC_RATE, (pcm) => api.send({ a: 'mic', pcm })).then((m) => {
            if (shown.startsWith(`f${x.turnN}freestyle`)) mic = m;
            else m.stop();
            if (m.status !== 'on') note.textContent = t('mutter.player.micDenied');
          });
        }
      }
      const live = box.querySelector('.mu-live');
      if (live) live.textContent = x.text || '';
      return;
    }
    if (x.myTurn) {
      box.append(h('div.mu-mic', emojiImg('🔥', 72)), h('div.big', t('mutter.player.delivering')));
      return;
    }
    if (x.canVote) {
      box.append(h('div.big', t('mutter.player.rate', { name: opp.name })));
      pad = reactPad(api, box, x.turnN, x.endsAt);
      return;
    }
    box.append(
      faceEl(opp, 64),
      h('div.big.blink', t('mutter.player.opponent', { name: opp.name })),
    );
  };

  const draw = (x: V<'battle'>) => {
    if (x.role === 'voter') voterView(x);
    else fighterView(x);
  };
  draw(d);
  return {
    update: draw,
    onEvent(e: Ev) {
      if (e.e === 'reacted' && pad?.turnN === e.n) pad.set(e);
    },
    destroy() {
      stopMic();
      clearInterval(countdown);
      pad?.stop();
    },
  };
}

function wait(root: HTMLElement, d: V<'wait'>, api: Api) {
  const { t } = api;
  if ('out' in d && d.out)
    return playerMessage(root, t('mutter.player.out'), { icon: '👀', blink: false });
  if (!d.next) return playerMessage(root, t('mutter.player.wait'));
  const a = api.player(d.next.a);
  const b = api.player(d.next.b);
  root.append(
    h(
      'div.p-center',
      h('div.mu-vsline', api.faceEl(a, 48), h('span', 'VS'), api.faceEl(b, 48)),
      h('div.big', t('mutter.player.next', { a: a.name, b: b.name })),
    ),
  );
  return {};
}

function standings(root: HTMLElement, d: V<'standings'>, api: Api) {
  if (d.rank == null) return playerMessage(root, api.t('mutter.player.wait'));
  return playerMessage(
    root,
    api.t('mutter.player.rank', { rank: d.rank, n: d.players, score: d.score ?? 0 }),
    { blink: false },
  );
}
