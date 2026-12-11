/**
 * One arena of Bombenstimmung: the whole simulation – movement, bombs, flames, chains, items,
 * ghosts, sudden death – as plain state with `step(dt, now)`. No timers, no I/O: the game module
 * (index.ts) runs one or two of these and turns their events into views and messages.
 */
import {
  buildArena,
  cross,
  dirOf,
  encodeTiles,
  itemCode,
  itemOf,
  rng,
  spiral,
  walkable,
  BASE_SPEED,
  BTN_A,
  BTN_B,
  CRATE,
  CURSE_MS,
  CURSES,
  DEADZONE,
  DIRS,
  DROP_CHANCE,
  F_ALIVE,
  F_BUBBLE,
  F_CURSE,
  F_GHOST,
  F_GIFT,
  F_GRACE,
  F_MOVING,
  FLAME_MS,
  FLOOR,
  FUSE_MS,
  GHOST_SPEED,
  GRACE_MS,
  ITEM_WEIGHT,
  KICK_SPEED,
  MAX_BOMBS,
  MAX_RANGE,
  MAX_SPEED_LEVEL,
  PILLAR,
  SPEED_STEP,
  SUDDEN_FILL_MS,
  type ArenaTick,
  type BombRow,
  type Curse,
  type FlameRow,
  type FlameStop,
  type ItemKind,
  type Kit,
  type Layout,
  type OutHow,
  type PlayerRow,
} from '../../../shared/games/blast.ts';

export interface Bomber {
  pid: string;
  team: number | null;
  x: number;
  y: number;
  dir: number;
  moving: boolean;
  alive: boolean;
  ghost: boolean;
  /** the tick of being out (players out in the same tick share a place) */
  outTick: number;
  by: string | null;
  how: OutHow | null;
  kit: Kit;
  curse: Curse | null;
  curseUntil: number;
  graceUntil: number;
  gift: boolean;
  kills: number;
  crates: number;
  /** the bubble popped this round */
  popped: boolean;
  /** the stick and the buttons (edges are collected in wantA / wantB) */
  sx: number;
  sy: number;
  held: number;
  /** a nudge of the stick since the last step (so a flick shorter than a tick still moves a tile) */
  nx: number;
  ny: number;
  /** the move to the next tile (DIRS index), -1 at rest */
  mdir: number;
  wantA: boolean;
  wantB: boolean;
}

export interface Bomb {
  id: number;
  owner: string;
  x: number;
  y: number;
  range: number;
  pierce: boolean;
  explodeAt: number;
  /** players standing on it when it was laid: they may walk off */
  inside: Set<string>;
  /** kicked: the direction (DIRS index), or -1 */
  slide: number;
}

interface Flame {
  until: number;
  shape: number;
  owner: string;
}

export type ArenaEvent =
  | { e: 'boom'; x: number; y: number; owner: string; n: number }
  | { e: 'out'; pid: string; by: string | null; how: OutHow }
  | { e: 'pickup'; pid: string; kind: ItemKind; x: number; y: number; curse?: Curse }
  | { e: 'pop'; pid: string }
  | { e: 'gift'; pid: string; x: number; y: number }
  | { e: 'chain'; pid: string; n: number }
  | { e: 'sudden' }
  | { e: 'over'; winners: string[] }
  | { e: 'kit'; pid: string };

export interface ArenaOptions {
  id: number;
  layout: Layout;
  seed: number;
  pids: string[];
  teamOf?: (pid: string) => number | null;
  kit: Kit;
  items: ItemKind[];
  ghosts: boolean;
  /** server time of the end of the round: survivors share the win then */
  endsAt: number;
  /** server time when the walls of sudden death start */
  suddenAt: number;
}

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
/** how close (in tiles) a player has to be to a bomb's tile to count as standing on it */
const OVERLAP = 0.85;

export class Arena {
  id: number;
  layout: Layout;
  w: number;
  h: number;
  tiles: Uint8Array;
  players: Bomber[] = [];
  byPid = new Map<string, Bomber>();
  bombs: Bomb[] = [];
  bombId = 0;
  flames = new Map<number, Flame>();
  /** crates on fire: what they leave when the flame is out (an item code or FLOOR) */
  burning = new Map<number, number>();
  items: ItemKind[];
  ghosts: boolean;
  endsAt: number;
  suddenAt: number;
  suddenOn = false;
  wall: number[];
  wallIdx = 0;
  wallEvery: number;
  over = false;
  winners: string[] = [];
  places = new Map<string, number>();
  tickN = 0;
  rnd: () => number;
  /** changed tiles, separately for the TV and the phones (they get ticks at different rates) */
  diffHost: [number, number][] = [];
  diffPhone: [number, number][] = [];

  constructor(o: ArenaOptions) {
    this.id = o.id;
    this.layout = o.layout;
    const map = buildArena(o.seed, o.layout);
    this.w = map.w;
    this.h = map.h;
    this.tiles = map.tiles;
    this.items = o.items;
    this.ghosts = o.ghosts;
    this.endsAt = o.endsAt;
    this.suddenAt = o.suddenAt;
    this.rnd = rng(o.seed ^ 0x5bd1e995);
    this.wall = spiral(this.w, this.h);
    this.wallEvery = SUDDEN_FILL_MS / Math.max(1, this.wall.length);
    o.pids.forEach((pid, i) => {
      const [x, y] = map.spawns[i % map.spawns.length];
      const p: Bomber = {
        pid,
        team: o.teamOf?.(pid) ?? null,
        x,
        y,
        dir: 0,
        moving: false,
        alive: true,
        ghost: false,
        outTick: -1,
        by: null,
        how: null,
        kit: { ...o.kit },
        curse: null,
        curseUntil: 0,
        graceUntil: 0,
        gift: true,
        kills: 0,
        crates: 0,
        popped: false,
        sx: 0,
        sy: 0,
        held: 0,
        nx: 0,
        ny: 0,
        mdir: -1,
        wantA: false,
        wantB: false,
      };
      this.players.push(p);
      this.byPid.set(pid, p);
    });
  }

  get order(): string[] {
    return this.players.map((p) => p.pid);
  }

  // ------------------------------------------------------------------ input

  /** The pad of a phone: the stick, and a press of A / B is remembered until the next step. */
  pad(pid: string, x: number, y: number, b: number) {
    const p = this.byPid.get(pid);
    if (!p) return;
    p.sx = x;
    p.sy = y;
    if (Math.hypot(x, y) >= DEADZONE) {
      p.nx = x;
      p.ny = y;
    }
    if (b & BTN_A && !(p.held & BTN_A)) p.wantA = true;
    if (b & BTN_B && !(p.held & BTN_B)) p.wantB = true;
    p.held = b;
  }

  release(pid: string) {
    this.pad(pid, 0, 0, 0);
  }

  // ------------------------------------------------------------------ tiles

  idx(x: number, y: number) {
    return y * this.w + x;
  }

  tile(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return PILLAR;
    return this.tiles[y * this.w + x];
  }

  setTile(i: number, code: number) {
    if (this.tiles[i] === code) return;
    this.tiles[i] = code;
    this.diffHost.push([i, code]);
    this.diffPhone.push([i, code]);
  }

  bombAt(tx: number, ty: number): Bomb | undefined {
    return this.bombs.find((b) => Math.round(b.x) === tx && Math.round(b.y) === ty);
  }

  /** May p walk onto tile (tx, ty)? */
  free(tx: number, ty: number, p: Bomber): boolean {
    if (!walkable(this.tile(tx, ty))) return false;
    const b = this.bombAt(tx, ty);
    return !b || b.inside.has(p.pid);
  }

  // ------------------------------------------------------------------ the step

  step(dt: number, now: number): ArenaEvent[] {
    const ev: ArenaEvent[] = [];
    this.tickN++;
    if (this.over) {
      this.expireFlames(now);
      return ev;
    }
    for (const p of this.players) {
      if (p.curse && now >= p.curseUntil) {
        p.curse = null;
        ev.push({ e: 'kit', pid: p.pid });
      }
      if (p.alive) {
        this.walk(p, dt, ev);
        if (p.wantA || p.curse === 'leaky') this.layBomb(p, now);
        if (p.wantB && p.kit.fuse) this.detonate(p, now);
      } else if (p.ghost) {
        this.float(p, dt);
        if (p.wantA && p.gift) this.gift(p, ev);
      }
      p.wantA = false;
      p.wantB = false;
    }
    this.slideBombs(dt);
    for (const b of this.bombs) {
      for (const pid of b.inside) {
        const p = this.byPid.get(pid)!;
        if (!p.alive || Math.abs(p.x - b.x) >= OVERLAP || Math.abs(p.y - b.y) >= OVERLAP)
          b.inside.delete(pid);
      }
    }
    this.explode(now, ev);
    this.expireFlames(now);
    this.pickups(now, ev);
    this.burn(now, ev);
    this.sudden(now, ev);
    this.checkOver(now, ev);
    return ev;
  }

  // ------------------------------------------------------------------ moving

  speedOf(p: Bomber): number {
    let v = BASE_SPEED + SPEED_STEP * Math.min(MAX_SPEED_LEVEL, p.kit.speed);
    if (p.curse === 'turbo') v *= 1.8;
    else if (p.curse === 'slow') v *= 0.5;
    return v;
  }

  /**
   * Tile by tile: a player at rest stands in the middle of a tile. A nudge of the stick (even one
   * shorter than a tick, see pad()) picks the next tile and the player walks to its middle; holding
   * the stick goes on tile after tile without a stop. Against the move, the player turns back while
   * still more on the tile they came from. A diagonal stick takes the stronger axis, or the other
   * one when that is blocked.
   */
  walk(p: Bomber, dt: number, ev: ArenaEvent[]) {
    let [sx, sy] = Math.hypot(p.sx, p.sy) >= DEADZONE ? [p.sx, p.sy] : [p.nx, p.ny];
    p.nx = p.ny = 0;
    if (p.curse === 'reverse') {
      sx = -sx;
      sy = -sy;
    }
    const want = this.wish(sx, sy);
    let s = this.speedOf(p) * dt;
    p.moving = false;
    for (let guard = 0; guard < 4 && s > 1e-9; guard++) {
      const cx = Math.round(p.x),
        cy = Math.round(p.y);
      const atRest = near(p.x, cx, 1e-6) && near(p.y, cy, 1e-6);
      if (atRest) {
        p.x = cx;
        p.y = cy;
        p.mdir = -1;
        const d = want.find(([dx, dy]) => this.free(cx + dx, cy + dy, p));
        if (!d) {
          if (want.length) {
            p.dir = dirOf(...want[0]);
            if (p.kit.boots) this.kick(p, want[0][0], want[0][1], ev);
          }
          return;
        }
        p.mdir = dirOf(d[0], d[1]);
      } else if (p.mdir < 0 || (DIRS[p.mdir][0] !== 0) !== !near(p.x, cx, 1e-6)) {
        // between two tiles without a move along that axis (placed there): to the nearer middle
        const horiz = !near(p.x, cx, 1e-6);
        const d = horiz ? Math.sign(cx - p.x) : Math.sign(cy - p.y);
        p.mdir = horiz ? dirOf(d, 0) : dirOf(0, d);
        if (!near(p.x, cx, 1e-6) && !near(p.y, cy, 1e-6)) p.y = cy;
      }
      const [dx, dy] = DIRS[p.mdir];
      const horiz = dx !== 0;
      const a = horiz ? p.x : p.y;
      const d = horiz ? dx : dy;
      const to = d > 0 ? Math.floor(a + 1e-9) + 1 : Math.ceil(a - 1e-9) - 1;
      const from = to - d;
      const back = want[0] && want[0][0] === -dx && want[0][1] === -dy;
      const tx = horiz ? to : Math.round(p.x),
        ty = horiz ? Math.round(p.y) : to;
      // turn back: on request while still more on the old tile, or when the tile ahead got blocked
      if ((back && Math.abs(a - from) < 0.5) || !this.free(tx, ty, p)) {
        p.mdir = dirOf(-dx, -dy);
        continue;
      }
      p.dir = p.mdir;
      const left = Math.abs(to - a);
      const m = Math.min(s, left);
      if (horiz) p.x = a + d * m;
      else p.y = a + d * m;
      s -= m;
      p.moving = true;
      if (m >= left) {
        // arrived in the middle: snap; go on only while the stick says so
        if (horiz) p.x = to;
        else p.y = to;
        if (!want.length) {
          p.mdir = -1;
          return;
        }
      }
    }
  }

  /** The directions a stick asks for, the stronger axis first (empty inside the dead zone). */
  wish(sx: number, sy: number): [number, number][] {
    const ax = Math.abs(sx),
      ay = Math.abs(sy);
    if (Math.max(ax, ay) < DEADZONE) return [];
    const tries: [number, number][] = ax >= ay ? [[Math.sign(sx), 0]] : [[0, Math.sign(sy)]];
    if (Math.min(ax, ay) >= DEADZONE)
      tries.push(ax >= ay ? [0, Math.sign(sy)] : [Math.sign(sx), 0]);
    return tries;
  }

  /** Ghosts float over everything (inside the border). */
  float(p: Bomber, dt: number) {
    const l = Math.hypot(p.sx, p.sy);
    p.moving = l >= DEADZONE;
    if (!p.moving) return;
    p.x = Math.max(1, Math.min(this.w - 2, p.x + (p.sx / Math.max(1, l)) * GHOST_SPEED * dt));
    p.y = Math.max(1, Math.min(this.h - 2, p.y + (p.sy / Math.max(1, l)) * GHOST_SPEED * dt));
    p.dir = Math.abs(p.sx) > Math.abs(p.sy) ? dirOf(Math.sign(p.sx), 0) : dirOf(0, Math.sign(p.sy));
  }

  // ------------------------------------------------------------------ bombs

  layBomb(p: Bomber, now: number) {
    const tx = Math.round(p.x),
      ty = Math.round(p.y);
    if (!walkable(this.tile(tx, ty)) || this.bombAt(tx, ty)) return;
    if (this.bombs.filter((b) => b.owner === p.pid).length >= p.kit.bombs) return;
    const inside = new Set(
      this.players
        .filter((q) => q.alive && Math.abs(q.x - tx) < OVERLAP && Math.abs(q.y - ty) < OVERLAP)
        .map((q) => q.pid),
    );
    this.bombs.push({
      id: ++this.bombId,
      owner: p.pid,
      x: tx,
      y: ty,
      range: p.curse === 'short' ? 1 : p.kit.range,
      pierce: p.kit.pierce,
      explodeAt: now + FUSE_MS,
      inside,
      slide: -1,
    });
  }

  /** The fuse: the oldest own bomb goes off now. */
  detonate(p: Bomber, now: number) {
    const b = this.bombs.find((x) => x.owner === p.pid && x.explodeAt > now);
    if (b) b.explodeAt = now;
  }

  kick(p: Bomber, dx: number, dy: number, _ev: ArenaEvent[]) {
    const tx = Math.round(p.x),
      ty = Math.round(p.y);
    // only when standing right in front of it
    if (Math.abs(p.x - tx) > 0.1 || Math.abs(p.y - ty) > 0.1) return;
    const b = this.bombAt(tx + dx, ty + dy);
    if (!b || b.slide >= 0 || b.inside.size) return;
    if (this.blocksBomb(tx + 2 * dx, ty + 2 * dy, b)) return;
    b.slide = dirOf(dx, dy);
  }

  /** A sliding bomb stops before walls, crates, other bombs and players. */
  blocksBomb(tx: number, ty: number, self: Bomb): boolean {
    if (!walkable(this.tile(tx, ty))) return true;
    if (this.bombs.some((b) => b !== self && Math.round(b.x) === tx && Math.round(b.y) === ty))
      return true;
    return this.players.some(
      (p) => p.alive && Math.abs(p.x - tx) < OVERLAP && Math.abs(p.y - ty) < OVERLAP,
    );
  }

  slideBombs(dt: number) {
    for (const b of this.bombs) {
      if (b.slide < 0) continue;
      const [dx, dy] = DIRS[b.slide];
      let s = KICK_SPEED * dt;
      while (s > 0) {
        const tx = Math.round(b.x),
          ty = Math.round(b.y);
        // distance to the middle of the tile in the direction of travel
        const ahead = dx ? (tx - b.x) * dx : (ty - b.y) * dy;
        if (ahead >= 0 && this.blocksBomb(tx + dx, ty + dy, b)) {
          const m = Math.min(s, ahead);
          b.x += dx * m;
          b.y += dy * m;
          if (m >= ahead) {
            b.x = tx;
            b.y = ty;
            b.slide = -1;
          }
          break;
        }
        const m = Math.min(s, 0.25);
        b.x += dx * m;
        b.y += dy * m;
        s -= m;
      }
    }
  }

  /** Bombs whose time has come go off – and every bomb a flame reaches, in the same step. */
  explode(now: number, ev: ArenaEvent[]) {
    // due, or in a flame that still burns (a bomb kicked into it)
    const queue = this.bombs.filter(
      (b) => b.explodeAt <= now || this.flames.has(this.idx(Math.round(b.x), Math.round(b.y))),
    );
    if (!queue.length) return;
    /** chains: the bomb that started it → how many went off */
    const root = new Map<Bomb, Bomb>();
    const count = new Map<Bomb, number>();
    for (const b of queue) {
      root.set(b, b);
      count.set(b, 0);
    }
    while (queue.length) {
      const b = queue.shift()!;
      if (!this.bombs.includes(b)) continue;
      this.bombs.splice(this.bombs.indexOf(b), 1);
      const r = root.get(b)!;
      count.set(r, (count.get(r) || 0) + 1);
      const tx = Math.round(b.x),
        ty = Math.round(b.y);
      const owner = this.byPid.get(b.owner);
      const stop = (i: number): FlameStop => {
        const code = this.tiles[i];
        if (code === PILLAR) return 'stop';
        if (code === CRATE) return b.pierce && !this.burning.has(i) ? 'pass' : 'hit';
        if (itemOf(code)) return 'hit';
        const x = i % this.w,
          y = (i - x) / this.w;
        return this.bombAt(x, y) ? 'hit' : 'pass';
      };
      for (const [i, shape] of cross(this.w, this.h, tx, ty, b.range, stop)) {
        const code = this.tiles[i];
        if (code === CRATE && !this.burning.has(i)) {
          this.burning.set(i, this.drop());
          if (owner) owner.crates++;
        } else if (itemOf(code)) this.setTile(i, FLOOR);
        const x = i % this.w,
          y = (i - x) / this.w;
        const other = this.bombs.find(
          (o) => o !== b && Math.round(o.x) === x && Math.round(o.y) === y,
        );
        if (other && !root.has(other)) {
          root.set(other, r);
          queue.push(other);
        }
        const f = this.flames.get(i);
        this.flames.set(i, {
          until: now + FLAME_MS,
          shape: (f && f.until > now ? f.shape : 0) | shape,
          owner: b.owner,
        });
      }
      ev.push({ e: 'boom', x: tx, y: ty, owner: b.owner, n: 1 });
    }
    for (const [r, n] of count) if (n >= 3) ev.push({ e: 'chain', pid: r.owner, n });
  }

  /** What a burning crate leaves behind. */
  drop(): number {
    if (!this.items.length || this.rnd() >= DROP_CHANCE) return FLOOR;
    const total = this.items.reduce((a, k) => a + ITEM_WEIGHT[k], 0);
    let r = this.rnd() * total;
    for (const k of this.items) {
      r -= ITEM_WEIGHT[k];
      if (r < 0) return itemCode(k);
    }
    return itemCode(this.items[0]);
  }

  expireFlames(now: number) {
    for (const [i, f] of this.flames) {
      if (f.until > now) continue;
      this.flames.delete(i);
      const left = this.burning.get(i);
      if (left !== undefined) {
        this.burning.delete(i);
        if (this.tiles[i] === CRATE) this.setTile(i, left);
      }
    }
  }

  /** Players in a flame are out – unless their bubble pops. */
  burn(now: number, ev: ArenaEvent[]) {
    for (const p of this.players) {
      if (!p.alive || now < p.graceUntil) continue;
      const f = this.flames.get(this.idx(Math.round(p.x), Math.round(p.y)));
      if (!f) continue;
      if (p.kit.bubble) {
        p.kit.bubble = false;
        p.popped = true;
        p.graceUntil = now + GRACE_MS;
        ev.push({ e: 'pop', pid: p.pid }, { e: 'kit', pid: p.pid });
        continue;
      }
      this.out(p, f.owner, 'flame', ev);
    }
  }

  out(p: Bomber, by: string | null, how: OutHow, ev: ArenaEvent[]) {
    if (!p.alive) return;
    p.alive = false;
    p.moving = false;
    p.ghost = this.ghosts;
    p.outTick = this.tickN;
    p.how = how;
    const killer = by && by !== p.pid ? this.byPid.get(by) : undefined;
    const mate = killer && killer.team !== null && killer.team === p.team;
    p.by = killer ? killer.pid : null;
    if (killer && !mate) killer.kills++;
    // the own bombs stay; the stick is let go
    p.sx = 0;
    p.sy = 0;
    ev.push({ e: 'out', pid: p.pid, by: p.by, how });
  }

  /** A player whose phone is gone too long. */
  sleep(pid: string, ev: ArenaEvent[]) {
    const p = this.byPid.get(pid);
    if (p && p.alive && !this.over) this.out(p, null, 'sleep', ev);
  }

  // ------------------------------------------------------------------ items

  pickups(now: number, ev: ArenaEvent[]) {
    for (const p of this.players) {
      if (!p.alive) continue;
      const tx = Math.round(p.x),
        ty = Math.round(p.y);
      const i = this.idx(tx, ty);
      const kind = itemOf(this.tiles[i]);
      if (!kind) continue;
      this.setTile(i, FLOOR);
      const k = p.kit;
      let curse: Curse | undefined;
      if (kind === 'bomb') k.bombs = Math.min(MAX_BOMBS, k.bombs + 1);
      else if (kind === 'range') k.range = Math.min(MAX_RANGE, k.range + 1);
      else if (kind === 'speed') k.speed = Math.min(MAX_SPEED_LEVEL, k.speed + 1);
      else if (kind === 'mystery') {
        curse = CURSES[Math.floor(this.rnd() * CURSES.length)];
        p.curse = curse;
        p.curseUntil = now + CURSE_MS;
      } else k[kind] = true;
      ev.push({ e: 'pickup', pid: p.pid, kind, x: tx, y: ty, curse }, { e: 'kit', pid: p.pid });
    }
  }

  /** A ghost drops its one gift: a random item (sometimes a mystery) on a free floor tile. */
  gift(p: Bomber, ev: ArenaEvent[]) {
    const tx = Math.round(p.x),
      ty = Math.round(p.y);
    const i = this.idx(tx, ty);
    if (this.tiles[i] !== FLOOR || this.bombAt(tx, ty) || this.flames.has(i)) return;
    const pool = this.items.length ? this.items : (['mystery'] as ItemKind[]);
    const kind =
      this.rnd() < 0.3 && pool.includes('mystery')
        ? 'mystery'
        : pool[Math.floor(this.rnd() * pool.length)];
    this.setTile(i, itemCode(kind));
    p.gift = false;
    ev.push({ e: 'gift', pid: p.pid, x: tx, y: ty });
  }

  // ------------------------------------------------------------------ the end

  sudden(now: number, ev: ArenaEvent[]) {
    if (now < this.suddenAt) return;
    if (!this.suddenOn) {
      this.suddenOn = true;
      ev.push({ e: 'sudden' });
    }
    const due = Math.floor((now - this.suddenAt) / this.wallEvery) + 1;
    while (this.wallIdx < Math.min(due, this.wall.length)) {
      const i = this.wall[this.wallIdx++];
      const x = i % this.w,
        y = (i - x) / this.w;
      this.setTile(i, PILLAR);
      this.flames.delete(i);
      this.burning.delete(i);
      this.bombs = this.bombs.filter((b) => Math.round(b.x) !== x || Math.round(b.y) !== y);
      for (const p of this.players)
        if (p.alive && Math.round(p.x) === x && Math.round(p.y) === y)
          this.out(p, null, 'wall', ev);
    }
  }

  /** Who is still in it: one side left (a player, or a team) → over. */
  checkOver(now: number, ev: ArenaEvent[]) {
    const alive = this.players.filter((p) => p.alive);
    const sides = new Set(alive.map((p) => (p.team !== null ? `t${p.team}` : p.pid)));
    const multi = this.players.length > 1;
    if (multi && sides.size > 1 && now < this.endsAt) return;
    if (!multi && alive.length && now < this.endsAt) return;
    this.over = true;
    let winners: Bomber[] = alive;
    // a team wins together, also its members who are out
    if (alive.length && alive[0].team !== null && sides.size === 1)
      winners = this.players.filter((p) => p.team === alive[0].team);
    // everybody out in the same step: they share the win
    if (!alive.length && this.players.length) {
      const last = Math.max(...this.players.map((p) => p.outTick));
      winners = this.players.filter((p) => p.outTick === last);
    }
    this.winners = winners.map((p) => p.pid);
    for (const p of this.players) this.places.set(p.pid, this.placeOf(p, winners));
    ev.push({ e: 'over', winners: this.winners });
  }

  placeOf(p: Bomber, winners: Bomber[]): number {
    if (winners.includes(p)) return 1;
    // 1 + everybody who lasted longer (still in it, a winner, or out in a later step)
    const better = this.players.filter(
      (q) => q !== p && (winners.includes(q) || q.alive || q.outTick > p.outTick),
    ).length;
    return 1 + better;
  }

  /** Places so far (players who are out), for the TV. */
  livePlaces(): Record<string, number> {
    if (this.over) return Object.fromEntries(this.places);
    const out: Record<string, number> = {};
    for (const p of this.players) if (!p.alive) out[p.pid] = this.placeOf(p, []);
    return out;
  }

  // ------------------------------------------------------------------ the wire

  rows(now: number): PlayerRow[] {
    return this.players.map((p) => {
      let f = 0;
      if (p.alive) f |= F_ALIVE;
      if (p.moving) f |= F_MOVING;
      if (p.kit.bubble) f |= F_BUBBLE;
      if (p.ghost) f |= F_GHOST;
      if (p.curse) f |= F_CURSE;
      if (p.ghost && p.gift) f |= F_GIFT;
      if (now < p.graceUntil) f |= F_GRACE;
      return [Math.round(p.x * 100), Math.round(p.y * 100), p.dir, f];
    });
  }

  bombRows(now: number): BombRow[] {
    return this.bombs.map((b) => [
      b.id,
      Math.round(b.x * 100),
      Math.round(b.y * 100),
      b.range,
      Math.max(0, Math.round((b.explodeAt - now) / 100)),
    ]);
  }

  flameRows(): FlameRow[] {
    return [...this.flames].map(([i, f]) => [i, f.shape]);
  }

  /** The tick for the TV or the phones (each has its own buffer of changed tiles). */
  tick(now: number, forPhone: boolean, full: boolean): ArenaTick {
    const d = forPhone ? this.diffPhone : this.diffHost;
    const t: ArenaTick = {
      a: this.id,
      p: this.rows(now),
      b: this.bombRows(now),
      f: this.flameRows(),
      d: d.splice(0),
    };
    if (full) t.full = encodeTiles(this.tiles);
    return t;
  }

  encoded(): string {
    return encodeTiles(this.tiles);
  }
}
