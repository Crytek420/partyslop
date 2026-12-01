import { RoundGame } from '../base.ts';
import { shuffle } from '../../util.ts';
import { launchOf, randomThrow, simulate } from './sim.ts';
import { clampPos, isSplit, scoreCard, scoreNow, splitFrames, REACTION, type BowlingCard, type BowlingEffect, type BowlingMsg, type BowlingSettings, type BowlingTurn, type BowlingTypes, type RollResult } from '../../../shared/games/bowling.ts';
import { GOOD_DEG, type SwingThrow } from '../../../shared/bowling-swing.ts';
import type { GameDef } from '../../types.ts';
import type { SchemaField } from '../../../shared/protocol.ts';

const INTRO_MS = 10_000;
/** run-up and swing on the TV before the ball rolls */
const RUNUP_MS = 1_600;
/** celebration after the pins settled */
const EFFECT_MS = 3_200;
const END_MS = 7_000;
/** offline players throw (automatically) after this long */
const OFFLINE_MS = 2_500;
const ALL = () => Array(10).fill(true) as boolean[];

/**
 * Bowling: everybody bowls their frames in turn. The phone measures the swing (shared/bowling-swing.ts),
 * the server simulates the roll (sim.ts) and keeps the score, the TV replays the recorded frames.
 */
class Bowling extends RoundGame<BowlingTypes, BowlingSettings> {
  order: string[];
  rolls = new Map<string, number[]>();
  frame = 0;
  idx = 0;
  /** roll in the current frame of the current player */
  roll = 0;
  standing = ALL();
  turn: BowlingTurn | null = null;
  last: RollResult | null = null;
  rollId = 0;
  turnCancel: (() => void) | null = null;
  /** strikes in a row per player */
  streak = new Map<string, number>();
  gutters = new Map<string, number>();
  lastArm = new Map<string, number>();
  /** start position of every player on the approach (◀ ▶ on the phone), kept between rolls */
  pos = new Map<string, number>();

  constructor(ctx: Bowling['ctx'], s: BowlingSettings) {
    super(ctx, s);
    this.order = shuffle(ctx.participants());
    for (const pid of this.order) this.rolls.set(pid, []);
  }

  override start() {
    this.phase = 'intro';
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt: Date.now() + INTRO_MS, frames: this.s.frames, order: this.order });
    this.ctx.allPlayers(() => ({ screen: 'intro', key: 'intro' }));
    this.after(INTRO_MS, () => this.beginTurn());
  }

  get current(): string {
    return this.order[this.idx];
  }

  // ------------------------------------------------------------------ flow

  beginTurn() {
    this.phase = 'aim';
    const pid = this.current;
    const ms = this.ctx.isOnline(pid) ? this.s.throwTime * 1000 : OFFLINE_MS;
    this.turn = { pid, frame: this.frame, roll: this.roll, standing: [...this.standing], endsAt: Date.now() + ms, holding: false, pos: this.pos.get(pid) ?? 0 };
    this.turnCancel?.();
    this.turnCancel = this.ctx.timer(ms, () => {
      this.turnCancel = null;
      // a player who is still swinging gets a moment
      if (this.turn?.holding && this.ctx.isOnline(pid)) {
        this.turnCancel = this.ctx.timer(3000, () => this.throwFor(pid, randomThrow(0.25), { auto: true }));
        return;
      }
      this.throwFor(pid, randomThrow(0.25), { auto: true });
    });
    this.broadcast();
  }

  /** Simulates a throw of the current player and plays it on the TV. */
  throwFor(pid: string, t: SwingThrow, { auto = false, swipe = false } = {}) {
    if (this.phase !== 'aim' || pid !== this.current) return;
    this.turnCancel?.();
    this.turnCancel = null;
    this.phase = 'roll';
    const { ctx } = this;
    const before = [...this.standing];
    const launch = launchOf(t, this.pos.get(pid) ?? 0);
    const res = simulate(launch, before);
    const knocked = before.filter((s, i) => s && !res.after[i]).length;
    const rolls = this.rolls.get(pid)!;
    rolls.push(knocked);

    // what kind of roll it was
    const fresh = before.every(Boolean);
    const cleared = res.after.every((s) => !s);
    let effect: BowlingEffect | null = null;
    if (fresh && cleared) {
      const n = (this.streak.get(pid) || 0) + 1;
      this.streak.set(pid, n);
      effect = n >= 4 ? 'hambone' : n === 3 ? 'turkey' : n === 2 ? 'double' : 'strike';
      ctx.stat(pid, 'strikes');
      if (n === 3) ctx.unlock(pid, 'turkey');
    } else {
      this.streak.set(pid, 0);
      if (!fresh && cleared) {
        effect = isSplit(before) ? 'splitSpare' : 'spare';
        ctx.stat(pid, 'spares');
        if (effect === 'splitSpare') ctx.unlock(pid, 'split_spare');
      } else if (knocked === 0) {
        effect = res.gutter ? 'gutter' : 'miss';
        if (res.gutter) {
          const g = (this.gutters.get(pid) || 0) + 1;
          this.gutters.set(pid, g);
          if (g === 3) ctx.unlock(pid, 'gutter_king');
        }
      } else if (fresh && isSplit(res.after)) effect = 'split';
      else if (fresh && knocked === 9) effect = 'nine';
    }
    if (knocked) ctx.stat(pid, 'pins', knocked);
    const open = !fresh && !cleared;
    this.last = {
      id: ++this.rollId,
      pid,
      frame: this.frame,
      roll: this.roll,
      before,
      after: res.after,
      knocked,
      effect,
      pose: effect ? REACTION[effect] : open ? REACTION.open : REACTION.count,
      sim: res.sim,
      info: { kmh: Math.round(launch.speed * 3.6), timing: t.timing, spin: t.spin, auto, swipe },
      loft: launch.loft,
    };
    this.turn = null;
    this.standing = res.after;
    this.broadcast();
    const playMs = RUNUP_MS + (res.sim.frames.length / res.sim.fps) * 1000 + EFFECT_MS;
    this.after(playMs, () => this.advance());
  }

  /** Next roll, next player or the end. */
  advance() {
    const rolls = this.rolls.get(this.current)!;
    const N = this.s.frames;
    const lastFrame = this.frame === N - 1;
    const frames = splitFrames(rolls, N);
    const fr = frames[this.frame] || [];
    const done = lastFrame
      ? fr.length >= 3 || (fr.length === 2 && fr[0] + fr[1] < 10)
      : fr[0] === 10 || fr.length >= 2;
    if (!done) {
      this.roll++;
      // the last frame: after a strike or a spare the pins are set up again
      if (this.standing.every((s) => !s)) this.standing = ALL();
      return this.beginTurn();
    }
    this.roll = 0;
    this.standing = ALL();
    this.idx++;
    if (this.idx >= this.order.length) {
      this.idx = 0;
      this.frame++;
    }
    if (this.frame >= N) return this.gameOver();
    this.beginTurn();
  }

  gameOver() {
    if (this.phase === 'done') return;
    this.phase = 'done';
    this.turn = null;
    const { ctx } = this;
    for (const pid of this.order) {
      const card = scoreCard(this.rolls.get(pid)!, this.s.frames);
      // no open frame in a game of at least five frames
      if (this.s.frames >= 5 && card.every((f) => f.marks.includes('X') || f.marks.includes('/'))) ctx.unlock(pid, 'clean_game');
    }
    this.broadcast();
    this.after(END_MS, () => ctx.finish(this.order.map((pid) => {
      const score = scoreNow(this.rolls.get(pid)!, this.s.frames);
      return { id: pid, score, label: ctx.t('bowling.label', { n: score }) };
    })));
  }

  // ------------------------------------------------------------------ views

  card(pid: string): BowlingCard {
    const rolls = this.rolls.get(pid) || [];
    return { pid, rolls: [...rolls], frames: scoreCard(rolls, this.s.frames), total: scoreNow(rolls, this.s.frames) };
  }

  broadcast() {
    const cards = this.order.map((pid) => this.card(pid));
    const done = this.phase === 'done';
    const phase = done ? 'done' : this.phase === 'roll' ? 'roll' : 'aim';
    this.ctx.host({ screen: 'lane', key: 'lane', phase, frames: this.s.frames, order: this.order, cards, turn: this.turn, last: this.last, done });
    const { sim: _sim, ...lastLite } = this.last || ({} as RollResult);
    this.ctx.allPlayers((pid) => {
      const card = cards.find((c) => c.pid === pid) || this.card(pid);
      if (this.turn && this.turn.pid === pid) {
        return { screen: 'aim', key: `aim-${this.rollId}`, frame: this.turn.frame, roll: this.turn.roll, frames: this.s.frames, standing: this.turn.standing, endsAt: this.turn.endsAt, card, pos: this.turn.pos };
      }
      if (this.last && this.last.pid === pid && this.phase === 'roll') {
        return { screen: 'rolled', key: `rolled-${this.last.id}`, result: lastLite as Omit<RollResult, 'sim'>, card, frames: this.s.frames };
      }
      return { screen: 'wait', key: 'wait', turn: this.turn?.pid ?? (this.phase === 'roll' ? this.last?.pid ?? null : null), card, frames: this.s.frames, done };
    });
  }

  // --------------------------------------------------------------- messages

  onPlayer(pid: string, msg: BowlingMsg) {
    if (!msg || typeof msg !== 'object' || this.phase !== 'aim' || pid !== this.current || !this.turn) return;
    switch (msg.a) {
      case 'hold':
        this.turn.holding = true;
        this.ctx.hostEvent({ e: 'hold', pid });
        break;
      case 'cancel':
        this.turn.holding = false;
        this.ctx.hostEvent({ e: 'cancel', pid });
        break;
      case 'release':
        this.ctx.hostEvent({ e: 'release', pid });
        break;
      case 'arm': {
        const ang = Number(msg.ang);
        const now = Date.now();
        if (!Number.isFinite(ang) || now - (this.lastArm.get(pid) || 0) < 40) return;
        this.lastArm.set(pid, now);
        const num = (v: unknown, lim: number) => (Number.isFinite(Number(v)) ? Math.max(-lim, Math.min(lim, Number(v))) : 0);
        this.ctx.hostEvent({ e: 'arm', pid, ang: Math.max(-360, Math.min(360, Math.round(ang))), dir: num(msg.dir, 25), off: num(msg.off, 0.5) });
        break;
      }
      case 'pos': {
        // not while swinging: the ball is already on its way
        const x = Number(msg.x);
        if (!Number.isFinite(x) || this.turn.holding) return;
        const p = clampPos(x);
        if (p === this.turn.pos) return;
        this.pos.set(pid, p);
        this.turn.pos = p;
        this.broadcast();
        break;
      }
      case 'throw': {
        const t = cleanThrow(msg.swing);
        if (t) this.throwFor(pid, t, { swipe: !!msg.swipe });
        break;
      }
      default:
    }
  }

  onJoin() {
    // the order is fixed – late joiners watch
    return false;
  }

  onLeave(pid: string) {
    // the player at turn left: throw for them soon
    if (this.phase === 'aim' && pid === this.current && this.turn) {
      this.turnCancel?.();
      this.turn.endsAt = Date.now() + OFFLINE_MS;
      this.turnCancel = this.ctx.timer(OFFLINE_MS, () => this.throwFor(pid, randomThrow(0.25), { auto: true }));
      this.broadcast();
    }
  }

  override dispose() {
    super.dispose();
    this.turnCancel?.();
  }
}

/** Checks a throw from a phone (every field, clamped to sane ranges). */
export function cleanThrow(raw: unknown): SwingThrow | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const num = (k: string, lo: number, hi: number) => {
    const v = Number(r[k]);
    return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null;
  };
  const speed = num('speed', 0, 12);
  const angle = num('angle', -25, 25);
  const offset = num('offset', -0.5, 0.5);
  const spin = num('spin', -30, 30);
  const timing = num('timing', -180, 180);
  const backswing = num('backswing', 0, 360);
  if (speed === null || angle === null || offset === null || spin === null || timing === null || backswing === null) return null;
  return { speed, angle, offset, spin, timing, backswing, loft: r.loft === true && timing > GOOD_DEG };
}

const bowling: GameDef<BowlingSettings, BowlingTypes> = {
  id: 'bowling',
  icon: '🎳',
  minPlayers: 1,
  maxPlayers: 8,
  needs: ['motion'],
  achievements: [
    { id: 'turkey', icon: '🦃' },
    { id: 'split_spare', icon: '🪄' },
    { id: 'clean_game', icon: '🧹' },
    { id: 'gutter_king', icon: '🕳️', secret: true },
  ],
  stats: ['strikes', 'spares', 'pins'],

  settingsSchema({ config, i18n }) {
    const t = i18n.t;
    const secure = config.httpsPort > 0 || config.publicUrl.startsWith('https://');
    const fields: SchemaField[] = [
      { key: 'frames', type: 'number', min: 1, max: 10, step: 1, default: 5 },
      { key: 'throwTime', type: 'number', min: 15, max: 90, step: 5, default: 40, unit: 's' },
      { key: 'how', type: 'info', icon: '📱', text: t('bowling.settings.how') },
    ];
    if (!secure) fields.push({ key: 'sensors', type: 'info', icon: '⚠️', text: t('bowling.noHttps'), warn: true });
    return fields;
  },

  create(ctx, settings) {
    return new Bowling(ctx, settings);
  },
};
export default bowling;
