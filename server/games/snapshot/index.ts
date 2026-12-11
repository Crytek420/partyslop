import { RoundGame } from '../base.ts';
import { shuffle } from '../../util.ts';
import { cleanPad, NEUTRAL_PAD, type PadState } from '../../../shared/controller.ts';
import {
  buildMap,
  heightAt,
  photo,
  step,
  isBoost,
  itemCode,
  statusCode,
  ARM_MS,
  DAZZLE_MS,
  BANANA_R,
  CLAYMORE_R,
  GRENADE_BLAST,
  MAP_H,
  MAP_W,
  MAX_ZOOM,
  PICKUP_R,
  PICKUP_SPOTS,
  PICKUPS,
  SPEED_BOOST,
  STATUS_MS,
  STUNNED,
  TICK_MS,
  TINY_SCALE,
  TINY_SPEED,
  ZOOM_MS,
  type Hazard,
  type Item,
  type Mover,
  type PhotoInfo,
  type Pickup,
  type PickupKind,
  type SnapMap,
  type SnapMsg,
  type SnapSettings,
  type SnapTypes,
  type Status,
  type Target,
  type TickRow,
} from '../../../shared/games/snapshot.ts';
import { fly, launch, type Grenade } from './grenade.ts';
import type { GameDef } from '../../types.ts';
import type { SchemaField } from '../../../shared/protocol.ts';

const INTRO_MS = 12_000;
/** "Zeit um!" on the TV before the slideshow */
const DONE_MS = 3_500;
/** slideshow: the points count up, then the picture stays */
const RATE_MS = 2_000;
const HOLD_MS = 3_000;
const FINAL_MS = 6_000;
/** the TV keeps the last photos */
const PHOTOS_KEPT = 6;
const MAX_HAZARDS = 16;

interface Runner extends Mover {
  pid: string;
  pad: PadState;
  zoom: number;
  readyAt: number;
  album: Set<string>;
  shots: number;
  kept: number;
  /** how often this player was on a kept photo of somebody else */
  seen: number;
  status: Status | null;
  statusUntil: number;
  /** photographed: no moving, no photos until then */
  dazzledUntil: number;
  item: Item | null;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Schnappschuss Spektakel: all players run through the forest at the same time. The server
 * simulates everybody (shared/games/snapshot.ts) at 20 ticks per second from the pads of the phones:
 * walking, zooming, pickups, bananas, claymores and grenades (grenade.ts). It decides who is on a
 * photo and keeps the points secret until the slideshow at the end.
 */
class Snapshot extends RoundGame<SnapTypes, SnapSettings> {
  map: SnapMap;
  seed: number;
  order: string[];
  runners = new Map<string, Runner>();
  endsAt = 0;
  /** every photo with its points; the TV gets them without points while the round runs */
  photos: PhotoInfo[] = [];
  photoId = 0;
  tickN = 0;
  stopTick: (() => void) | null = null;
  stopRound: (() => void) | null = null;
  /** pickup spots: what lies there (null: taken – back at respawnAt) */
  spots: { kind: PickupKind | null; respawnAt: number }[] = [];
  hazards: Hazard[] = [];
  hazardId = 0;
  hazardAt = new Map<number, number>();
  grenades: Grenade[] = [];
  grenadeId = 0;
  // slideshow
  show: PhotoInfo[] = [];
  idx = 0;
  stage: 'rate' | 'hold' = 'rate';
  paused: string | null = null;
  final = false;
  totals = new Map<string, number>();

  constructor(ctx: Snapshot['ctx'], s: SnapSettings) {
    super(ctx, s);
    this.seed = Math.floor(Math.random() * 1e9);
    this.map = buildMap(this.seed);
    this.order = shuffle(ctx.participants());
    const spawns = shuffle([...this.map.spawns]);
    this.order.forEach((pid, i) => {
      const [x, y] = spawns[i % spawns.length];
      // a little apart if two share a spawn (more than 8 players)
      const off = Math.floor(i / spawns.length) * 1.5;
      const yaw = (Math.atan2(MAP_H / 2 - y, MAP_W / 2 - x) * 180) / Math.PI;
      this.runners.set(pid, {
        pid,
        x: x + off,
        y,
        yaw,
        pitch: 0,
        moving: false,
        zoom: 1,
        pad: { ...NEUTRAL_PAD },
        readyAt: 0,
        album: new Set(),
        shots: 0,
        kept: 0,
        seen: 0,
        status: null,
        statusUntil: 0,
        dazzledUntil: 0,
        item: null,
      });
      this.scores.set(pid, 0);
      this.totals.set(pid, 0);
    });
    const kinds = this.kinds();
    this.spots = PICKUP_SPOTS.map(() => ({
      kind: kinds.length ? kinds[Math.floor(Math.random() * kinds.length)] : null,
      respawnAt: 0,
    }));
  }

  /** the pickups that exist in this game */
  kinds(): PickupKind[] {
    return this.s.items
      ? (this.s.pickups || []).filter((k) => (PICKUPS as readonly string[]).includes(k))
      : [];
  }

  override start() {
    this.phase = 'intro';
    this.ctx.host({
      screen: 'intro',
      key: 'intro',
      endsAt: Date.now() + INTRO_MS,
      duration: this.s.duration,
      cooldown: this.s.cooldown,
      pickups: this.kinds(),
    });
    this.ctx.allPlayers(() => ({ screen: 'intro', key: 'intro', cooldown: this.s.cooldown }));
    this.after(INTRO_MS, () => this.go());
  }

  go() {
    this.phase = 'play';
    this.endsAt = Date.now() + this.s.duration * 1000;
    // the round is not a pending step: "Weiter" on the TV must not end it
    this.stopRound = this.ctx.timer(this.s.duration * 1000, () => this.timeUp());
    this.broadcast();
    this.loop();
  }

  loop() {
    this.stopTick = this.ctx.timer(TICK_MS, () => {
      this.tick(TICK_MS / 1000);
      if (this.phase === 'play') this.loop();
    });
  }

  // ------------------------------------------------------------------ the simulation

  /** slipped, trapped or dazzled by a flash */
  stunned(r: Runner, now = Date.now()): boolean {
    return now < r.dazzledUntil || (!!r.status && STUNNED.includes(r.status));
  }

  /** One status at a time: false when the player already has one. */
  setStatus(r: Runner, s: Status, now = Date.now()): boolean {
    if (r.status) return false;
    r.status = s;
    r.statusUntil = now + STATUS_MS[s];
    return true;
  }

  tick(dt: number) {
    const now = Date.now();
    let changed = false;
    for (const r of this.runners.values()) {
      if (r.status && now >= r.statusUntil) {
        r.status = null;
        changed = true;
      }
      if (r.dazzledUntil && now >= r.dazzledUntil) {
        r.dazzledUntil = 0;
        changed = true;
      }
      // a player whose phone dropped stands still; stunned players can only look up and down
      const online = this.ctx.isOnline(r.pid);
      const pad = !online ? NEUTRAL_PAD : this.stunned(r) ? { ...NEUTRAL_PAD, p: r.pad.p } : r.pad;
      const k = r.status === 'speed' ? SPEED_BOOST : r.status === 'tiny' ? TINY_SPEED : 1;
      step(this.map, r, pad, dt, k);
      // holding the shutter zooms in (only with a charged flash)
      if (online && r.pad.b & 1 && now >= r.readyAt && !this.stunned(r))
        r.zoom = Math.min(MAX_ZOOM, r.zoom + ((MAX_ZOOM - 1) * dt * 1000) / ZOOM_MS);
      else if (!(r.pad.b & 1)) r.zoom = Math.max(1, r.zoom - dt * 6);
      changed = this.collect(r, now) || changed;
      changed = this.trip(r, now) || changed;
    }
    changed = this.respawnPickups(now) || changed;
    for (const h of this.hazards) {
      if (!h.armed && now >= (this.hazardAt.get(h.id) || 0)) {
        h.armed = true;
        changed = true;
      }
    }
    changed = this.grenadesStep(dt, now) || changed;
    this.tickN++;
    // the phones draw everybody; the TV only shows the map
    this.ctx.broadcastEvent({
      e: 'tick',
      s: this.rows(),
      g: this.grenades.map((g) => [
        g.id,
        r2(g.x),
        r2(g.y),
        r2(g.z - heightAt(g.x, g.y, this.seed)),
      ]),
    });
    if (changed) this.broadcast();
  }

  /** Pickups under the feet: a boost needs a player without a status, an item an empty hand. */
  collect(r: Runner, now: number): boolean {
    let changed = false;
    this.spots.forEach((sp, i) => {
      if (!sp.kind) return;
      const [x, y] = PICKUP_SPOTS[i];
      if (Math.hypot(r.x - x, r.y - y) > PICKUP_R) return;
      const kind = sp.kind;
      if (isBoost(kind)) {
        if (!this.setStatus(r, kind, now)) return;
      } else {
        if (r.item || this.stunned(r)) return;
        r.item = kind;
      }
      sp.kind = null;
      sp.respawnAt = now + this.s.respawn * 1000;
      this.ctx.hostEvent({ e: 'pickup', pid: r.pid, kind, spot: i });
      changed = true;
    });
    return changed;
  }

  respawnPickups(now: number): boolean {
    const kinds = this.kinds();
    let changed = false;
    for (const sp of this.spots) {
      if (sp.kind || !kinds.length || now < sp.respawnAt) continue;
      sp.kind = kinds[Math.floor(Math.random() * kinds.length)];
      changed = true;
    }
    return changed;
  }

  /** Bananas and claymores: they only get players without a status (one status at a time). */
  trip(r: Runner, now: number): boolean {
    if (r.status) return false;
    for (const h of this.hazards) {
      if (!h.armed) continue;
      if (h.kind === 'claymore' && h.owner === r.pid) continue;
      const rad = h.kind === 'banana' ? BANANA_R : CLAYMORE_R;
      if (Math.hypot(r.x - h.x, r.y - h.y) > rad) continue;
      this.setStatus(r, h.kind === 'banana' ? 'slip' : 'trap', now);
      r.zoom = 1;
      this.hazards = this.hazards.filter((x) => x !== h);
      this.ctx.hostEvent({ e: 'trip', pid: r.pid, kind: h.kind, x: r2(h.x), y: r2(h.y) });
      this.ctx.playerEvent(r.pid, { e: 'trip', kind: h.kind });
      return true;
    }
    return false;
  }

  grenadesStep(dt: number, now: number): boolean {
    let changed = false;
    for (const g of [...this.grenades]) {
      fly(this.map, g, dt);
      if (now < g.at) continue;
      this.grenades = this.grenades.filter((x) => x !== g);
      this.explode(g);
      changed = true;
    }
    return changed;
  }

  /** Everybody near the blast respawns at a spawn: the spots are fixed, which one is random. */
  explode(g: Grenade) {
    const hits: string[] = [];
    const respawn: [string, number, number][] = [];
    for (const r of this.runners.values()) {
      const dz = Math.abs(heightAt(r.x, r.y, this.seed) + 1 - g.z);
      if (Math.hypot(r.x - g.x, r.y - g.y) > GRENADE_BLAST || dz > 3) continue;
      hits.push(r.pid);
      const [x, y] = this.freeSpawn();
      r.x = x;
      r.y = y;
      r.zoom = 1;
      r.status = null;
      r.yaw = (Math.atan2(MAP_H / 2 - y, MAP_W / 2 - x) * 180) / Math.PI;
      respawn.push([r.pid, x, y]);
      this.ctx.playerEvent(r.pid, { e: 'hit', by: g.owner });
    }
    if (hits.filter((p) => p !== g.owner).length >= 2) this.ctx.unlock(g.owner, 'bombardier');
    this.ctx.hostEvent({ e: 'boom', x: r2(g.x), y: r2(g.y), hits, respawn });
    this.ctx.broadcastEvent({ e: 'boom', x: r2(g.x), y: r2(g.y) });
  }

  /** A random spawn, preferring one nobody stands at. */
  freeSpawn(): [number, number] {
    const free = this.map.spawns.filter(([x, y]) =>
      [...this.runners.values()].every((r) => Math.hypot(r.x - x, r.y - y) > 3),
    );
    const list = free.length ? free : this.map.spawns;
    return list[Math.floor(Math.random() * list.length)];
  }

  rows(): TickRow[] {
    const now = Date.now();
    return this.order.map((pid) => {
      const r = this.runners.get(pid)!;
      return [
        r2(r.x),
        r2(r.y),
        Math.round(r.yaw),
        Math.round(r.pitch),
        r.moving ? 1 : 0,
        now >= r.readyAt && !this.stunned(r, now) ? 1 : 0,
        Math.round(r.zoom * 10),
        statusCode(r.status),
        itemCode(r.item),
        now < r.dazzledUntil ? 1 : 0,
      ];
    });
  }

  targetOf(r: Runner): Target {
    return { ...r, scale: r.status === 'tiny' ? TINY_SCALE : 1 };
  }

  /** The others as they can be seen (the cloaked ones can't). */
  visibleTo(r: Runner): Target[] {
    return [...this.runners.values()]
      .filter((t) => t !== r && t.status !== 'cloak')
      .map((t) => this.targetOf(t));
  }

  // ------------------------------------------------------------------ actions

  shoot(pid: string) {
    const r = this.runners.get(pid);
    const now = Date.now();
    if (!r || this.phase !== 'play' || now < r.readyAt || this.stunned(r)) return;
    r.readyAt = now + this.s.cooldown * 1000;
    r.shots++;
    // taking a photo gives the cloak away
    if (r.status === 'cloak') r.status = null;
    const { ctx } = this;
    const others = this.visibleTo(r);
    const { caught, kept } = photo(this.map, r, others, r.album);
    const pts = caught.reduce((a, c) => a + c.pts, 0);
    ctx.stat(pid, 'photos');
    for (const c of caught) {
      ctx.playerEvent(c.pid, { e: 'snapped', by: pid, front: c.front });
      // the flash dazzles: 3 s without moving or shooting (not again while still dazzled)
      const t = this.runners.get(c.pid)!;
      if (now >= t.dazzledUntil) {
        t.dazzledUntil = now + DAZZLE_MS;
        t.zoom = 1;
      }
      if (!c.counted) continue;
      r.album.add(c.pid);
      this.runners.get(c.pid)!.seen++;
    }
    if (kept) {
      r.kept++;
      this.addScore(pid, pts);
      ctx.stat(pid, 'snaps', caught.filter((c) => c.counted).length);
    }
    if (caught.length >= 3) ctx.unlock(pid, 'group_shot');
    if (caught.some((c) => c.counted) && r.album.size === this.runners.size - 1)
      ctx.unlock(pid, 'paparazzi');
    if (r.zoom >= 2.5 && caught.some((c) => c.counted && c.aim === 5)) ctx.unlock(pid, 'sniper');
    const info: PhotoInfo = {
      id: ++this.photoId,
      pid,
      x: r2(r.x),
      y: r2(r.y),
      yaw: Math.round(r.yaw),
      pitch: Math.round(r.pitch),
      zoom: Math.round(r.zoom * 100) / 100,
      caught,
      pts,
      kept,
      scene: others.map((t) => [t.pid, r2(t.x), r2(t.y), Math.round(t.yaw), t.scale ?? 1]),
    };
    r.zoom = 1;
    this.photos.push(info);
    ctx.hostEvent({ e: 'photo', ...info });
    ctx.broadcastEvent({ e: 'flash', pid });
    ctx.playerEvent(pid, { e: 'shot', caught, kept });
    this.broadcast();
  }

  use(pid: string, power: unknown) {
    const r = this.runners.get(pid);
    if (!r || this.phase !== 'play' || !r.item || this.stunned(r)) return;
    const item = r.item;
    r.item = null;
    const now = Date.now();
    const rad = (r.yaw * Math.PI) / 180;
    if (item === 'grenade') {
      const p = Number(power);
      this.grenades.push(
        launch(
          this.map,
          ++this.grenadeId,
          pid,
          r.x,
          r.y,
          r.yaw,
          r.pitch,
          Number.isFinite(p) ? p : 0.5,
          now,
        ),
      );
      this.ctx.hostEvent({ e: 'throw', pid });
    } else {
      // dropped behind the player (the banana) or at the feet (the claymore)
      const back = item === 'banana' ? 1.4 : 0.6;
      const h: Hazard = {
        id: ++this.hazardId,
        kind: item,
        x: r2(r.x - Math.cos(rad) * back),
        y: r2(r.y - Math.sin(rad) * back),
        owner: pid,
        armed: false,
      };
      this.hazardAt.set(h.id, now + ARM_MS[item]);
      this.hazards.push(h);
      if (this.hazards.length > MAX_HAZARDS) this.hazards.shift();
    }
    this.broadcast();
  }

  // ------------------------------------------------------------------ the end: slideshow

  timeUp() {
    if (this.phase !== 'play') return;
    this.phase = 'done';
    this.stopTick?.();
    this.grenades = [];
    for (const r of this.runners.values()) {
      r.moving = false;
      r.pad = { ...NEUTRAL_PAD, p: r.pad.p };
    }
    // never caught on camera in a game with at least three players
    if (this.order.length >= 3)
      for (const r of this.runners.values())
        if (r.seen === 0 && r.shots > 0) this.ctx.unlock(r.pid, 'invisible');
    this.broadcast();
    const pos = new Map(this.order.map((p, i) => [p, i]));
    this.show = this.photos
      .filter((p) => p.kept)
      .sort((a, b) => pos.get(a.pid)! - pos.get(b.pid)! || a.id - b.id);
    this.after(DONE_MS, () => (this.show.length ? this.showPhoto(0) : this.showFinal()));
  }

  showPhoto(i: number) {
    this.phase = 'show';
    this.idx = i;
    this.stage = 'rate';
    this.paused = null;
    this.broadcastShow();
    this.after(RATE_MS, () => this.rated());
  }

  rated() {
    const p = this.show[this.idx];
    this.totals.set(p.pid, (this.totals.get(p.pid) || 0) + p.pts);
    this.stage = 'hold';
    this.broadcastShow();
    this.after(HOLD_MS, () => this.nextPhoto());
  }

  nextPhoto() {
    if (this.idx + 1 < this.show.length) this.showPhoto(this.idx + 1);
    else this.showFinal();
  }

  showFinal() {
    this.phase = 'show';
    this.final = true;
    this.paused = null;
    // the totals are the scores (nothing left to reveal)
    for (const pid of this.order) this.totals.set(pid, this.scores.get(pid) || 0);
    this.broadcastShow();
    const { ctx } = this;
    this.after(FINAL_MS, () =>
      ctx.finish(
        this.order.map((pid) => {
          const score = this.scores.get(pid) || 0;
          return { id: pid, score, label: ctx.t('snapshot.label', { n: score }) };
        }),
      ),
    );
  }

  /** "Stop" from a phone: the picture stays until somebody presses again. */
  togglePause(pid: string) {
    if (this.phase !== 'show' || this.final) return;
    if (!this.paused) {
      this.paused = pid;
      this.stopTimer();
      this.broadcastShow();
      return;
    }
    this.paused = null;
    if (this.stage === 'rate') this.rated();
    else {
      this.broadcastShow();
      this.after(1200, () => this.nextPhoto());
    }
  }

  override onHost(msg: { a?: unknown }) {
    if (msg?.a !== 'next') return;
    // "Weiter" on the TV also ends a pause
    if (this.phase === 'show' && this.paused) {
      this.paused = null;
      if (this.stage === 'rate') this.rated();
      else this.nextPhoto();
      return;
    }
    this.skip();
  }

  // ------------------------------------------------------------------ views

  broadcast() {
    if (this.phase === 'show') return this.broadcastShow();
    const album = Object.fromEntries(
      this.order.map((pid) => [pid, [...this.runners.get(pid)!.album]]),
    );
    const kept = Object.fromEntries(this.order.map((pid) => [pid, this.runners.get(pid)!.kept]));
    const done = this.phase === 'done';
    const scores = Object.fromEntries(this.order.map((pid) => [pid, this.scores.get(pid) || 0]));
    const pickups: Pickup[] = this.spots.flatMap((s, i) =>
      s.kind ? [{ spot: i, kind: s.kind }] : [],
    );
    this.ctx.host({
      screen: 'field',
      key: 'field',
      seed: this.seed,
      endsAt: this.endsAt,
      order: this.order,
      kept,
      scores,
      album,
      photos: this.photos.slice(-PHOTOS_KEPT),
      pickups,
      done,
    });
    this.ctx.allPlayers((pid) => {
      const r = this.runners.get(pid)!;
      return {
        screen: 'play',
        key: done ? 'done' : 'play',
        me: pid,
        seed: this.seed,
        order: this.order,
        endsAt: this.endsAt,
        kept: r.kept,
        score: scores[pid] || 0,
        readyAt: r.readyAt,
        cooldown: this.s.cooldown,
        album: album[pid] || [],
        others: this.order.filter((p) => p !== pid),
        item: r.item,
        status: r.status,
        statusUntil: r.statusUntil,
        pickups,
        hazards: this.hazards,
        done,
      };
    });
  }

  broadcastShow() {
    const totals = Object.fromEntries(this.order.map((pid) => [pid, this.totals.get(pid) || 0]));
    this.ctx.host({
      screen: 'show',
      key: 'show',
      seed: this.seed,
      order: this.order,
      photos: this.show,
      idx: this.idx,
      stage: this.stage,
      paused: this.paused,
      totals,
      final: this.final,
    });
    const p = this.final ? undefined : this.show[this.idx];
    const rated = !!p && this.stage === 'hold';
    this.ctx.allPlayers((pid) => ({
      screen: 'show',
      key: 'show',
      owner: p?.pid ?? '',
      idx: this.idx,
      count: this.show.length,
      caught: rated ? p.caught : [],
      pts: rated ? p.pts : 0,
      paused: this.paused,
      final: this.final,
      total: totals[pid] || 0,
    }));
  }

  onPlayer(pid: string, msg: SnapMsg) {
    if (!msg || typeof msg !== 'object') return;
    const r = this.runners.get(pid);
    if (!r) return;
    if (msg.a === 'pad') {
      const pad = cleanPad(msg);
      if (pad) r.pad = pad;
    } else if (msg.a === 'shoot') this.shoot(pid);
    else if (msg.a === 'use') this.use(pid, msg.power);
    else if (msg.a === 'stop') this.togglePause(pid);
  }

  onJoin() {
    // the forest is full – late joiners watch
    return false;
  }

  onLeave(pid: string) {
    const r = this.runners.get(pid);
    if (r) r.pad = { ...NEUTRAL_PAD, p: r.pad.p };
  }

  override onReconnect() {
    if (this.phase !== 'intro' && this.phase !== 'init') this.broadcast();
  }

  override dispose() {
    super.dispose();
    this.stopTick?.();
    this.stopRound?.();
  }
}

const snapshot: GameDef<SnapSettings, SnapTypes> = {
  id: 'snapshot',
  order: 160,
  demo: {
    duration: 45,
    cooldown: 4,
    items: true,
    pickups: ['speed', 'cloak', 'tiny', 'grenade', 'banana', 'claymore'],
    respawn: 20,
  },
  moderator: {
    talk: 0.35,
    about:
      'Schnappschuss Spektakel: Alle laufen gleichzeitig mit riesigen Kameras durch den Schwarzwald und versuchen, die anderen zu fotografieren – je näher und mittiger, desto mehr Punkte.',
  },
  /** BETA: only in :beta images (or with BETA_GAMES=1), marked with a badge */
  beta: true,
  icon: '📸',
  // real-time movement: no pause
  pausable: false,
  minPlayers: 2,
  maxPlayers: 8,
  needs: ['motion'],
  achievements: [
    { id: 'paparazzi', icon: '🗞️' },
    { id: 'group_shot', icon: '👨‍👩‍👧' },
    { id: 'sniper', icon: '🔭' },
    { id: 'bombardier', icon: '💣' },
    { id: 'invisible', icon: '🫥', secret: true },
  ],
  stats: ['photos', 'snaps'],

  settingsSchema({ config, i18n }) {
    const t = i18n.t;
    const secure = config.httpsPort > 0 || config.publicUrl.startsWith('https://');
    const icons: Record<PickupKind, string> = {
      speed: '⚡',
      cloak: '🫥',
      tiny: '🍄',
      grenade: '💣',
      banana: '🍌',
      claymore: '🪤',
    };
    const fields: SchemaField[] = [
      { key: 'duration', type: 'number', min: 45, max: 300, step: 15, default: 120, unit: 's' },
      { key: 'cooldown', type: 'number', min: 2, max: 10, step: 1, default: 5, unit: 's' },
      { key: 'items', type: 'bool', default: true },
      {
        key: 'pickups',
        type: 'multi',
        default: [...PICKUPS],
        options: PICKUPS.map((k) => ({
          value: k,
          label: t(`snapshot.pickup.${k}`),
          icon: icons[k],
          desc: t(`snapshot.pickupDesc.${k}`),
        })),
      },
      { key: 'respawn', type: 'number', min: 10, max: 90, step: 5, default: 30, unit: 's' },
      { key: 'how', type: 'info', icon: '📱', text: t('snapshot.settings.how') },
    ];
    if (!secure)
      fields.push({
        key: 'sensors',
        type: 'info',
        icon: '⚠️',
        text: t('snapshot.noHttps'),
        warn: true,
      });
    return fields;
  },

  create(ctx, settings) {
    return new Snapshot(ctx, settings);
  },
};
export default snapshot;
