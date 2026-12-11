/**
 * The court of Krabbenvolley: the crabs, the ball and what happens between them, in court pixels
 * (see shared/games/volley.ts). The game (index.ts) runs the points and the serves around it.
 *
 * Every step is cut into SUBSTEPS, so a fast ball can't slip through a shell or the net. The world
 * keeps its own clock (simulation ms): the game speed (pace) scales dt, and the jump buffer, the
 * serve and the touches run on that clock.
 */
import {
  hitShell,
  keepInCourt,
  moveBall,
  settleBall,
  sideOf,
  sideRange,
  BALL_R,
  CRAB_ACCEL,
  CRAB_GRAV,
  CRAB_R,
  CRAB_SPEED,
  C_CPU,
  C_GROUND,
  C_HIT,
  C_SERVE,
  B_DEAD,
  B_HELD,
  GROUND,
  JUMP_BUFFER_MS,
  JUMP_CUT,
  JUMP_V,
  NET_TOP,
  SERVE_H,
  SERVE_HOLD_MS,
  SUBSTEPS,
  TOUCH_MAX,
  TOUCH_SAME_MS,
  W,
  type Ball,
  type BallRow,
  type CrabRow,
  type VolleyTick,
} from '../../../shared/games/volley.ts';

export interface Crab {
  pid: string;
  side: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  grounded: boolean;
  /** the stick, −1 … 1 */
  inX: number;
  /** the jump button is held */
  inJ: boolean;
  /** when the jump button went down (clock) */
  pressAt: number;
  /** rising from an own jump (letting go cuts it) */
  jumped: boolean;
  cut: boolean;
  cpu: boolean;
  hitUntil: number;
  /** stats */
  touches: number;
}

export type WorldEvent =
  | { e: 'touch'; i: number; x: number; y: number; power: number; spike: boolean; counted: boolean }
  | { e: 'jump'; i: number }
  | { e: 'net'; x: number; y: number }
  | { e: 'wall'; x: number; y: number }
  /** the ball touched the sand (scores, unless it was already dead) */
  | { e: 'sand'; x: number; y: number; side: number }
  /** a team touched the ball a fourth time */
  | { e: 'fault'; side: number };

const r10 = (v: number) => Math.round(v * 10);

/** The places of n crabs on a side, from the back to the net. */
export function formation(side: number, n: number, serving: boolean): number[] {
  const xs: number[] = [];
  for (let k = 0; k < n; k++) {
    // the server stands at the back, the others spread over the rest of the half
    let x: number;
    if (serving) x = k === 0 ? 62 : 100 + ((k - 0.5) * 112) / Math.max(1, n - 1);
    else x = 48 + ((k + 0.5) * 172) / n;
    xs.push(side === 0 ? x : W - x);
  }
  return xs;
}

export class World {
  crabs: Crab[] = [];
  ball: Ball = { x: W / 4, y: GROUND - SERVE_H, vx: 0, vy: 0 };
  /** the ball hangs over the server */
  held = true;
  heldUntil = 0;
  /** the point is decided: the ball rolls out, nothing counts any more */
  dead = true;
  touchRule: boolean;
  /** the side that has the ball and how often it touched it (-1: nobody since it went over) */
  touchSide = -1;
  touches = 0;
  lastTouch = { i: -1, at: -1e9 };
  /** the last crab of each side that touched the ball in this rally */
  lastBy: [number, number] = [-1, -1];
  /** touches of this rally per side (the ace: the serve was the only touch) */
  rallyTouches: [number, number] = [0, 0];
  /** how often the ball went over the net in this rally */
  crossings = 0;
  ballSide: 0 | 1 = 0;
  server = -1;
  clock = 0;
  /** when the ball last bounced off the net / a wall / the sand (no event storms) */
  bumpAt = -1e9;

  constructor({ pids, sides, touchRule }: { pids: string[]; sides: number[]; touchRule: boolean }) {
    this.touchRule = touchRule;
    pids.forEach((pid, i) => this.add(pid, sides[i]));
  }

  add(pid: string, side: number): Crab {
    const [lo, hi] = sideRange(side);
    const c: Crab = {
      pid,
      side,
      x: (lo + hi) / 2,
      y: GROUND,
      vx: 0,
      vy: 0,
      grounded: true,
      inX: 0,
      inJ: false,
      pressAt: -1e9,
      jumped: false,
      cut: false,
      cpu: false,
      hitUntil: 0,
      touches: 0,
    };
    this.crabs.push(c);
    return c;
  }

  index(pid: string): number {
    return this.crabs.findIndex((c) => c.pid === pid);
  }

  /** The crabs of a side, in order. */
  team(side: number): number[] {
    const out: number[] = [];
    this.crabs.forEach((c, i) => {
      if (c.side === side) out.push(i);
    });
    return out;
  }

  input(i: number, x: number, j: boolean) {
    const c = this.crabs[i];
    if (!c) return;
    c.inX = Math.abs(x) < 0.15 ? 0 : Math.max(-1, Math.min(1, x));
    if (j && !c.inJ) c.pressAt = this.clock;
    c.inJ = j;
  }

  /**
   * A new serve: everybody to their places (the server at the back), the ball over the server's
   * head, the touches back to zero.
   */
  serve(server: number) {
    const sc = this.crabs[server];
    for (const side of [0, 1]) {
      let team = this.team(side);
      if (sc && sc.side === side) team = [server, ...team.filter((i) => i !== server)];
      const xs = formation(side, team.length, !!sc && sc.side === side);
      team.forEach((i, k) => {
        const c = this.crabs[i];
        c.x = xs[k];
        c.y = GROUND;
        c.vx = c.vy = 0;
        c.grounded = true;
        c.jumped = false;
        c.pressAt = -1e9;
      });
    }
    this.server = server;
    const dir = sc?.side === 1 ? -1 : 1;
    this.ball = { x: (sc?.x ?? W / 4) + dir * 5, y: GROUND - SERVE_H, vx: 0, vy: 0 };
    this.held = true;
    this.heldUntil = this.clock + SERVE_HOLD_MS;
    this.dead = false;
    this.touchSide = -1;
    this.touches = 0;
    this.lastTouch = { i: -1, at: -1e9 };
    this.lastBy = [-1, -1];
    this.rallyTouches = [0, 0];
    this.crossings = 0;
    this.ballSide = sideOf(this.ball.x);
  }

  /** The point is over: the ball keeps flying and rolls out, but nothing counts. */
  kill() {
    this.dead = true;
    this.held = false;
  }

  step(dt: number): WorldEvent[] {
    const ev: WorldEvent[] = [];
    const h = dt / SUBSTEPS;
    for (let k = 0; k < SUBSTEPS; k++) {
      this.clock += h * 1000;
      this.crabs.forEach((c, i) => this.moveCrab(c, i, h, ev));
      this.separate();
      this.moveTheBall(h, ev);
    }
    return ev;
  }

  moveCrab(c: Crab, i: number, h: number, ev: WorldEvent[]) {
    // walking: towards the stick's speed, quickly
    const want = c.inX * CRAB_SPEED;
    const dv = CRAB_ACCEL * h;
    c.vx = c.vx < want ? Math.min(want, c.vx + dv) : Math.max(want, c.vx - dv);
    // jumping (a press shortly before landing counts on landing)
    if (c.grounded && this.clock - c.pressAt <= JUMP_BUFFER_MS) {
      c.vy = -JUMP_V;
      c.grounded = false;
      c.jumped = true;
      c.cut = false;
      c.pressAt = -1e9;
      ev.push({ e: 'jump', i });
    }
    if (!c.inJ && c.jumped && !c.cut && c.vy < 0) {
      c.vy *= JUMP_CUT;
      c.cut = true;
    }
    c.x += c.vx * h;
    if (!c.grounded) {
      c.vy += CRAB_GRAV * h;
      c.y += c.vy * h;
      if (c.y >= GROUND) {
        c.y = GROUND;
        c.vy = 0;
        c.grounded = true;
        c.jumped = false;
      }
    }
    const [lo, hi] = sideRange(c.side);
    if (c.x < lo) {
      c.x = lo;
      c.vx = Math.max(0, c.vx);
    } else if (c.x > hi) {
      c.x = hi;
      c.vx = Math.min(0, c.vx);
    }
  }

  /** Teammates don't stand inside each other: overlapping shells push apart (sideways). */
  separate() {
    const n = this.crabs.length;
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++) {
        const ca = this.crabs[a],
          cb = this.crabs[b];
        if (ca.side !== cb.side) continue;
        const dx = cb.x - ca.x;
        const dy = cb.y - ca.y;
        const min = CRAB_R * 1.7;
        if (Math.abs(dx) >= min || Math.abs(dy) >= CRAB_R * 1.2) continue;
        const push = (min - Math.abs(dx)) / 2;
        const s = dx === 0 ? (a % 2 ? 1 : -1) : Math.sign(dx);
        ca.x -= s * push;
        cb.x += s * push;
        for (const c of [ca, cb]) {
          const [lo, hi] = sideRange(c.side);
          c.x = Math.max(lo, Math.min(hi, c.x));
        }
      }
  }

  moveTheBall(h: number, ev: WorldEvent[]) {
    const b = this.ball;
    if (this.held && this.clock >= this.heldUntil) this.held = false;
    if (!this.held) {
      const bump = this.dead ? (settleBall(b, h), null) : moveBall(b, h);
      if (bump && this.clock - this.bumpAt > 120 && Math.hypot(b.vx, b.vy) > 60) {
        this.bumpAt = this.clock;
        ev.push({ e: bump, x: b.x, y: b.y });
      }
    }
    // the shells
    this.crabs.forEach((c, i) => {
      const before = Math.hypot(b.vx, b.vy);
      const power = hitShell(b, c.x, c.y, c.vx, c.vy, c.grounded);
      if (!power) return;
      keepInCourt(b, c.side);
      this.held = false;
      const now = this.clock;
      const same = this.lastTouch.i === i && now - this.lastTouch.at < TOUCH_SAME_MS;
      this.lastTouch = { i, at: now };
      c.hitUntil = now + 180;
      if (same) return;
      const dir = c.side === 0 ? 1 : -1;
      const spike = !c.grounded && b.vy > 80 && b.vx * dir > 150 && power > 380;
      const counted = !this.dead;
      ev.push({ e: 'touch', i, x: b.x, y: b.y, power: Math.max(power, before), spike, counted });
      if (!counted) return;
      c.touches++;
      this.lastBy[c.side] = i;
      this.rallyTouches[c.side]++;
      if (this.touchSide !== c.side) {
        this.touchSide = c.side;
        this.touches = 1;
      } else this.touches++;
      if (this.touchRule && this.touches > TOUCH_MAX) ev.push({ e: 'fault', side: c.side });
    });
    // over the net: the other team's turn
    const s = sideOf(b.x);
    if (s !== this.ballSide) {
      this.ballSide = s;
      if (!this.dead && b.y < NET_TOP + BALL_R) {
        this.crossings++;
        this.touchSide = -1;
        this.touches = 0;
      }
    }
    // the sand
    if (!this.dead && b.y + BALL_R >= GROUND) {
      b.y = GROUND - BALL_R;
      ev.push({ e: 'sand', x: b.x, y: b.y, side: s });
      this.kill();
      // the first bounce
      b.vy = -Math.abs(b.vy) * 0.35;
      b.vx *= 0.6;
    }
  }

  // ------------------------------------------------------------------ the wire

  tick(): VolleyTick {
    const c: CrabRow[] = this.crabs.map((k, i) => [
      r10(k.x),
      r10(k.y),
      r10(k.vx),
      r10(k.vy),
      (k.grounded ? C_GROUND : 0) |
        (k.cpu ? C_CPU : 0) |
        (i === this.server && this.held ? C_SERVE : 0) |
        (this.clock < k.hitUntil ? C_HIT : 0),
    ]);
    const b = this.ball;
    const row: BallRow = [
      r10(b.x),
      r10(b.y),
      r10(b.vx),
      r10(b.vy),
      (this.held ? B_HELD : 0) | (this.dead ? B_DEAD : 0),
    ];
    return { c, b: row, n: this.dead ? 0 : this.touches, s: this.dead ? -1 : this.touchSide };
  }
}
