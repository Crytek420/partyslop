import { h, clear, append } from '/js/common/dom.js';
import { useCss, screenRouter, hostIntro, timerBar } from '/js/common/ui.js';
import { BowlingStage, type Bowler } from './scene.js';
import {
  type BowlingCard,
  type BowlingHostEvent,
  type BowlingHostView,
  type BowlingTurn,
  type BowlingTypes,
  type RollResult,
} from '/shared/games/bowling.js';
import type { HostApi } from '/js/common/api.js';
import type { PublicProfile } from '/shared/protocol.js';
import type { Pose } from '/shared/items.js';

type Api = HostApi<BowlingTypes>;
type View = BowlingHostView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/bowling/bowling.css');

/** TV of Bowling: a PixiJS bowling alley with a scoreboard TV at the ceiling. */
export function mount(root: HTMLElement, api: Api) {
  return screenRouter<View, Api, BowlingHostEvent>(
    root,
    api,
    { intro, lane },
    { cls: 'bowling', reactions: false },
  );
}

function intro(root: HTMLElement, d: V<'intro'>, api: Api) {
  const { t, faceEl } = api;
  const r = hostIntro(root, api, {
    game: 'bowling',
    endsAt: d.endsAt,
    rules: [1, 2, 3, 4, 5, 6].map((n) => t(`bowling.intro.rule${n}`)),
    info: t('bowling.intro.frames', { n: d.frames }),
  });
  root.querySelector('.g-intro .rules')?.after(
    h(
      'div.bw-order',
      h('span.muted', t('bowling.intro.order')),
      d.order.map((pid, i) =>
        h(
          'span.chip.slide-up',
          { style: { animationDelay: `${0.3 + i * 0.15}s` } },
          `${i + 1}.`,
          faceEl(api.player(pid), 28),
          api.player(pid).name,
        ),
      ),
    ),
  );
  return r;
}

/** The pin triangle (head pin at the bottom, as seen from the approach). */
export function pinsEl(standing: boolean[]): HTMLElement {
  const rows = [[6, 7, 8, 9], [3, 4, 5], [1, 2], [0]];
  return h(
    'div.bw-pins',
    rows.map((r) =>
      h(
        'div.bw-pinrow',
        r.map((i) => h(`span.bw-pin${standing[i] ? '' : '.down'}`)),
      ),
    ),
  );
}

/** The scoreboard: one row per player, the frames with their marks and running totals. */
function scoreboard(
  api: Api,
  cards: BowlingCard[],
  frames: number,
  turn: BowlingTurn | null,
  done: boolean,
): HTMLElement {
  const { t, faceEl } = api;
  const best = Math.max(...cards.map((c) => c.total));
  return h(
    'table.bw-score',
    h(
      'tr',
      h('th', ''),
      Array.from({ length: frames }, (_, i) =>
        h(`th${turn && turn.frame === i ? '.cur' : ''}`, String(i + 1)),
      ),
      h('th', t('bowling.board.total')),
    ),
    cards.map((c) => {
      const p = api.player(c.pid);
      const up = turn?.pid === c.pid;
      return h(
        `tr${up ? '.up' : ''}${done && c.total === best ? '.best' : ''}`,
        h('td.bw-pl', faceEl(p, 18), h('span', p.name)),
        Array.from({ length: frames }, (_, i) => {
          const f = c.frames[i];
          const last = i === frames - 1;
          const slots = last ? 3 : 2;
          return h(
            `td.bw-fr${turn && turn.frame === i && up ? '.cur' : ''}`,
            h(
              'div.bw-marks',
              Array.from({ length: slots }, (_, k) => {
                // a strike in a normal frame sits in the second box
                const m = f?.marks ?? [];
                const v = !last && m[0] === 'X' ? (k === 1 ? 'X' : '') : (m[k] ?? '');
                return h(`span${v === 'X' ? '.x' : v === '/' ? '.sp' : ''}`, v);
              }),
            ),
            h('div.bw-run', f?.total === null || !f ? '' : String(f.total)),
          );
        }),
        h('td.bw-tot', String(c.total)),
      );
    }),
  );
}

function lane(root: HTMLElement, d: V<'lane'>, api: Api) {
  const { t, audio, faceEl } = api;
  audio.playMusic('thinking');
  const stageBox = h('div.bw-stage');
  const tv = h('div.bw-tv', h('div.bw-tv-cables'), h('div.bw-tv-screen'));
  const bar = timerBar({
    onSecond: (s) => {
      if (s <= 5 && s > 0) audio.tick(s <= 3);
    },
  });
  const statusInfo = h('div.bw-sinfo');
  const status = h('div.bw-sbar', statusInfo, bar.el);
  stageBox.append(tv, status);
  root.append(stageBox);
  const stage = new BowlingStage(stageBox);

  let cur = d;
  let lastRoll = d.last?.id ?? 0;
  let turnKey = '';
  let holding = false;
  let steady = false;
  const avatars = new Map<string, Bowler>();
  const bowler = (pid: string): Bowler => {
    let b = avatars.get(pid);
    if (!b) {
      const p = api.player(pid);
      // the bowler is seen from behind while throwing
      b = {
        back: api.avatarEl(p, { scale: 1, react: false, facing: 'back' }).querySelector('canvas')!,
        color: p.color,
      };
      avatars.set(pid, b);
    }
    return b;
  };

  const showTv = (on: boolean) => tv.classList.toggle('up', !on);
  const drawTv = (x: V<'lane'>) => {
    const screen = tv.querySelector('.bw-tv-screen')!;
    clear(screen).append(scoreboard(api, x.cards, x.frames, x.turn, x.done));
    if (x.done) screen.append(h('div.bw-tv-done.blink', t('bowling.board.done')));
  };

  const drawStatus = (x: V<'lane'>) => {
    const tn = x.turn;
    status.classList.toggle('hidden', !tn);
    if (!tn) {
      bar.set(null);
      return;
    }
    const p = api.player(tn.pid);
    append(clear(statusInfo), [
      faceEl(p, 32),
      h(
        'div.bw-sname',
        h('b', t('bowling.board.up', { name: p.name })),
        h(
          'div.muted',
          `${t('bowling.board.frame', { n: tn.frame + 1, total: x.frames })} · ${t('bowling.board.roll', { n: tn.roll + 1 })}`,
        ),
      ),
      holding
        ? h(
            `span.chip${steady ? '.bw-ready' : '.blink'}`,
            t(steady ? 'bowling.board.ready' : 'bowling.board.holding'),
          )
        : null,
      tn.target
        ? h(
            'span.chip.bw-target',
            ...api.iconText(
              t('bowling.training.goal', { target: t(`bowling.training.target.${tn.target}`) }),
            ),
          )
        : null,
      pinsEl(tn.standing),
    ]);
    bar.set(tn.endsAt);
  };

  function playRoll(r: RollResult) {
    showTv(false);
    status.classList.add('hidden');
    bar.set(null);
    stage.ready.then(() =>
      stage.play(r, bowler(r.pid), () => {
        // the pins settled: effect, reaction, then the scoreboard comes down again
        const p = api.player(r.pid);
        stage.celebrate(
          r.effect,
          r.effect ? t(`bowling.effect.${r.effect}`) : '',
          poseCanvas(api, p, r.pose),
        );
        if (
          r.effect === 'strike' ||
          r.effect === 'double' ||
          r.effect === 'turkey' ||
          r.effect === 'hambone' ||
          r.effect === 'splitSpare'
        )
          audio.fanfare();
        else if (r.effect === 'spare') audio.achievement();
        else if (r.effect === 'gutter' || r.effect === 'miss') audio.sad();
        else if (r.effect === 'nine' || r.effect === 'split') audio.buzzer();
        else audio.ding();
        setTimeout(() => {
          if (cur.last?.id === r.id && !cur.turn) showTv(true);
        }, 2600);
      }),
    );
  }

  function draw(x: V<'lane'>) {
    cur = x;
    drawTv(x);
    if (x.last && x.last.id !== lastRoll) {
      lastRoll = x.last.id;
      playRoll(x.last);
    } else if (x.turn) {
      const key = `${x.turn.pid}/${x.turn.frame}/${x.turn.roll}`;
      const tn = x.turn;
      if (key !== turnKey) {
        turnKey = key;
        holding = false;
        stage.ready.then(() => stage.aimAt(bowler(tn.pid), tn.standing, tn.pos));
        showTv(true);
      } else stage.ready.then(() => stage.setPos(tn.pos));
    } else if (x.done) showTv(true);
    drawStatus(x);
  }
  draw(d);
  // a TV that (re)connects mid-game shows the lane as it is
  if (!d.turn && d.last)
    stage.ready.then(() => {
      stage.roll = null;
      stage.standing = d.last!.after;
      stage.mode = 'after';
    });

  return {
    update: draw,
    onEvent(e: BowlingHostEvent) {
      if (!cur.turn || e.pid !== cur.turn.pid) return;
      if (e.e === 'arm') stage.setArm(e.ang, e.dir, e.off);
      else if (e.e === 'steady') {
        stage.setSteady(e.on);
        steady = e.on;
        drawStatus(cur);
        if (e.on) audio.blip();
      } else if (e.e === 'hold' || e.e === 'cancel') {
        holding = e.e === 'hold';
        steady = false;
        stage.setHolding(holding);
        drawStatus(cur);
        if (e.e === 'hold') audio.click();
      } else if (e.e === 'release') {
        // the run-up starts now; the roll follows when the server sent it
        showTv(false);
        status.classList.add('hidden');
        stage.release();
        audio.whoosh();
      }
    },
    destroy() {
      bar.stop();
      stage.destroy();
    },
  };
}

/** The avatar canvas of a player in a pose (for the stage). */
function poseCanvas(api: Api, p: PublicProfile, pose: Pose): HTMLCanvasElement {
  return api.avatarEl(p, { pose, scale: 1, react: false }).querySelector('canvas')!;
}
