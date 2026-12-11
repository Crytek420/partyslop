/**
 * The bot of Krabbenvolley: keeps the court from the phone ticks (ten a second), moves the ball on
 * between them, and twenty times a second asks the crab brain (ai.ts) where to walk and when to
 * jump. Every bot plays a little differently well.
 */
import {
  moveBall,
  B_DEAD,
  B_HELD,
  C_GROUND,
  C_SERVE,
  type Ball,
  type VolleyPlayerEvent,
  type VolleyPlayerView,
  type VolleyTick,
} from '../../../shared/games/volley.ts';
import { aiInput, newMem, type AiState } from './ai.ts';
import type { BotKit, GameBot } from '../../types.ts';

/** The brain's view of the court from a tick, the ball moved on by `ms`. */
export function stateFromTick(t: VolleyTick, sideOf: number[], ms: number): AiState {
  const ball: Ball = { x: t.b[0] / 10, y: t.b[1] / 10, vx: t.b[2] / 10, vy: t.b[3] / 10 };
  const held = !!(t.b[4] & B_HELD);
  if (!held)
    for (let k = 0, n = Math.min(10, Math.floor(ms / 16)); k < n; k++) moveBall(ball, 0.016);
  // the crabs walked on, too (not through the net – the brain clamps its targets anyway)
  const ahead = Math.min(ms, 160) / 1000;
  return {
    crabs: t.c.map((r, i) => ({
      x: r[0] / 10 + (r[2] / 10) * ahead,
      y: r[1] / 10,
      vx: r[2] / 10,
      vy: r[3] / 10,
      side: sideOf[i] ?? 0,
      grounded: !!(r[4] & C_GROUND),
    })),
    ball,
    held,
    dead: !!(t.b[4] & B_DEAD),
    touchSide: t.s,
    touches: t.n,
    touchRule: true,
    server: held ? t.c.findIndex((r) => r[4] & C_SERVE) : -1,
  };
}

export function volleyBot(kit: BotKit): GameBot {
  const skill = 0.55 + Math.random() * 0.3;
  const mem = newMem();
  let view: Extract<VolleyPlayerView, { screen: 'play' }> | null = null;
  let tick: VolleyTick | null = null;
  let tickAt = 0;
  let running = false;
  let sent = { x: 9, j: 9 };
  let sentAt = 0;
  return {
    view(d: VolleyPlayerView) {
      if (d.screen !== 'play') {
        view = null;
        return;
      }
      view = d;
      if (running) return;
      running = true;
      kit.every(() => {
        if (kit.stopped()) return false;
        if (!view) {
          running = false;
          kit.send({ a: 'in', x: 0, j: 0 });
          return false;
        }
        const me = view.order.indexOf(view.me);
        if (!tick || me < 0) return true;
        const now = Date.now();
        const st = stateFromTick(tick, view.sideOf, now - tickAt);
        const inp = aiInput(st, me, skill, mem, now);
        const x = Math.round(inp.x * 10) / 10;
        if (x !== sent.x || inp.j !== sent.j || now - sentAt > 400) {
          sent = { x, j: inp.j };
          sentAt = now;
          kit.send({ a: 'in', x, j: inp.j });
        }
        return true;
      }, 50);
    },
    event(e: VolleyPlayerEvent) {
      if (e.e !== 'tick') return;
      tick = e;
      tickAt = Date.now();
    },
  };
}
