/**
 * The bot of Bombenstimmung (server/botbrain.ts, scripts/bots.ts, demo mode): bad but alive.
 * From what a phone gets (tiles + ticks) it builds a danger map – every tile a flame burns or a
 * bomb will reach – runs to the nearest safe tile when it stands in danger, and only drops a bomb
 * next to a crate or an opponent when it still finds a way out afterwards.
 */
import {
  cross,
  walkable,
  BTN_A,
  CRATE,
  DIRS,
  F_ALIVE,
  F_GHOST,
  F_GIFT,
  PILLAR,
  type BombRow,
  type FlameRow,
  type FlameStop,
  type PlayerRow,
} from '../../../shared/games/blast.ts';

export interface BotState {
  w: number;
  h: number;
  tiles: ArrayLike<number>;
  order: string[];
  rows: PlayerRow[];
  bombs: BombRow[];
  flames: FlameRow[];
}

export interface BotPad {
  x: number;
  y: number;
  b: number;
}

/** the bot doesn't know its own range: it plans with this one */
const ASSUMED_RANGE = 3;
/** how far it runs to get out of its own bomb */
const ESCAPE_STEPS = 6;

/** The pad of bot `me` (index in order) for the next ~100 ms. */
export function botPad(s: BotState, me: number, rnd: () => number = Math.random): BotPad {
  const row = s.rows[me];
  if (!row) return { x: 0, y: 0, b: 0 };
  const { w, h, tiles } = s;
  const x = row[0] / 100,
    y = row[1] / 100;
  const tx = Math.round(x),
    ty = Math.round(y);
  const here = ty * w + tx;
  if (!(row[3] & F_ALIVE)) {
    if (!(row[3] & F_GHOST)) return { x: 0, y: 0, b: 0 };
    // a ghost drifts around and drops its gift some time
    const a = rnd() * Math.PI * 2;
    return {
      x: Math.round(Math.cos(a) * 100) / 100,
      y: Math.round(Math.sin(a) * 100) / 100,
      b: row[3] & F_GIFT && tiles[here] === 0 && rnd() < 0.05 ? BTN_A : 0,
    };
  }

  const bombAt = new Set(s.bombs.map((b) => Math.round(b[2] / 100) * w + Math.round(b[1] / 100)));
  const stopAt = (i: number): FlameStop =>
    tiles[i] === PILLAR ? 'stop' : tiles[i] === CRATE || bombAt.has(i) ? 'hit' : 'pass';
  const danger = new Set<number>(s.flames.map((f) => f[0]));
  for (const b of s.bombs) {
    for (const [i] of cross(w, h, Math.round(b[1] / 100), Math.round(b[2] / 100), b[3], stopAt))
      danger.add(i);
  }
  const passable = (i: number) => walkable(tiles[i]) && (!bombAt.has(i) || i === here);
  // the order the neighbours are tried in: the current direction first, the rest fixed – a tie
  // between two ways must not flip every 100 ms, or the bot dithers on the spot
  const facing = row[2];
  const order = [DIRS[facing], ...DIRS.filter((_, k) => k !== facing)];
  /** breadth-first from here: the first step towards the nearest tile `goal` accepts (avoiding `avoid`) */
  const search = (
    goal: (i: number) => boolean,
    avoid: (i: number) => boolean,
    max = 60,
    stable = false,
  ): { first: number; dist: number } | null => {
    const prev = new Map<number, number>([[here, -1]]);
    const dist = new Map<number, number>([[here, 0]]);
    const queue = [here];
    while (queue.length) {
      const i = queue.shift()!;
      const d = dist.get(i)!;
      if (i !== here && goal(i)) {
        let step = i;
        while (prev.get(step) !== here) step = prev.get(step)!;
        return { first: step, dist: d };
      }
      if (d >= max) continue;
      const cx = i % w,
        cy = (i - cx) / w;
      for (const [dx, dy] of stable ? order : shuffled(DIRS, rnd)) {
        const n = (cy + dy) * w + cx + dx;
        if (prev.has(n) || !passable(n) || avoid(n)) continue;
        prev.set(n, i);
        dist.set(n, d + 1);
        queue.push(n);
      }
    }
    return null;
  };
  const toward = (i: number): BotPad => {
    const nx = i % w,
      ny = (i - nx) / w;
    return { x: Math.sign(nx - tx), y: Math.sign(ny - ty), b: 0 };
  };
  const burning = new Set(s.flames.map((f) => f[0]));

  // 1. in danger: run to the nearest safe tile (never through fire)
  if (danger.has(here)) {
    const out = search(
      (i) => !danger.has(i),
      (i) => burning.has(i),
      60,
      true,
    );
    return out ? toward(out.first) : { x: 0, y: 0, b: 0 };
  }

  // 2. a crate or an opponent in reach: drop a bomb if there is a way out
  const near = DIRS.some(([dx, dy]) => tiles[(ty + dy) * w + tx + dx] === CRATE);
  const mine = new Set(cross(w, h, tx, ty, ASSUMED_RANGE, stopAt).map(([i]) => i));
  const foe = s.rows.some(
    (r, j) =>
      j !== me && r[3] & F_ALIVE && mine.has(Math.round(r[1] / 100) * w + Math.round(r[0] / 100)),
  );
  if ((near || foe) && !bombAt.has(here) && rnd() < 0.7) {
    const out = search(
      (i) => !danger.has(i) && !mine.has(i),
      (i) => danger.has(i),
      ESCAPE_STEPS,
      true,
    );
    if (out) return { ...toward(out.first), b: BTN_A };
  }

  // 3. go somewhere useful, out of danger: an item, a crate to blow up, an opponent
  const foes = new Set(
    s.rows.flatMap((r, j) =>
      j !== me && r[3] & F_ALIVE ? [Math.round(r[1] / 100) * w + Math.round(r[0] / 100)] : [],
    ),
  );
  const useful = (i: number) => {
    if (tiles[i] >= 3) return true;
    const cx = i % w,
      cy = (i - cx) / w;
    return DIRS.some(
      ([dx, dy]) => tiles[(cy + dy) * w + cx + dx] === CRATE || foes.has((cy + dy) * w + cx + dx),
    );
  };
  const go = search(useful, (i) => danger.has(i));
  if (go) return toward(go.first);
  // nothing to do: a random safe step
  const free = DIRS.filter(([dx, dy]) => {
    const n = (ty + dy) * w + tx + dx;
    return passable(n) && !danger.has(n);
  });
  if (!free.length) return { x: 0, y: 0, b: 0 };
  const [dx, dy] = free[Math.floor(rnd() * free.length)];
  return { x: dx, y: dy, b: 0 };
}

function shuffled<T>(a: T[], rnd: () => number): T[] {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
