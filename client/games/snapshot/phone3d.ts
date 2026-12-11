/**
 * The 3D view of a phone in Schnappschuss Spektakel: the forest seen from behind the own avatar,
 * first person while the shutter is held (the photo frame is an HTML overlay of player.ts).
 *
 * The own player is predicted: the phone runs the same `step()` as the server on its own pad
 * every frame, so walking and turning answer at once; the server's position only corrects drift
 * (and snaps after a respawn). The others are drawn one tick behind, interpolated.
 */
import { ChaseCam, Stage3D } from '/js/common/3d/index.js';
import { Forest3D, forestStage, AVATAR_H, type Look } from './world3d.js';
import { groundCanvas } from './ground.js';
import {
  lens,
  statusOf,
  step,
  EYE,
  MAX_ZOOM,
  SPEED_BOOST,
  STUNNED,
  TICK_MS,
  TINY_SPEED,
  ZOOM_MS,
  type GrenadeRow,
  type Hazard,
  type Mover,
  type Pickup,
  type SnapMap,
  type TickRow,
} from '/shared/games/snapshot.js';
import type { PadState } from '/shared/controller.js';

export interface PhoneRunner {
  pid: string;
  name: string;
  color: number;
  front: HTMLCanvasElement;
  back: HTMLCanvasElement;
}

export interface PhoneStageOptions {
  map: SnapMap;
  me: string;
  order: string[];
  runners: PhoneRunner[];
  /** the current pad of this phone */
  pad(): PadState;
  /** the shutter is held: first person */
  aiming(): boolean;
}

/** the photo frame takes this share of the screen height in first person (or 92 % of the width) */
export const FRAME_H = 0.8;

/** The size of the photo frame on a screen (16:9). */
export function frameSize(w: number, h: number) {
  let fh = h * FRAME_H,
    fw = (fh * 16) / 9;
  if (fw > w * 0.92) {
    fw = w * 0.92;
    fh = (fw * 9) / 16;
  }
  return { fw, fh };
}

export class PhoneStage {
  stage: Stage3D;
  ready: Promise<void>;
  o: PhoneStageOptions;
  forest!: Forest3D;
  chase!: ChaseCam;
  prev: TickRow[] = [];
  cur: TickRow[] = [];
  curAt = 0;
  grenades: GrenadeRow[] = [];
  me: Mover & { zoom: number } = { x: 0, y: 0, yaw: 0, pitch: 0, moving: false, zoom: 1 };
  /** the server knows where we are */
  synced = false;
  idx: number;
  texT = 0;
  /** name tags: can the eye see the head? (checked every few frames) */
  seen = new Map<string, boolean>();
  frameN = 0;
  /** first person right now (for the overlay) */
  first = false;

  constructor(parent: HTMLElement, o: PhoneStageOptions) {
    this.o = o;
    this.idx = o.order.indexOf(o.me);
    this.stage = new Stage3D(forestStage({ parent, scale: 'auto' }));
    this.ready = this.stage.ready.then(() => {
      if (this.stage.destroyed) return;
      this.forest = new Forest3D(o.map, this.stage.view, { ground: groundCanvas(o.map) });
      this.chase = new ChaseCam({
        ground: (x, z) => this.forest.ground(x, z),
        blocked: this.forest.blocked,
      });
      for (const r of o.runners) {
        this.forest.addPlayer(r.pid, r.front, r.back);
        if (r.pid !== o.me) this.stage.tags.add(r.pid, r.name, { color: r.color });
      }
      this.stage.onFrame((dt) => this.frame(dt));
    });
  }

  push(rows: TickRow[], grenades: GrenadeRow[]) {
    this.prev = this.cur.length ? this.cur : rows;
    this.cur = rows;
    this.curAt = performance.now();
    this.grenades = grenades;
    const s = rows[this.idx];
    if (!s) return;
    const err = Math.hypot(s[0] - this.me.x, s[1] - this.me.y);
    if (!this.synced || err > 3.5) {
      // the start, or a respawn after a grenade
      Object.assign(this.me, { x: s[0], y: s[1], yaw: s[2] });
      this.synced = true;
      this.chase?.reset();
    } else if (err > 0.6) {
      // drift: pull softly towards the server
      this.me.x += (s[0] - this.me.x) * 0.25;
      this.me.y += (s[1] - this.me.y) * 0.25;
    }
  }

  setPickups(p: Pickup[]) {
    this.ready.then(() => this.forest?.setPickups(p));
  }

  setHazards(h: Hazard[]) {
    this.ready.then(() => this.forest?.setHazards(h));
  }

  flash(pid: string) {
    const i = this.o.order.indexOf(pid);
    const r = pid === this.o.me ? null : this.cur[i];
    if (r && this.forest) this.forest.flash(r[0], r[1]);
  }

  boom(x: number, y: number) {
    this.forest?.boom(x, y);
  }

  /** The look of player i, interpolated between the last two ticks. */
  lookOf(i: number, k: number): Look | null {
    const a = this.prev[i] || this.cur[i],
      b = this.cur[i];
    if (!a || !b) return null;
    const far = Math.hypot(b[0] - a[0], b[1] - a[1]) > 3;
    let dyaw = b[2] - a[2];
    if (dyaw > 180) dyaw -= 360;
    if (dyaw < -180) dyaw += 360;
    return {
      x: far ? b[0] : a[0] + (b[0] - a[0]) * k,
      y: far ? b[1] : a[1] + (b[1] - a[1]) * k,
      yaw: a[2] + dyaw * k,
      pitch: b[3],
      moving: b[4] === 1,
      ready: b[5] === 1,
      zoom: b[6] / 10,
      status: statusOf(b[7]),
      dazzled: b[9] === 1,
    };
  }

  frame(dt: number) {
    if (!this.synced) return;
    const f = this.forest;
    const mine = this.cur[this.idx];
    const status = mine ? statusOf(mine[7]) : null;
    const dazzled = mine?.[9] === 1;
    const stunned = dazzled || (!!status && STUNNED.includes(status));
    // the own player, predicted from the own pad
    const pad = this.o.pad();
    const stick = stunned ? { x: 0, y: 0, p: pad.p } : pad;
    const speed = status === 'speed' ? SPEED_BOOST : status === 'tiny' ? TINY_SPEED : 1;
    step(this.o.map, this.me, stick, dt, speed);
    const aiming = this.o.aiming() && !stunned;
    const ready = mine?.[5] === 1;
    if (aiming && ready)
      this.me.zoom = Math.min(MAX_ZOOM, this.me.zoom + ((MAX_ZOOM - 1) * dt * 1000) / ZOOM_MS);
    else if (!aiming) this.me.zoom = 1;
    if (this.first && !aiming) this.chase.reset();
    this.first = aiming;

    // the camera
    const cam = f.view.camera;
    const { width: w, height: h } = this.stage.app.screen;
    if (aiming) {
      // first person: the 16:9 photo frame of the overlay covers exactly what the photo gets
      const { fh } = frameSize(w, h);
      const half = ((lens(this.me.zoom).fovV / 2) * Math.PI) / 180;
      const fov = (2 * Math.atan((Math.tan(half) * h) / fh) * 180) / Math.PI;
      f.firstPerson(this.me.x, this.me.y, this.me.yaw, this.me.pitch, fov);
    } else {
      const at = this.chase.update(cam, this.me.x, this.me.y, this.me.yaw, this.me.pitch);
      f.firs.hideNear(at, { x: this.me.x, z: this.me.y });
    }
    const eye = { x: cam.position.x, y: cam.position.z };
    const eyeH = aiming ? f.ground(this.me.x, this.me.y) + EYE : cam.position.y;

    // everybody
    const k = Math.max(0, Math.min(1, (performance.now() - this.curAt) / TICK_MS));
    const check = this.frameN++ % 6 === 0;
    this.o.order.forEach((pid, i) => {
      if (pid === this.o.me) {
        const l = this.lookOf(i, 1);
        f.setPlayer(
          pid,
          aiming || !l
            ? null
            : {
                ...l,
                x: this.me.x,
                y: this.me.y,
                yaw: this.me.yaw,
                pitch: this.me.pitch,
                zoom: this.me.zoom,
                moving: this.me.moving,
              },
          eye,
          dt,
        );
        return;
      }
      const l = this.lookOf(i, k);
      f.setPlayer(pid, l, eye, dt);
      // the name above the head: not for the cloaked, not through the fog, not through trees and walls
      const d = l ? Math.hypot(l.x - eye.x, l.y - eye.y) : 99;
      const head = l ? f.ground(l.x, l.y) + AVATAR_H * (l.status === 'tiny' ? 0.6 : 1) + 0.35 : 0;
      if (l && check)
        this.seen.set(pid, d < 8 || f.clear(eye.x, eyeH, eye.y, l.x, head - 0.3, l.y));
      const show = !!l && l.status !== 'cloak' && d < 55 && this.seen.get(pid) !== false;
      this.stage.tags.place(pid, show ? { x: l!.x, y: head, z: l!.y } : null, d);
    });
    f.setGrenades(this.grenades);
    f.update(dt);
    this.texT += dt;
    if (this.texT > 1.5) {
      this.texT = 0;
      f.refreshAvatars();
    }
  }

  destroy() {
    this.stage.destroy();
  }
}
