/**
 * The crab brain of Krabbenvolley: plays a crab whose player is gone (on the server) and the bots
 * (bot.ts, from the phone ticks). It sees where the ball will come down; if that is on its side and
 * it is the closest of its team, it runs there – a bit behind the ball, so the ball flies towards
 * the net – and jumps into it when it comes. Otherwise it goes back to its place.
 *
 * `skill` (0 … 1) is how exactly it stands and how often it attacks.
 */
import {
  predictBall,
  sideOf,
  sideRange,
  BALL_R,
  CRAB_R,
  GROUND,
  JUMP_V,
  CRAB_GRAV,
  NET_X,
  TOUCH_MAX,
  type Ball,
} from '../../../shared/games/volley.ts';
import { formation } from './world.ts';

export interface AiCrab {
  x: number;
  y: number;
  vx: number;
  vy: number;
  side: number;
  grounded: boolean;
}

export interface AiState {
  crabs: AiCrab[];
  ball: Ball;
  held: boolean;
  dead: boolean;
  /** the side that has the ball and its touches */
  touchSide: number;
  touches: number;
  touchRule: boolean;
  /** the serving crab while the ball is held, -1 */
  server: number;
}

export interface AiMem {
  /** how far it stands off (changes now and then) */
  err: number;
  errUntil: number;
  /** keeps the jump button down until then (ms, Date.now() or the world clock) */
  jumpUntil: number;
}

export const newMem = (): AiMem => ({ err: 0, errUntil: 0, jumpUntil: 0 });

/** the height where a falling ball meets the top of a standing crab's shell */
const MEET = GROUND - CRAB_R - BALL_R;
/** how high a crab's shell top gets at most */
const REACH = (JUMP_V * JUMP_V) / (2 * CRAB_GRAV);

export function aiInput(
  s: AiState,
  i: number,
  skill: number,
  mem: AiMem,
  now: number,
  rnd = Math.random,
): { x: number; j: number } {
  const me = s.crabs[i];
  if (!me) return { x: 0, j: 0 };
  const dir = me.side === 0 ? 1 : -1;
  const mates: number[] = [];
  s.crabs.forEach((c, k) => {
    if (c.side === me.side) mates.push(k);
  });
  const home = formation(me.side, mates.length, false)[mates.indexOf(i)] ?? me.x;
  if (now > mem.errUntil) {
    mem.err = (rnd() * 2 - 1) * (1 - skill) * 34;
    mem.errUntil = now + 600 + rnd() * 800;
  }
  const go = (target: number, j = 0) => {
    const [lo, hi] = sideRange(me.side);
    const tx = Math.max(lo, Math.min(hi, target));
    const d = tx - me.x;
    const x = Math.abs(d) < 2.5 ? 0 : Math.max(-1, Math.min(1, d / 14));
    if (j) mem.jumpUntil = now + 380;
    return { x, j: j || now < mem.jumpUntil ? 1 : 0 };
  };
  const b = s.ball;
  if (s.dead) return go(home);
  if (s.held) {
    // serving: under the ball, a little behind it – then the ball falls into the jump
    if (i === s.server) return go(b.x - dir * 9);
    return go(home);
  }
  const meet = predictBall(b, MEET, 3);
  const mine = meet && sideOf(meet.x) === me.side;
  if (!meet || !mine) {
    // the ball is going to the others: back to the place, a little towards the net if alone
    return go(home);
  }
  // only the closest of the team goes for it
  let best = i;
  for (const k of mates) {
    const c = s.crabs[k];
    if (Math.abs(c.x - meet.x) < Math.abs(s.crabs[best].x - meet.x) - 1) best = k;
  }
  if (best !== i) return go(home);
  // the last touch of the team: it has to go over
  const last =
    !s.touchRule ||
    mates.length === 1 ||
    (s.touchSide === me.side && s.touches >= Math.min(TOUCH_MAX - 1, 1));
  const nearNet = Math.abs(meet.x - NET_X) < 70;
  let off = last ? 14 : 6;
  if (Math.abs(meet.x - NET_X) < 28) off = 13; // not into the net
  const target = meet.x - dir * (off + mem.err);
  // jump into the ball when it comes down close above the shell
  const dx = b.x - me.x;
  const above = me.y - CRAB_R - b.y;
  const attack = last || (nearNet && rnd() < skill);
  let j = 0;
  if (me.grounded && b.vy > -60 && Math.abs(dx) < 30 && above > 18 && above < REACH * 0.8) {
    if (attack ? rnd() < 0.35 + skill * 0.5 : rnd() < 0.08) j = 1;
  }
  // the last touch: run into it, towards the net, so it goes over
  if (last && Math.abs(me.x - NET_X) > 85 && Math.abs(dx) < 34 && above < 70 && b.vy > -60) {
    const r = go(target, j);
    return { x: dir, j: r.j };
  }
  return go(target, j);
}
