/**
 * The simulation of Hordenalarm: survivors, zombies, bullets and pickups on one map. Plain state
 * plus `step(dt, now) → WorldEvent[]` – no timers, no I/O, so the tests can drive it tick by tick.
 * The game around it (waves, breaks, views, scoring) is index.ts.
 */
import {
  buildMap,
  distanceField,
  lineFree,
  maxHpOf,
  packAngle,
  solidAt,
  weaponsAt,
  xpFor,
  AIM_ASSIST,
  BOSS_CHARGE_EVERY,
  BOSS_CHARGE_MS,
  BOSS_CHARGE_SPEED,
  BOSS_SUMMON_EVERY,
  BOSS_SUMMON_N,
  BOSS_WINDUP_MS,
  DIFFICULTY,
  FIRE_DEAD,
  HP_PER_LEVEL,
  MAX_LEVEL,
  MAX_ZOMBIES,
  MOVE_DEAD,
  PICKUP_MS,
  PICKUPS,
  PLAYER_R,
  PLAYER_SPEED,
  P_ALIVE,
  P_DOWN,
  P_HURT,
  P_MOVING,
  P_SHOT,
  REVIVE_HP,
  REVIVE_MS,
  REVIVE_RANGE,
  WEAPON,
  WEAPONS,
  ZOMBIE,
  ZOMBIES,
  Z_BITE,
  Z_CHARGE,
  Z_HURT,
  Z_MOVING,
  Z_WINDUP,
  DMG_PER_LEVEL,
  type BulletRow,
  type Difficulty,
  type HordeMap,
  type HordeTick,
  type MapId,
  type MeRow,
  type PickupKind,
  type PickupRow,
  type PlayerRow,
  type WavePlan,
  type WeaponId,
  type ZombieKind,
  type ZombieRow,
} from '../../../shared/games/horde.ts';

export interface Survivor {
  pid: string;
  x: number;
  y: number;
  /** facing / aim (radians, 0 = right, + = clockwise on the screen) */
  aim: number;
  /** the sticks */
  mx: number;
  my: number;
  ax: number;
  ay: number;
  alive: boolean;
  down: boolean;
  hp: number;
  level: number;
  xp: number;
  kills: number;
  score: number;
  weapons: WeaponId[];
  weapon: WeaponId;
  ammo: Record<WeaponId, number>;
  nextShot: number;
  hurtUntil: number;
  shot: boolean;
  moving: boolean;
  /** ms a teammate has stood next to this downed survivor */
  revive: number;
  revives: number;
  /** damage taken in the current wave (achievement) */
  hurtThisWave: number;
}

export interface Zombie {
  id: number;
  kind: ZombieKind;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  speed: number;
  /** body radius (zombies push each other apart with it) */
  r: number;
  dmg: number;
  nextBite: number;
  hurtUntil: number;
  biteUntil: number;
  moving: boolean;
  // the boss
  nextCharge: number;
  windupUntil: number;
  chargeUntil: number;
  cdx: number;
  cdy: number;
  nextSummon: number;
}

export interface Bullet {
  id: number;
  owner: string;
  w: WeaponId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** tiles it can still fly */
  left: number;
  dmg: number;
  pierce: number;
  hit: Set<number>;
}

export interface Pickup {
  id: number;
  kind: PickupKind;
  x: number;
  y: number;
  until: number;
}

export type WorldEvent =
  | { e: 'shot'; pid: string; w: WeaponId }
  | { e: 'boom'; x: number; y: number; r: number }
  | { e: 'kill'; pid: string | null; kind: ZombieKind; x: number; y: number; pts: number }
  | { e: 'hit'; pid: string; dmg: number }
  | { e: 'level'; pid: string; level: number; unlock: WeaponId | null }
  | { e: 'down'; pid: string }
  | { e: 'revive'; pid: string; by: string | null }
  | { e: 'pickup'; pid: string; kind: PickupKind; x: number; y: number }
  | { e: 'summon'; x: number; y: number }
  /** the HUD of a survivor changed (weapon, ammo ran out) */
  | { e: 'hud'; pid: string };

/** zombies never use a bigger radius than this against walls (big ones fit through 1-tile gaps) */
const WALL_R = 0.45;
/** the flow field is rebuilt this often (ms) */
const FIELD_MS = 250;
/** zombies this close (tiles) with a free line go straight for the survivor */
const CHASE = 2.5;
const BULLET_STEP = 0.2;
const HURT_MS = 150;
const DROP: Record<PickupKind, number> = { med: 0.05, ammo: 0.09 };
const MED_HP = 35;
const AMMO_SHARE = 0.4;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export interface WorldOpts {
  map: MapId;
  pids: string[];
  difficulty: Difficulty;
  /** random numbers (tests pass a fixed one) */
  random?: () => number;
}

export class World {
  map: HordeMap;
  tiles: Uint8Array;
  w: number;
  h: number;
  difficulty: Difficulty;
  rand: () => number;
  survivors: Survivor[] = [];
  byPid = new Map<string, Survivor>();
  zombies: Zombie[] = [];
  bullets: Bullet[] = [];
  pickups: Pickup[] = [];
  nextId = 1;
  field: Int16Array;
  fieldAt = -1e9;
  /** zombies still to come in this wave, and when the next one comes */
  queue: ZombieKind[] = [];
  spawnEvery = 1;
  nextSpawnAt = 0;
  waveHp = 1;
  bossHp = 1;
  /** the boss of this wave is on the map or still to come */
  bossesBeaten = 0;
  pickupsChanged = true;

  constructor({ map, pids, difficulty, random = Math.random }: WorldOpts) {
    this.map = buildMap(map);
    this.tiles = this.map.tiles;
    this.w = this.map.w;
    this.h = this.map.h;
    this.difficulty = difficulty;
    this.rand = random;
    this.field = new Int16Array(this.w * this.h);
    for (const pid of pids) this.add(pid);
  }

  get order(): string[] {
    return this.survivors.map((s) => s.pid);
  }

  /** A new survivor at a spawn tile (also late joiners). */
  add(pid: string): Survivor {
    const old = this.byPid.get(pid);
    if (old) return old;
    const i = this.survivors.length;
    const [sx, sy] = this.map.spawns[i % this.map.spawns.length];
    // more players than spawn tiles: a little beside it
    const k = Math.floor(i / this.map.spawns.length);
    const s: Survivor = {
      pid,
      x: sx + 0.5 + (k % 2 ? 0.3 : -0.3) * (k ? 1 : 0),
      y: sy + 0.5,
      aim: Math.PI / 2,
      mx: 0,
      my: 0,
      ax: 0,
      ay: 0,
      alive: true,
      down: false,
      hp: maxHpOf(1),
      level: 1,
      xp: 0,
      kills: 0,
      score: 0,
      weapons: ['pistol'],
      weapon: 'pistol',
      ammo: Object.fromEntries(WEAPONS.map((w) => [w, 0])) as Record<WeaponId, number>,
      nextShot: 0,
      hurtUntil: 0,
      shot: false,
      moving: false,
      revive: 0,
      revives: 0,
      hurtThisWave: 0,
    };
    this.survivors.push(s);
    this.byPid.set(pid, s);
    return s;
  }

  /** The sticks of a phone (already checked). */
  input(pid: string, mx: number, my: number, ax: number, ay: number) {
    const s = this.byPid.get(pid);
    if (!s) return;
    s.mx = mx;
    s.my = my;
    s.ax = ax;
    s.ay = ay;
  }

  /** A phone is gone: its survivor stands still. */
  release(pid: string) {
    this.input(pid, 0, 0, 0, 0);
  }

  /** The next (d = 1) or previous (d = -1) weapon that can shoot. */
  cycle(pid: string, d: number): boolean {
    const s = this.byPid.get(pid);
    if (!s || !s.alive) return false;
    const list = s.weapons.filter((w) => w === 'pistol' || s.ammo[w] > 0);
    if (list.length < 2) return false;
    const i = list.indexOf(s.weapon);
    s.weapon = list[(i + (d < 0 ? -1 : 1) + list.length) % list.length];
    return true;
  }

  // ------------------------------------------------------------------ waves

  /** Queues the zombies of a wave (kinds shuffled; the boss comes first, after a few seconds). */
  startWave(plan: WavePlan, now: number, bossIndex = 1) {
    const kinds: ZombieKind[] = [];
    for (let i = 0; i < plan.count; i++) {
      const r = this.rand();
      kinds.push(r < plan.brutes ? 'brute' : r < plan.brutes + plan.runners ? 'runner' : 'walker');
    }
    // the first ones of a wave are walkers: a gentle start
    kinds.sort(() => this.rand() - 0.5);
    for (let i = 0; i < Math.min(3, kinds.length); i++) kinds[i] = 'walker';
    if (plan.boss) kinds.splice(Math.min(4, kinds.length), 0, 'boss');
    this.queue = kinds;
    this.spawnEvery = plan.every;
    this.nextSpawnAt = now + 800;
    this.waveHp = plan.hp;
    const players = this.survivors.length;
    this.bossHp =
      (0.6 + 0.4 * players) * (1 + 0.3 * (bossIndex - 1)) * DIFFICULTY[this.difficulty].hp;
    for (const s of this.survivors) s.hurtThisWave = 0;
  }

  /** zombies of the wave still to beat (on the map or still to come) */
  left(): number {
    return this.queue.length + this.zombies.length;
  }

  /** The break between waves: the downed get up, everybody heals a bit. */
  rest() {
    for (const s of this.survivors) {
      const max = maxHpOf(s.level);
      if (s.down) {
        s.down = false;
        s.alive = true;
        s.hp = Math.round(max * 0.5);
        s.revive = 0;
      } else if (s.alive) s.hp = Math.min(max, s.hp + 25);
    }
    this.bullets = [];
  }

  anyAlive(): boolean {
    return this.survivors.some((s) => s.alive);
  }

  // ------------------------------------------------------------------ the step

  step(dt: number, now: number): WorldEvent[] {
    const ev: WorldEvent[] = [];
    for (const s of this.survivors) s.shot = false;
    this.spawn(now, ev);
    for (const s of this.survivors) this.moveSurvivor(s, dt);
    for (const s of this.survivors) this.fire(s, now, ev);
    this.moveBullets(dt, now, ev);
    if (now - this.fieldAt >= FIELD_MS) this.buildField(now);
    for (const z of this.zombies) this.moveZombie(z, dt, now, ev);
    this.separate();
    this.bite(now, ev);
    this.revive(dt, ev);
    this.collect(now, ev);
    return ev;
  }

  // ------------------------------------------------------------------ movement

  blocked(x: number, y: number, r: number): boolean {
    for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++) {
      for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++)
        if (solidAt(this.tiles, this.w, this.h, tx, ty)) return true;
    }
    return false;
  }

  /**
   * Moves a body by (dx, dy), one axis after the other (so it slides along walls), in steps
   * shorter than its radius. Returns false when a wall stopped it.
   */
  move(e: { x: number; y: number }, dx: number, dy: number, r: number): boolean {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / (r * 0.8)));
    let free = true;
    for (let k = 0; k < n; k++) {
      const sx = dx / n,
        sy = dy / n;
      if (sx) {
        const nx = e.x + sx;
        if (!this.blocked(nx, e.y, r)) e.x = nx;
        else {
          free = false;
          const snap = sx > 0 ? Math.floor(nx + r) - r - 1e-3 : Math.floor(nx - r) + 1 + r + 1e-3;
          if (!this.blocked(snap, e.y, r) && Math.abs(snap - e.x) <= Math.abs(sx) + 1e-6)
            e.x = snap;
        }
      }
      if (sy) {
        const ny = e.y + sy;
        if (!this.blocked(e.x, ny, r)) e.y = ny;
        else {
          free = false;
          const snap = sy > 0 ? Math.floor(ny + r) - r - 1e-3 : Math.floor(ny - r) + 1 + r + 1e-3;
          if (!this.blocked(e.x, snap, r) && Math.abs(snap - e.y) <= Math.abs(sy) + 1e-6)
            e.y = snap;
        }
      }
    }
    return free;
  }

  moveSurvivor(s: Survivor, dt: number) {
    s.moving = false;
    if (!s.alive) return;
    const len = Math.hypot(s.mx, s.my);
    if (len > MOVE_DEAD) {
      const k = Math.min(1, len);
      const v = PLAYER_SPEED * k * dt;
      this.move(s, (s.mx / len) * v, (s.my / len) * v, PLAYER_R);
      s.moving = true;
      // without aiming, the survivor looks where it walks
      if (Math.hypot(s.ax, s.ay) <= FIRE_DEAD) s.aim = Math.atan2(s.my, s.mx);
    }
  }

  // ------------------------------------------------------------------ shooting

  damageMul(s: Survivor): number {
    return 1 + DMG_PER_LEVEL * (s.level - 1);
  }

  /** The aim angle with a little help: a zombie close to the stick direction is aimed at. */
  assisted(s: Survivor, angle: number, range: number): number {
    let best = angle,
      bestD = AIM_ASSIST;
    for (const z of this.zombies) {
      const dx = z.x - s.x,
        dy = z.y - s.y;
      const dist = Math.hypot(dx, dy);
      if (dist > range) continue;
      const a = Math.atan2(dy, dx);
      // nearer zombies may be a bit further off the line (they are bigger on the screen)
      const d = Math.abs(wrap(a - angle)) - Math.min(0.1, 0.25 / Math.max(1, dist));
      if (d < bestD && lineFree(this.tiles, this.w, this.h, s.x, s.y, z.x, z.y)) {
        bestD = d;
        best = a;
      }
    }
    return best;
  }

  fire(s: Survivor, now: number, ev: WorldEvent[]) {
    if (!s.alive) return;
    const len = Math.hypot(s.ax, s.ay);
    if (len <= FIRE_DEAD) return;
    const w = WEAPON[s.weapon];
    s.aim = this.assisted(s, Math.atan2(s.ay, s.ax), w.range);
    if (now < s.nextShot) return;
    if (w.ammo && s.ammo[s.weapon] <= 0) {
      s.weapon = 'pistol';
      ev.push({ e: 'hud', pid: s.pid });
      return;
    }
    s.nextShot = now + w.cd;
    if (w.ammo) s.ammo[s.weapon]--;
    const dmg = w.dmg * this.damageMul(s);
    for (let i = 0; i < w.pellets; i++) {
      const spread =
        w.pellets > 1
          ? (i / (w.pellets - 1) - 0.5) * w.spread + (this.rand() - 0.5) * 0.06
          : (this.rand() - 0.5) * w.spread;
      const a = s.aim + spread;
      const speed = w.speed * (w.pellets > 1 ? 0.9 + this.rand() * 0.2 : 1);
      const ox = s.x + Math.cos(a) * 0.35,
        oy = s.y + Math.sin(a) * 0.35;
      this.bullets.push({
        id: this.nextId++,
        owner: s.pid,
        w: s.weapon,
        x: ox,
        y: oy,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        left: w.range,
        dmg,
        pierce: w.pierce,
        hit: new Set(),
      });
    }
    s.shot = true;
    ev.push({ e: 'shot', pid: s.pid, w: s.weapon });
    // out of ammo: back to the pistol
    if (w.ammo && s.ammo[s.weapon] <= 0) {
      s.weapon = 'pistol';
      ev.push({ e: 'hud', pid: s.pid });
    }
  }

  moveBullets(dt: number, now: number, ev: WorldEvent[]) {
    const keep: Bullet[] = [];
    for (const b of this.bullets) {
      const speed = Math.hypot(b.vx, b.vy);
      let dist = Math.min(speed * dt, b.left);
      let alive = true;
      while (dist > 1e-6 && alive) {
        const step = Math.min(BULLET_STEP, dist);
        dist -= step;
        b.left -= step;
        b.x += (b.vx / speed) * step;
        b.y += (b.vy / speed) * step;
        if (solidAt(this.tiles, this.w, this.h, Math.floor(b.x), Math.floor(b.y))) {
          // back to the last free point, so the launcher bursts in front of the wall
          b.x -= (b.vx / speed) * step;
          b.y -= (b.vy / speed) * step;
          alive = false;
          break;
        }
        for (const z of this.zombies) {
          if (z.hp <= 0 || b.hit.has(z.id)) continue;
          if (Math.hypot(z.x - b.x, z.y - b.y) > z.r + 0.08) continue;
          b.hit.add(z.id);
          if (WEAPON[b.w].splash) {
            alive = false;
            break;
          }
          this.hurt(z, b.dmg, b.owner, now, ev);
          if (--b.pierce <= 0) {
            alive = false;
            break;
          }
        }
      }
      if (b.left <= 1e-6) alive = false;
      if (alive) keep.push(b);
      else if (WEAPON[b.w].splash) this.burst(b, now, ev);
    }
    this.bullets = keep;
    this.zombies = this.zombies.filter((z) => z.hp > 0);
  }

  /** The launcher's grenade bursts: damage falls off to half at the edge. */
  burst(b: Bullet, now: number, ev: WorldEvent[]) {
    const r = WEAPON[b.w].splash;
    ev.push({ e: 'boom', x: b.x, y: b.y, r });
    for (const z of this.zombies) {
      if (z.hp <= 0) continue;
      const d = Math.hypot(z.x - b.x, z.y - b.y) - z.r;
      if (d > r) continue;
      this.hurt(z, b.dmg * (1 - (0.5 * Math.max(0, d)) / r), b.owner, now, ev);
    }
  }

  hurt(z: Zombie, dmg: number, by: string | null, now: number, ev: WorldEvent[]) {
    if (z.hp <= 0) return;
    z.hp -= dmg;
    z.hurtUntil = now + HURT_MS;
    if (z.hp > 0) return;
    const def = ZOMBIE[z.kind];
    const s = by ? this.byPid.get(by) : undefined;
    if (s) {
      s.kills++;
      s.score += def.pts;
      this.gainXp(s, def.xp, ev);
    }
    if (z.kind === 'boss') {
      this.bossesBeaten++;
      // everybody standing gets a share
      for (const o of this.survivors)
        if (o !== s && o.alive) this.gainXp(o, Math.round(def.xp / 4), ev);
      this.drop('med', z.x - 0.4, z.y, now);
      this.drop('ammo', z.x + 0.4, z.y, now);
    } else {
      const r = this.rand();
      if (r < DROP.med) this.drop('med', z.x, z.y, now);
      else if (r < DROP.med + DROP.ammo) this.drop('ammo', z.x, z.y, now);
    }
    ev.push({ e: 'kill', pid: by, kind: z.kind, x: z.x, y: z.y, pts: def.pts });
  }

  gainXp(s: Survivor, xp: number, ev: WorldEvent[]) {
    if (s.level >= MAX_LEVEL) return;
    s.xp += xp;
    while (s.level < MAX_LEVEL && s.xp >= xpFor(s.level)) {
      s.xp -= xpFor(s.level);
      s.level++;
      if (s.alive) s.hp = Math.min(maxHpOf(s.level), s.hp + HP_PER_LEVEL + 20);
      const unlock = weaponsAt(s.level).find((w) => !s.weapons.includes(w)) ?? null;
      if (unlock) {
        s.weapons.push(unlock);
        s.ammo[unlock] = Math.round(WEAPON[unlock].ammo / 2);
        // a new weapon goes straight into the hand
        if (s.alive) s.weapon = unlock;
      }
      ev.push({ e: 'level', pid: s.pid, level: s.level, unlock });
    }
    if (s.level >= MAX_LEVEL) s.xp = 0;
  }

  drop(kind: PickupKind, x: number, y: number, now: number) {
    if (solidAt(this.tiles, this.w, this.h, Math.floor(x), Math.floor(y))) return;
    this.pickups.push({ id: this.nextId++, kind, x, y, until: now + PICKUP_MS });
    this.pickupsChanged = true;
  }

  // ------------------------------------------------------------------ zombies

  spawn(now: number, ev: WorldEvent[]) {
    if (!this.queue.length || now < this.nextSpawnAt || this.zombies.length >= MAX_ZOMBIES) return;
    const kind = this.queue.shift()!;
    // a gate not right next to the survivors, but not on the far side of the map either (if there is one)
    const alive = this.survivors.filter((s) => s.alive);
    const near = (gx: number, gy: number) =>
      Math.min(...alive.map((s) => Math.hypot(s.x - gx - 0.5, s.y - gy - 0.5)));
    const far = this.map.gates.filter(([gx, gy]) => near(gx, gy) > 6);
    const good = far.filter(([gx, gy]) => near(gx, gy) < 18);
    const gates = good.length ? good : far.length ? far : this.map.gates;
    const [gx, gy] = gates[Math.floor(this.rand() * gates.length)];
    this.addZombie(kind, gx + 0.5, gy + 0.5, now);
    this.nextSpawnAt = now + this.spawnEvery * 1000 * (0.6 + this.rand() * 0.8);
    if (kind === 'boss') ev.push({ e: 'summon', x: gx + 0.5, y: gy + 0.5 });
  }

  addZombie(kind: ZombieKind, x: number, y: number, now: number): Zombie {
    const def = ZOMBIE[kind];
    const d = DIFFICULTY[this.difficulty];
    const hp = kind === 'boss' ? def.hp * this.bossHp : def.hp * this.waveHp;
    const z: Zombie = {
      id: this.nextId++,
      kind,
      x,
      y,
      hp,
      maxHp: hp,
      speed: def.speed * (0.9 + this.rand() * 0.2),
      r: def.r,
      dmg: def.dmg * d.dmg,
      nextBite: 0,
      hurtUntil: 0,
      biteUntil: 0,
      moving: false,
      nextCharge: now + BOSS_CHARGE_EVERY,
      windupUntil: 0,
      chargeUntil: 0,
      cdx: 0,
      cdy: 0,
      nextSummon: now + BOSS_SUMMON_EVERY,
    };
    this.zombies.push(z);
    return z;
  }

  buildField(now: number) {
    this.fieldAt = now;
    const from = this.survivors
      .filter((s) => s.alive)
      .map((s) => Math.floor(s.y) * this.w + Math.floor(s.x));
    distanceField(this.tiles, this.w, this.h, from, this.field);
  }

  nearest(x: number, y: number): Survivor | null {
    let best: Survivor | null = null,
      bd = Infinity;
    for (const s of this.survivors) {
      if (!s.alive) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  /** Where a zombie wants to go: straight at a close survivor, else down the flow field. */
  heading(z: Zombie): [number, number] | null {
    const s = this.nearest(z.x, z.y);
    if (!s) return null;
    const dist = Math.hypot(s.x - z.x, s.y - z.y);
    if (dist < CHASE && lineFree(this.tiles, this.w, this.h, z.x, z.y, s.x, s.y))
      return [s.x - z.x, s.y - z.y];
    const tx = Math.floor(z.x),
      ty = Math.floor(z.y);
    const here = this.field[ty * this.w + tx];
    if (here < 0) return [s.x - z.x, s.y - z.y];
    let best = here,
      bx = -1,
      by = -1;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = tx + dx,
          ny = ty + dy;
        if (solidAt(this.tiles, this.w, this.h, nx, ny)) continue;
        // diagonal only when both sides are free (no cutting corners)
        if (
          dx &&
          dy &&
          (solidAt(this.tiles, this.w, this.h, tx + dx, ty) ||
            solidAt(this.tiles, this.w, this.h, tx, ty + dy))
        )
          continue;
        const d = this.field[ny * this.w + nx];
        // a diagonal step counts a little more, so straight ways win a tie
        const score = d + (dx && dy ? 0.4 : 0);
        if (d >= 0 && score < best) {
          best = score;
          bx = nx;
          by = ny;
        }
      }
    }
    if (bx < 0) return [s.x - z.x, s.y - z.y];
    return [bx + 0.5 - z.x, by + 0.5 - z.y];
  }

  moveZombie(z: Zombie, dt: number, now: number, ev: WorldEvent[]) {
    z.moving = false;
    const wr = Math.min(z.r, WALL_R);
    if (z.kind === 'boss' && this.bossMove(z, dt, now, wr, ev)) return;
    const dir = this.heading(z);
    if (!dir) return;
    const len = Math.hypot(dir[0], dir[1]);
    if (len < 1e-3) return;
    const v = z.speed * dt;
    this.move(z, (dir[0] / len) * v, (dir[1] / len) * v, wr);
    z.moving = true;
  }

  /** The boss: wind up, then charge in a straight line; now and then it calls walkers. True: it moved itself. */
  bossMove(z: Zombie, dt: number, now: number, wr: number, ev: WorldEvent[]): boolean {
    if (now >= z.nextSummon && this.zombies.length < MAX_ZOMBIES - BOSS_SUMMON_N) {
      z.nextSummon = now + BOSS_SUMMON_EVERY;
      for (let i = 0; i < BOSS_SUMMON_N; i++) {
        const a = (i / BOSS_SUMMON_N) * Math.PI * 2 + this.rand();
        const x = z.x + Math.cos(a) * 1.3,
          y = z.y + Math.sin(a) * 1.3;
        if (!this.blocked(x, y, 0.3)) this.addZombie('walker', x, y, now);
      }
      ev.push({ e: 'summon', x: z.x, y: z.y });
    }
    if (z.chargeUntil > now) {
      z.moving = true;
      const free = this.move(z, z.cdx * BOSS_CHARGE_SPEED * dt, z.cdy * BOSS_CHARGE_SPEED * dt, wr);
      if (!free) z.chargeUntil = now;
      return true;
    }
    if (z.windupUntil > now) return true;
    if (z.windupUntil && z.windupUntil <= now && !z.chargeUntil) {
      // the windup is over: off it goes
      const s = this.nearest(z.x, z.y);
      const dx = s ? s.x - z.x : 1,
        dy = s ? s.y - z.y : 0;
      const l = Math.hypot(dx, dy) || 1;
      z.cdx = dx / l;
      z.cdy = dy / l;
      z.chargeUntil = now + BOSS_CHARGE_MS;
      return true;
    }
    if (z.chargeUntil && z.chargeUntil <= now) {
      z.chargeUntil = 0;
      z.windupUntil = 0;
      z.nextCharge = now + BOSS_CHARGE_EVERY;
    }
    if (now >= z.nextCharge) {
      const s = this.nearest(z.x, z.y);
      if (
        s &&
        Math.hypot(s.x - z.x, s.y - z.y) < 9 &&
        lineFree(this.tiles, this.w, this.h, z.x, z.y, s.x, s.y)
      ) {
        z.windupUntil = now + BOSS_WINDUP_MS;
        return true;
      }
      z.nextCharge = now + 1000;
    }
    return false;
  }

  /** Zombies push each other apart, and out of the survivors. */
  separate() {
    const zs = this.zombies;
    for (let i = 0; i < zs.length; i++) {
      const a = zs[i];
      for (let j = i + 1; j < zs.length; j++) {
        const b = zs[j];
        const dx = b.x - a.x,
          dy = b.y - a.y;
        const min = (a.r + b.r) * 0.85;
        if (Math.abs(dx) > min || Math.abs(dy) > min) continue;
        const d = Math.hypot(dx, dy);
        if (d >= min) continue;
        const push = min - d;
        const nx = d > 1e-4 ? dx / d : Math.cos(a.id),
          ny = d > 1e-4 ? dy / d : Math.sin(a.id);
        // the heavier one moves less
        const wa = (b.r * b.r) / (a.r * a.r + b.r * b.r);
        this.move(a, -nx * push * wa, -ny * push * wa, Math.min(a.r, WALL_R));
        this.move(b, nx * push * (1 - wa), ny * push * (1 - wa), Math.min(b.r, WALL_R));
      }
      for (const s of this.survivors) {
        if (!s.alive) continue;
        const dx = a.x - s.x,
          dy = a.y - s.y;
        const min = a.r + PLAYER_R;
        const d = Math.hypot(dx, dy);
        if (d >= min) continue;
        const nx = d > 1e-4 ? dx / d : 1,
          ny = d > 1e-4 ? dy / d : 0;
        this.move(a, nx * (min - d), ny * (min - d), Math.min(a.r, WALL_R));
      }
    }
  }

  bite(now: number, ev: WorldEvent[]) {
    for (const z of this.zombies) {
      if (now < z.nextBite) continue;
      for (const s of this.survivors) {
        if (!s.alive) continue;
        if (Math.hypot(s.x - z.x, s.y - z.y) > z.r + PLAYER_R + 0.12) continue;
        z.nextBite = now + ZOMBIE[z.kind].cd;
        z.biteUntil = now + 250;
        const dmg = Math.round(z.dmg * (z.chargeUntil > now ? 1.3 : 1));
        s.hp -= dmg;
        s.hurtUntil = now + 300;
        s.hurtThisWave += dmg;
        ev.push({ e: 'hit', pid: s.pid, dmg });
        if (s.hp <= 0) {
          s.hp = 0;
          s.alive = false;
          s.down = true;
          s.revive = 0;
          s.mx = s.my = s.ax = s.ay = 0;
          ev.push({ e: 'down', pid: s.pid });
        }
        break;
      }
    }
  }

  /** A teammate standing next to a downed survivor brings them back. */
  revive(dt: number, ev: WorldEvent[]) {
    for (const s of this.survivors) {
      if (!s.down) continue;
      const helper = this.survivors.find(
        (o) => o.alive && Math.hypot(o.x - s.x, o.y - s.y) <= REVIVE_RANGE,
      );
      if (!helper) {
        s.revive = Math.max(0, s.revive - dt * 2000);
        continue;
      }
      s.revive += dt * 1000;
      if (s.revive < REVIVE_MS) continue;
      s.down = false;
      s.alive = true;
      s.revive = 0;
      s.hp = Math.round(maxHpOf(s.level) * REVIVE_HP);
      helper.revives++;
      ev.push({ e: 'revive', pid: s.pid, by: helper.pid });
    }
  }

  collect(now: number, ev: WorldEvent[]) {
    const before = this.pickups.length;
    this.pickups = this.pickups.filter((p) => {
      if (now >= p.until) return false;
      for (const s of this.survivors) {
        if (!s.alive || Math.hypot(s.x - p.x, s.y - p.y) > 0.65) continue;
        if (p.kind === 'med') {
          const max = maxHpOf(s.level);
          if (s.hp >= max) continue;
          s.hp = Math.min(max, s.hp + MED_HP);
        } else {
          const need = s.weapons.filter((w) => WEAPON[w].ammo && s.ammo[w] < WEAPON[w].ammo);
          if (!need.length) continue;
          for (const w of need)
            s.ammo[w] = Math.min(
              WEAPON[w].ammo,
              s.ammo[w] + Math.round(WEAPON[w].ammo * AMMO_SHARE),
            );
        }
        ev.push({ e: 'pickup', pid: s.pid, kind: p.kind, x: p.x, y: p.y });
        return false;
      }
      return true;
    });
    if (this.pickups.length !== before) this.pickupsChanged = true;
  }

  // ------------------------------------------------------------------ the wire

  tick(now: number): HordeTick {
    const p: PlayerRow[] = this.survivors.map((s) => [
      Math.round(s.x * 100),
      Math.round(s.y * 100),
      packAngle(s.aim),
      (s.alive ? P_ALIVE : 0) |
        (s.down ? P_DOWN : 0) |
        (s.moving ? P_MOVING : 0) |
        (s.shot ? P_SHOT : 0) |
        (now < s.hurtUntil ? P_HURT : 0),
      Math.max(0, Math.round(s.hp)),
      maxHpOf(s.level),
      WEAPONS.indexOf(s.weapon),
      Math.round(Math.min(1, s.revive / REVIVE_MS) * 100),
    ]);
    const z: ZombieRow[] = this.zombies.map((q) => [
      q.id,
      Math.round(q.x * 100),
      Math.round(q.y * 100),
      ZOMBIES.indexOf(q.kind),
      (q.moving ? Z_MOVING : 0) |
        (now < q.hurtUntil ? Z_HURT : 0) |
        (now < q.biteUntil ? Z_BITE : 0) |
        (q.windupUntil > now ? Z_WINDUP : 0) |
        (q.chargeUntil > now ? Z_CHARGE : 0),
      Math.max(0, Math.round((q.hp / q.maxHp) * 100)),
    ]);
    const b: BulletRow[] = this.bullets.map((q) => [
      q.id,
      Math.round(q.x * 100),
      Math.round(q.y * 100),
      packAngle(Math.atan2(q.vy, q.vx)),
      WEAPONS.indexOf(q.w),
    ]);
    const k: PickupRow[] = this.pickups.map((q) => [
      q.id,
      Math.round(q.x * 100),
      Math.round(q.y * 100),
      PICKUPS.indexOf(q.kind),
    ]);
    return { p, z, b, k };
  }

  me(pid: string): MeRow {
    const s = this.byPid.get(pid);
    if (!s) return [0, 0, 0, -1, 1, 0, xpFor(1)];
    const w = WEAPON[s.weapon];
    return [
      Math.max(0, Math.round(s.hp)),
      maxHpOf(s.level),
      WEAPONS.indexOf(s.weapon),
      w.ammo ? s.ammo[s.weapon] : -1,
      s.level,
      s.xp,
      s.level >= MAX_LEVEL ? 0 : xpFor(s.level),
    ];
  }
}
