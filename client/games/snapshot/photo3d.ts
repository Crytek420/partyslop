/**
 * The pictures of Schnappschuss Spektakel: what the camera of a player saw, rendered with the same
 * 3D forest the phones show (an offscreen PixiJS app, 448×252, copied into a 2D canvas).
 *
 * The camera stands at the photographer's eye, looks along yaw and pitch, and its vertical field
 * of view is the one of the lens rules (`lens(zoom).fovV`), so somebody in the middle of the
 * picture really was in the middle of the frame.
 */
import { Application } from '/vendor/pixi.mjs';
import { Forest3D } from './world3d.js';
import { groundCanvas } from './ground.js';
import { lens, TINY_SCALE, type PhotoInfo, type SnapMap } from '/shared/games/snapshot.js';

export const PW = 448;
export const PH = 252;

export interface PhotoKit {
  map: SnapMap;
  /** the ground texture (of the TV map, when there is one) */
  ground?: HTMLCanvasElement;
  avatars: { pid: string; front: HTMLCanvasElement; back: HTMLCanvasElement }[];
}

/** One offscreen camera; photos are rendered one after the other. */
export class PhotoCam {
  app = new Application();
  forest!: Forest3D;
  ready: Promise<void>;
  queue: Promise<unknown> = Promise.resolve();
  destroyed = false;
  pids: string[];

  constructor(kit: PhotoKit) {
    this.pids = kit.avatars.map((a) => a.pid);
    this.ready = this.app
      .init({ width: PW, height: PH, preference: 'webgl', antialias: false, resolution: 1, preserveDrawingBuffer: true, autoStart: false })
      .then(() => {
        if (this.destroyed) return;
        this.app.ticker.stop();
        this.forest = new Forest3D(kit.map, { width: PW, height: PH, ground: kit.ground ?? groundCanvas(kit.map) });
        this.app.stage.addChild(this.forest.view);
        for (const a of kit.avatars) this.forest.addPlayer(a.pid, a.front, a.back);
      });
  }

  /** Draws the photo into `out` (a new canvas when not given); resolves when it is there. */
  render(p: PhotoInfo, out?: HTMLCanvasElement): HTMLCanvasElement {
    const cv = out || document.createElement('canvas');
    cv.width = PW;
    cv.height = PH;
    const job = this.queue.then(() => this.ready).then(() => {
      if (this.destroyed) return;
      const f = this.forest;
      // avatars are painted asynchronously (selfies, gear): take the latest look
      f.refreshAvatars();
      const eye = { x: p.x, y: p.y };
      for (const pid of this.pids) {
        const r = p.scene.find((s) => s[0] === pid);
        f.setPlayer(pid, pid === p.pid || !r ? null : {
          x: r[1], y: r[2], yaw: r[3], pitch: 0, zoom: 1, moving: false, ready: true,
          status: r[4] < 1 && r[4] <= TINY_SCALE + 0.01 ? 'tiny' : null, dazzled: false,
        }, eye);
      }
      f.firstPerson(p.x, p.y, p.yaw, p.pitch, lens(p.zoom).fovV);
      f.update(0);
      this.app.render();
      cv.getContext('2d')!.drawImage(this.app.canvas, 0, 0, PW, PH);
    });
    this.queue = job.catch(() => {});
    return cv;
  }

  destroy() {
    this.destroyed = true;
    this.ready.then(() => {
      this.forest?.destroy();
      this.app.destroy(true, { children: true, texture: true });
    });
  }
}
