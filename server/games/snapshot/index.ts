import { RoundGame } from '../base.ts';
import { shuffle } from '../../util.ts';
import { cleanPad, NEUTRAL_PAD, type PadState } from '../../../shared/controller.ts';
import { buildMap, photo, sight, step, MAP_W, MAP_H, TICK_MS, type Mover, type PhotoInfo, type SnapMap, type SnapMsg, type SnapSettings, type SnapTypes, type TickRow, type ViewRow } from '../../../shared/games/snapshot.ts';
import type { GameDef } from '../../types.ts';
import type { SchemaField } from '../../../shared/protocol.ts';

const INTRO_MS = 12_000;
const END_MS = 7_000;
/** the viewfinder of the phones is updated every n-th tick */
const VF_EVERY = 4;
/** the TV keeps the last photos */
const PHOTOS_KEPT = 6;

interface Runner extends Mover {
  pid: string;
  pad: PadState;
  readyAt: number;
  album: Set<string>;
  shots: number;
  /** how often this player was photographed */
  seen: number;
}

/**
 * Schnappschuss Spektakel: all players run through the forest at the same time. The server
 * simulates everybody (shared/games/snapshot.ts) at 20 ticks per second from the pads of the phones,
 * sends the positions to the TV as events and decides who is on a photo.
 */
class Snapshot extends RoundGame<SnapTypes, SnapSettings> {
  map: SnapMap;
  seed: number;
  order: string[];
  runners = new Map<string, Runner>();
  endsAt = 0;
  photos: PhotoInfo[] = [];
  photoId = 0;
  tickN = 0;
  stopTick: (() => void) | null = null;
  stopRound: (() => void) | null = null;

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
      this.runners.set(pid, { pid, x: x + off, y, yaw, pitch: 0, moving: false, pad: { ...NEUTRAL_PAD }, readyAt: 0, album: new Set(), shots: 0, seen: 0 });
      this.scores.set(pid, 0);
    });
  }

  override start() {
    this.phase = 'intro';
    this.ctx.host({ screen: 'intro', key: 'intro', endsAt: Date.now() + INTRO_MS, duration: this.s.duration, cooldown: this.s.cooldown });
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

  tick(dt: number) {
    for (const r of this.runners.values()) {
      // a player whose phone dropped stands still
      const pad = this.ctx.isOnline(r.pid) ? r.pad : NEUTRAL_PAD;
      step(this.map, r, pad, dt);
    }
    this.tickN++;
    this.ctx.hostEvent({ e: 'tick', s: this.rows() });
    if (this.s.viewfinder && this.tickN % VF_EVERY === 0) {
      for (const r of this.runners.values()) this.ctx.playerEvent(r.pid, { e: 'vf', v: this.viewOf(r), pitch: r.pitch });
    }
  }

  rows(): TickRow[] {
    const now = Date.now();
    const r2 = (v: number) => Math.round(v * 100) / 100;
    return this.order.map((pid) => {
      const r = this.runners.get(pid)!;
      return [r2(r.x), r2(r.y), Math.round(r.yaw), Math.round(r.pitch), r.moving ? 1 : 0, now >= r.readyAt ? 1 : 0];
    });
  }

  /** The viewfinder of a phone: everybody in front of the camera with a clear line. */
  viewOf(r: Runner): ViewRow[] {
    const out: ViewRow[] = [];
    for (const t of this.runners.values()) {
      if (t === r) continue;
      const s = sight(this.map, r, t, 1.6);
      if (!s || !s.clear || Math.abs(s.vy) > 3) continue;
      out.push([t.pid, Math.round(s.hx * 100) / 100, Math.round(s.vy * 100) / 100, Math.round(s.dist), s.front ? 1 : 0]);
    }
    return out;
  }

  shoot(pid: string) {
    const r = this.runners.get(pid);
    const now = Date.now();
    if (!r || this.phase !== 'play' || now < r.readyAt) return;
    r.readyAt = now + this.s.cooldown * 1000;
    r.shots++;
    const others = [...this.runners.values()].filter((t) => t !== r);
    const caught = photo(this.map, r, others, r.album);
    const pts = caught.reduce((a, c) => a + c.pts, 0);
    const { ctx } = this;
    ctx.stat(pid, 'photos');
    for (const c of caught) {
      r.album.add(c.pid);
      const t = this.runners.get(c.pid)!;
      t.seen++;
      ctx.playerEvent(c.pid, { e: 'snapped', by: pid, front: c.front });
    }
    if (caught.length) ctx.stat(pid, 'snaps', caught.length);
    this.addScore(pid, pts);
    if (caught.length >= 3) ctx.unlock(pid, 'group_shot');
    if (others.length && r.album.size === others.length && caught.some((c) => c.fresh)) ctx.unlock(pid, 'paparazzi');
    // a portrait: from the front, close up, with the camera tilted a lot
    if (caught.some((c) => c.front) && Math.abs(r.pitch) >= 15) ctx.unlock(pid, 'tilt_master');
    const info: PhotoInfo = { id: ++this.photoId, pid, x: Math.round(r.x * 100) / 100, y: Math.round(r.y * 100) / 100, yaw: Math.round(r.yaw), pitch: Math.round(r.pitch), caught, pts };
    this.photos.push(info);
    if (this.photos.length > PHOTOS_KEPT) this.photos.shift();
    ctx.hostEvent({ e: 'photo', ...info });
    ctx.playerEvent(pid, { e: 'shot', caught, pts });
    this.broadcast();
  }

  timeUp() {
    if (this.phase !== 'play') return;
    this.phase = 'done';
    this.stopTick?.();
    for (const r of this.runners.values()) {
      r.moving = false;
      r.pad = { ...NEUTRAL_PAD, p: r.pad.p };
    }
    const { ctx } = this;
    // never caught on camera in a game with at least three players
    if (this.order.length >= 3) for (const r of this.runners.values()) if (r.seen === 0 && r.shots > 0) ctx.unlock(r.pid, 'invisible');
    this.broadcast();
    this.after(END_MS, () => ctx.finish(this.order.map((pid) => {
      const score = this.scores.get(pid) || 0;
      return { id: pid, score, label: ctx.t('snapshot.label', { n: score }) };
    })));
  }

  broadcast() {
    const scores = Object.fromEntries(this.order.map((pid) => [pid, this.scores.get(pid) || 0]));
    const album = Object.fromEntries(this.order.map((pid) => [pid, [...this.runners.get(pid)!.album]]));
    const done = this.phase === 'done';
    this.ctx.host({ screen: 'field', key: 'field', seed: this.seed, endsAt: this.endsAt, order: this.order, scores, album, photos: this.photos, tick: this.rows(), done });
    const ranks = new Map(this.standings().map((s) => [s.pid, s.rank]));
    this.ctx.allPlayers((pid) => {
      const r = this.runners.get(pid)!;
      return {
        screen: 'play', key: done ? 'done' : 'play', endsAt: this.endsAt, score: scores[pid] || 0, readyAt: r.readyAt, cooldown: this.s.cooldown,
        album: album[pid] || [], others: this.order.filter((p) => p !== pid), viewfinder: this.s.viewfinder, done, rank: ranks.get(pid) || 1,
      };
    });
  }

  onPlayer(pid: string, msg: SnapMsg) {
    if (!msg || typeof msg !== 'object') return;
    const r = this.runners.get(pid);
    if (!r) return;
    if (msg.a === 'pad') {
      const pad = cleanPad(msg);
      if (pad) r.pad = pad;
    } else if (msg.a === 'shoot') this.shoot(pid);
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
    if (this.phase === 'play' || this.phase === 'done') this.broadcast();
  }

  override dispose() {
    super.dispose();
    this.stopTick?.();
    this.stopRound?.();
  }
}

const snapshot: GameDef<SnapSettings, SnapTypes> = {
  id: 'snapshot',
  icon: '📸',
  minPlayers: 2,
  maxPlayers: 8,
  needs: ['motion'],
  achievements: [
    { id: 'paparazzi', icon: '🗞️' },
    { id: 'group_shot', icon: '👨‍👩‍👧' },
    { id: 'tilt_master', icon: '📐' },
    { id: 'invisible', icon: '🫥', secret: true },
  ],
  stats: ['photos', 'snaps'],

  settingsSchema({ config, i18n }) {
    const t = i18n.t;
    const secure = config.httpsPort > 0 || config.publicUrl.startsWith('https://');
    const fields: SchemaField[] = [
      { key: 'duration', type: 'number', min: 45, max: 300, step: 15, default: 120, unit: 's' },
      { key: 'cooldown', type: 'number', min: 2, max: 10, step: 1, default: 5, unit: 's' },
      { key: 'viewfinder', type: 'bool', default: true },
      { key: 'how', type: 'info', icon: '📱', text: t('snapshot.settings.how') },
    ];
    if (!secure) fields.push({ key: 'sensors', type: 'info', icon: '⚠️', text: t('snapshot.noHttps'), warn: true });
    return fields;
  },

  create(ctx, settings) {
    return new Snapshot(ctx, settings);
  },
};
export default snapshot;
