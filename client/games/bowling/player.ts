import { h, clear } from '/js/common/dom.js';
import { useCss, screenRouter, playerIntro, timerBar } from '/js/common/ui.js';
import {
  axisOrder,
  motionState,
  motionStream,
  onMotionChange,
  probeMotion,
  requestMotion,
  setAxisOrder,
} from '/js/common/motion.js';
import {
  ThrowSession,
  detectAxisOrder,
  replayThrow,
  timingClass,
  FOLLOW_MS,
  type AxisOrder,
  type ImuSample,
  type RawSample,
  type SwingThrow,
} from '/shared/bowling-swing.js';
import {
  PINS,
  POS_MAX,
  POS_STEP,
  RECORDING_MAX_SAMPLES,
  clampPos,
  type TrainingLabel,
  type TrainingRecording,
} from '/shared/games/bowling.js';
import type { PlayerApi } from '/js/common/api.js';
import type {
  BowlingCard,
  BowlingMsg,
  BowlingPlayerView,
  BowlingTypes,
} from '/shared/games/bowling.js';

type Api = PlayerApi<BowlingTypes>;
type View = BowlingPlayerView;
type V<S extends View['screen']> = Extract<View, { screen: S }>;

useCss('/games/bowling/bowling.css');

/** Phone of Bowling: the phone is the ball. */
export function mount(root: HTMLElement, api: Api) {
  probeMotion();
  return screenRouter<View, Api>(root, api, { intro, wait, aim, rolled }, { cls: 'bowl-p' });
}

function intro(root: HTMLElement, _d: V<'intro'>, api: Api) {
  const { t } = api;
  playerIntro(root, api, {
    game: 'bowling',
    rules: [1, 2, 3, 4, 5, 6].map((n) => t(`bowling.intro.rule${n}`)),
  });
  const hint = sensorHint(api);
  if (hint) root.querySelector('.p-center')?.append(hint);
  return {};
}

/** A hint (and the iOS "allow" button) when the sensors can't be used. */
function sensorHint(api: Api, onChange?: () => void): HTMLElement | null {
  const s = motionState();
  if (s === 'ok' || s === 'unknown') return null;
  return h(
    'div.panel.bw-sensor',
    h('div', api.t(`bowling.player.sensors.${s}`)),
    s === 'ask'
      ? h(
          'button.btn.yellow',
          {
            onclick: async () => {
              api.vibrate(10);
              await requestMotion();
              onChange?.();
            },
          },
          api.t('bowling.player.sensors.allow'),
        )
      : null,
  );
}

/** The pin triangle (seen from the bowler: head pin at the bottom). */
function pinsEl(standing: boolean[]): HTMLElement {
  const rows = [3, 2, 1, 0].map((r) =>
    h(
      'div.bw-pinrow',
      PINS.map((p, i) => [p, i] as const)
        .filter(([, i]) =>
          r === 0 ? i === 0 : r === 1 ? i >= 1 && i <= 2 : r === 2 ? i >= 3 && i <= 5 : i >= 6,
        )
        .map(([, i]) => h(`span.bw-pin${standing[i] ? '' : '.down'}`)),
    ),
  );
  return h('div.bw-pins', rows);
}

/** One line of the score card. */
function cardEl(api: Api, card: BowlingCard, frames: number, current = -1): HTMLElement {
  return h(
    'div.bw-card',
    card.frames.map((f, i) =>
      h(
        `div.bw-f${i === current ? '.cur' : ''}`,
        h(
          'div.bw-marks',
          f.marks.map((m) => h('span', m)),
        ),
        h('div.bw-tot', f.total === null ? '' : String(f.total)),
      ),
    ),
    Array.from({ length: Math.max(0, frames - card.frames.length) }, () =>
      h('div.bw-f', h('div.bw-marks'), h('div.bw-tot')),
    ),
    h('div.bw-sum', String(card.total)),
  );
}

function wait(root: HTMLElement, d: V<'wait'>, api: Api) {
  const { t, faceEl } = api;
  const box = h('div.p-center.bw-wait');
  root.append(box);
  const draw = (x: V<'wait'>) => {
    clear(box);
    if (x.done) box.append(api.emojiImg('🏁', 64), h('div.big', t('bowling.player.done')));
    else if (x.turn) {
      const p = api.player(x.turn);
      box.append(faceEl(p, 64), h('div.big', t('bowling.player.wait', { name: p.name })));
    } else box.append(api.emojiImg('🎳', 64));
    box.append(
      cardEl(api, x.card, x.frames),
      h('div.muted', t('bowling.player.score', { n: x.card.total })),
    );
    const hint = sensorHint(api, () => draw(x));
    if (hint) box.append(hint);
  };
  draw(d);
  return { update: draw };
}

// ------------------------------------------------------------------ aiming and throwing

/** The raw data of a throw for the training mode (times relative to the touch, rounded). */
function recording(
  ses: ThrowSession,
  order: AxisOrder,
  check: ReturnType<typeof detectAxisOrder>,
): TrainingRecording {
  const t0 = ses.pressAt;
  const r = (v: number, k = 1e4) => Math.round(v * k) / k;
  const gaps = ses.samples
    .slice(1)
    .map((x, i) => x.t - ses.samples[i].t)
    .sort((a, b) => a - b);
  const tr = ses.tracker;
  const rel = tr?.releasedAt ?? null;
  return {
    // v2: the rotation as the browser reported it (alpha, beta, gamma) – reprocessable with any axis order
    v: 2,
    order,
    tilt: check.tilt,
    interval: gaps.length ? r(gaps[Math.floor(gaps.length / 2)], 100) : 0,
    samples: ses.samples.slice(-RECORDING_MAX_SAMPLES).map((x) => {
      const [a, b, g] = x.raw ?? [x.gz, x.gx, x.gy];
      return [r(x.t - t0, 10), r(a), r(b), r(g), r(x.ax), r(x.ay), r(x.az)];
    }),
    events: ses.events.map((e) => ({ t: r(e.t - t0, 10), e: e.e })),
    x1s: (tr?.x1s || []).map((x) => ({ t: r(x.t - t0, 10), p: x.p.map((v) => r(v, 1000)) })),
    x2: tr && rel !== null ? tr.posAtTime(rel).map((v) => r(v, 1000)) : null,
    ua: navigator.userAgent,
  };
}

function aim(root: HTMLElement, d: V<'aim'>, api: Api) {
  const { t, vibrate } = api;
  const send = (m: BowlingMsg) => api.send(m);
  const bar = timerBar();
  bar.set(d.endsAt);
  const status = h('div.bw-status');
  const pad = h('div.bw-pad');
  const circle = h('div.bw-circle', api.emojiImg('🎳', 16, 'inline'));
  pad.append(circle);
  // the start position on the approach: ◀ ▶ move the bowler on the TV
  let pos = d.pos;
  const marker = h('div.bw-posmark');
  const step = (dir: number) => {
    if (thrown || circle.classList.contains('held')) return;
    const next = clampPos(pos + dir * POS_STEP);
    if (next === pos) return vibrate(30);
    pos = next;
    vibrate(8);
    drawPos();
    send({ a: 'pos', x: pos });
  };
  const drawPos = () => {
    marker.style.left = `${50 + (pos / POS_MAX) * 42}%`;
  };
  const posBar = h(
    'div.bw-posbar',
    h(
      'button.btn.bw-arrow',
      { onclick: () => step(-1), 'aria-label': t('bowling.player.left') },
      '◀',
    ),
    h('div.bw-poslane', h('div.bw-posmid'), marker),
    h(
      'button.btn.bw-arrow',
      { onclick: () => step(1), 'aria-label': t('bowling.player.right') },
      '▶',
    ),
  );
  drawPos();
  root.append(
    h(
      'div.g-col.bw-aim',
      h(
        'div.bw-top',
        h('div.qp-big', t('bowling.player.yourTurn')),
        h(
          'div.muted',
          t('bowling.player.frameRoll', { frame: d.frame + 1, frames: d.frames, roll: d.roll + 1 }),
        ),
        pinsEl(d.standing),
      ),
      bar.el,
      pad,
      status,
      posBar,
    ),
  );

  let thrown = false;
  let cleanup: () => void = () => {};
  let cur = d;
  // 📳 your turn (first roll of a frame) and a buzz shortly before the time is up – but not
  // while the ball is held in motion mode: the buzz would shake the sensors mid-swing
  const nudge = () =>
    api.attention(
      thrown || circle.classList.contains('held')
        ? null
        : { key: cur.key, endsAt: cur.endsAt, turn: cur.roll === 0 },
    );
  // training mode: the target of this throw, the raw data goes with it
  const training = !!d.target;
  if (d.target)
    root
      .querySelector('.bw-top')
      ?.append(
        h(
          'div.bw-target',
          ...api.iconText(
            t('bowling.training.goal', { target: t(`bowling.training.target.${d.target}`) }),
          ),
        ),
      );
  const setStatus = (text: string, cls = '') => {
    status.className = `bw-status ${cls}`;
    status.textContent = text;
  };

  const setup = () => {
    cleanup();
    const s = motionState();
    const hint = sensorHint(api, setup);
    root.querySelector('.bw-sensor')?.remove();
    if (s === 'ok') cleanup = motionMode();
    else if (s === 'unknown' || s === 'ask') {
      // wait for the probe / the permission; the circle stays inactive
      setStatus('');
      if (hint) pad.after(hint);
      cleanup = () => {};
    } else {
      if (hint) pad.after(hint);
      cleanup = swipeMode();
    }
  };
  const offState = onMotionChange(() => setup());

  /**
   * The real thing: press the circle and hold the phone still until it turns green (X0), swing
   * back and forward, let go at the bottom. Letting go before the swing cancels; a swing without
   * letting go is a practice swing (the next backswing counts).
   */
  function motionMode(): () => void {
    pad.classList.remove('swipe');
    setStatus(t('bowling.player.hold'));
    const recent: ImuSample[] = [];
    let ses: ThrowSession | null = null;
    let lastArm = 0;
    const setCircle = (state: 'idle' | 'settling' | 'steady' | 'swing') => {
      circle.classList.toggle('held', state !== 'idle');
      circle.classList.toggle('settling', state === 'settling');
      circle.classList.toggle('steady', state === 'steady');
      circle.classList.toggle('swinging', state === 'swing');
      nudge();
    };
    const stop = motionStream((x) => {
      recent.push(x);
      if (recent.length > 30) recent.shift();
      if (!ses) return;
      // a long hold must not fill the memory: keep the last ~25 s
      if (ses.samples.length > RECORDING_MAX_SAMPLES - 100) ses.samples.splice(0, 200);
      const events = ses.push(x);
      for (const e of events) {
        if (e === 'steady') {
          setCircle('steady');
          setStatus(t('bowling.player.ready'), 'go');
          vibrate(40);
          send({ a: 'steady', on: true });
        } else if (e === 'swing') {
          setCircle('swing');
          setStatus(t('bowling.player.back'), 'live');
          send({ a: 'steady', on: false });
        } else if (e === 'practice') {
          setStatus(t('bowling.player.practice'), 'live');
          vibrate([20, 40, 20]);
        } else if (e === 'x1') {
          setStatus(t('bowling.player.release'), 'go');
          vibrate(15);
        }
      }
      if (ses.state === 'swing' && x.t - lastArm > 70) {
        lastArm = x.t;
        // the arm and the current direction (null until the top of the backswing)
        const aimNow = ses.liveAim();
        send({
          a: 'arm',
          ang: ses.tracker!.armAngle,
          dir: aimNow ? aimNow.angle : null,
          off: aimNow ? aimNow.offset : null,
        });
      }
      if (ses.complete) finish();
    });

    const down = (e: Event) => {
      e.preventDefault();
      if (thrown || ses || !recent.length) return;
      ses = new ThrowSession(recent, recent[recent.length - 1].t);
      setCircle('settling');
      vibrate(20);
      send({ a: 'hold' });
      setStatus(t('bowling.player.settle'), 'live');
    };
    const up = (e: Event) => {
      e.preventDefault();
      if (!ses || ses.state === 'released') return;
      const state = ses.state;
      const what = ses.release(recent[recent.length - 1]?.t ?? performance.now());
      setCircle('idle');
      if (what === 'cancel') {
        // let go before the swing: nothing thrown, press again
        ses = null;
        send({ a: 'cancel' });
        setStatus(
          t(state === 'settling' ? 'bowling.player.notReady' : 'bowling.player.cancelled'),
          'err',
        );
        vibrate([40, 30, 40]);
        return;
      }
      send({ a: 'release' });
      vibrate(60);
      setStatus(t('bowling.player.measuring'), 'live');
      // the follow-through is recorded by the sensor stream; a fallback if it stops
      setTimeout(() => finish(), FOLLOW_MS + 400);
    };
    const finish = () => {
      if (!ses || thrown || ses.state !== 'released') return;
      let r = ses.result();
      // check the axis order with this throw: the swing axis must be level. If the other order
      // fits clearly better, this throw is computed again with it and the phone keeps it.
      let order = axisOrder();
      let used = ses;
      const raw: RawSample[] = ses.samples
        .filter((x) => x.raw)
        .map((x) => ({
          t: x.t,
          alpha: x.raw![0],
          beta: x.raw![1],
          gamma: x.raw![2],
          ax: x.ax,
          ay: x.ay,
          az: x.az,
        }));
      const check = detectAxisOrder(raw);
      if (check.order && check.order !== order && ses.tracker?.releasedAt != null) {
        const again = replayThrow(raw, check.order, ses.pressAt, ses.tracker.releasedAt);
        if (again) {
          r = again.result;
          used = again.session;
        }
        order = check.order;
        setAxisOrder(check.order);
      }
      if (!r || (r.backswing < 15 && r.speed < 1)) {
        ses = null;
        send({ a: 'cancel' });
        setStatus(t('bowling.player.noSwing'), 'err');
        return;
      }
      throwIt(r, false, training ? recording(used, order, check) : undefined);
    };
    circle.addEventListener('touchstart', down, { passive: false });
    circle.addEventListener('touchend', up, { passive: false });
    circle.addEventListener('touchcancel', up, { passive: false });
    circle.addEventListener('mousedown', down);
    window.addEventListener('mouseup', up);
    return () => {
      stop();
      circle.removeEventListener('touchstart', down);
      circle.removeEventListener('touchend', up);
      circle.removeEventListener('touchcancel', up);
      circle.removeEventListener('mousedown', down);
      window.removeEventListener('mouseup', up);
    };
  }

  /** Without sensors: swipe the ball up the screen. */
  function swipeMode(): () => void {
    pad.classList.add('swipe');
    setStatus(t('bowling.player.swipe'));
    let pts: { x: number; y: number; t: number }[] = [];
    const pos = (e: TouchEvent | MouseEvent) => {
      const p = 'touches' in e ? e.touches[0] || e.changedTouches[0] : e;
      return { x: p.clientX, y: p.clientY, t: performance.now() };
    };
    const start = (e: TouchEvent | MouseEvent) => {
      e.preventDefault();
      if (thrown) return;
      pts = [pos(e)];
      circle.classList.add('held');
      send({ a: 'hold' });
    };
    const move = (e: TouchEvent | MouseEvent) => {
      if (!pts.length) return;
      e.preventDefault();
      pts.push(pos(e));
      circle.style.transform = `translate(${pts[pts.length - 1].x - pts[0].x}px, ${pts[pts.length - 1].y - pts[0].y}px)`;
    };
    const end = (e: TouchEvent | MouseEvent) => {
      if (!pts.length) return;
      e.preventDefault();
      pts.push(pos(e));
      circle.classList.remove('held');
      circle.style.transform = '';
      const a = pts[0];
      const z = pts[pts.length - 1];
      const recentPts = pts.filter((p) => p.t > z.t - 120);
      const r0 = recentPts[0] || a;
      const vy = (r0.y - z.y) / Math.max(16, z.t - r0.t);
      const dist = a.y - z.y;
      pts = [];
      if (dist < 60 || vy < 0.3) {
        send({ a: 'cancel' });
        setStatus(t('bowling.player.swipe'), 'err');
        return;
      }
      // direction: the whole swipe; spin: the bend of the last part against the first
      const dirAll = Math.atan2(z.x - a.x, a.y - z.y) * (180 / Math.PI);
      const dirEnd = Math.atan2(z.x - r0.x, r0.y - z.y) * (180 / Math.PI);
      throwIt(
        {
          speed: Math.max(1.5, Math.min(8, vy * 2.6)),
          angle: Math.max(-20, Math.min(20, dirAll * 0.8)),
          offset: 0,
          spin: Math.max(-12, Math.min(12, (dirEnd - dirAll) * 0.3)),
          timing: 0,
          backswing: 80,
          loft: false,
        },
        true,
      );
    };
    circle.addEventListener('touchstart', start, { passive: false });
    circle.addEventListener('touchmove', move, { passive: false });
    circle.addEventListener('touchend', end, { passive: false });
    circle.addEventListener('mousedown', start);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);
    return () => {
      circle.removeEventListener('touchstart', start);
      circle.removeEventListener('touchmove', move);
      circle.removeEventListener('touchend', end);
      circle.removeEventListener('mousedown', start);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', end);
    };
  }

  function throwIt(swing: SwingThrow, swipe: boolean, rec?: TrainingRecording) {
    if (thrown) return;
    thrown = true;
    nudge();
    send({ a: 'throw', swing, swipe, rec });
    circle.classList.add('gone');
    setStatus(
      swipe ? '' : t(`bowling.timing.${timingClass(swing.timing)}`),
      timingClass(swing.timing) === 'perfect' ? 'go' : 'live',
    );
  }

  setup();
  nudge();
  return {
    update(x: V<'aim'>) {
      cur = x;
      nudge();
      bar.set(x.endsAt);
      // the server confirms the position (or keeps the old one while swinging)
      if (x.pos !== pos) {
        pos = x.pos;
        drawPos();
      }
    },
    destroy: () => {
      offState();
      cleanup();
      bar.stop();
    },
  };
}

function rolled(root: HTMLElement, d: V<'rolled'>, api: Api) {
  const { t } = api;
  const r = d.result;
  const spin =
    Math.abs(r.info.spin) > 2.5
      ? t('bowling.player.spin', {
          dir: t(r.info.spin < 0 ? 'bowling.player.spinLeft' : 'bowling.player.spinRight'),
        })
      : null;
  root.append(
    h(
      'div.p-center.bw-rolled',
      r.effect ? h(`div.bw-effect.e-${r.effect}`, t(`bowling.effect.${r.effect}`)) : null,
      h('div.qp-big', t('bowling.player.rolled', { n: r.knocked })),
      pinsEl(r.after),
      r.info.auto
        ? h('div.muted', t('bowling.player.auto'))
        : h(
            'div.bw-facts',
            h('span.chip', t('bowling.player.speed', { n: r.info.kmh })),
            r.info.swipe ? null : h('span.chip', t(`bowling.timing.${timingClass(r.info.timing)}`)),
            spin ? h('span.chip', spin) : null,
          ),
      cardEl(api, d.card, d.frames, r.frame),
      d.training ? labelsEl(api, r.id, d.training) : null,
    ),
  );
  api.vibrate(
    r.effect === 'strike' ||
      r.effect === 'double' ||
      r.effect === 'turkey' ||
      r.effect === 'hambone'
      ? [80, 50, 80, 50, 200]
      : 40,
  );
  return {};
}

/** Training mode: what was measured, and how the throw felt (sent as a label to the server). */
function labelsEl(api: Api, roll: number, tr: NonNullable<V<'rolled'>['training']>): HTMLElement {
  const { t } = api;
  const label: TrainingLabel = { ...tr.label };
  const box = h('div.panel.bw-labels');
  const draw = () => {
    clear(box);
    box.append(
      h(
        'div.muted',
        t('bowling.training.measured', {
          angle: tr.angle,
          method: t(`bowling.training.method.${tr.method}`),
        }),
        tr.planeAngle !== null && tr.method !== 'plane'
          ? ` · ${t('bowling.training.plane', { angle: tr.planeAngle })}`
          : '',
      ),
      h('div.lbl', t('bowling.training.howDir')),
      h(
        'div.bw-labelrow',
        (['left', 'straight', 'right'] as const).map((k) =>
          h(
            `button.btn.small${label.dir === k ? '.yellow' : '.ghost'}`,
            {
              onclick: () => set({ dir: k }),
            },
            t(`bowling.training.dir.${k}`),
          ),
        ),
      ),
      h('div.lbl', t('bowling.training.howTiming')),
      h(
        'div.bw-labelrow',
        (['early', 'good', 'late'] as const).map((k) =>
          h(
            `button.btn.small${label.timing === k ? '.yellow' : '.ghost'}`,
            {
              onclick: () => set({ timing: k }),
            },
            t(`bowling.training.timing.${k}`),
          ),
        ),
      ),
      ...(label.dir && label.timing ? [h('div.bw-thanks', t('bowling.training.thanks'))] : []),
    );
  };
  const set = (l: TrainingLabel) => {
    Object.assign(label, l);
    api.vibrate(10);
    api.send({ a: 'label', roll, label: l });
    draw();
  };
  draw();
  return box;
}
