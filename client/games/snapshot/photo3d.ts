/**
 * The pictures of Schnappschuss Spektakel: what the camera of a player saw, rendered with the same
 * 3D forest the phones show (an offscreen Stage3D, 448×252, copied into a 2D canvas).
 *
 * The camera stands at the photographer's eye, looks along yaw and pitch, and its vertical field
 * of view is the one of the lens rules (`lens(zoom).fovV`), so somebody in the middle of the
 * picture really was in the middle of the frame. The fog is thinner than on the phones: a photo
 * is a clear day, not the haze that hides who is far away.
 */
import { Stage3D } from '/js/common/3d/index.js';
import { Forest3D, forestStage } from './world3d.js';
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
  stage = new Stage3D(forestStage({ width: PW, height: PH, fog: { near: 40, far: 110 } }));
  forest!: Forest3D;
  ready: Promise<void>;
  queue: Promise<unknown> = Promise.resolve();
  pids: string[];

  constructor(kit: PhotoKit) {
    this.pids = kit.avatars.map((a) => a.pid);
    this.ready = this.stage.ready.then(() => {
      if (this.stage.destroyed) return;
      this.forest = new Forest3D(kit.map, this.stage.view, {
        ground: kit.ground ?? groundCanvas(kit.map),
      });
      for (const a of kit.avatars) this.forest.addPlayer(a.pid, a.front, a.back);
    });
  }

  /** Draws the photo into `out` (a new canvas when not given); it appears as soon as it is rendered. */
  render(p: PhotoInfo, out?: HTMLCanvasElement): HTMLCanvasElement {
    const cv = out || document.createElement('canvas');
    cv.width = PW;
    cv.height = PH;
    const job = this.queue
      .then(() => this.ready)
      .then(() => {
        if (this.stage.destroyed) return;
        const f = this.forest;
        // avatars are painted asynchronously (selfies, gear): take the latest look
        f.refreshAvatars();
        const eye = { x: p.x, y: p.y };
        for (const pid of this.pids) {
          const r = p.scene.find((s) => s[0] === pid);
          f.setPlayer(
            pid,
            pid === p.pid || !r
              ? null
              : {
                  x: r[1],
                  y: r[2],
                  yaw: r[3],
                  pitch: 0,
                  zoom: 1,
                  moving: false,
                  ready: true,
                  status: r[4] < 1 && r[4] <= TINY_SCALE + 0.01 ? 'tiny' : null,
                  dazzled: false,
                },
            eye,
          );
        }
        f.firstPerson(p.x, p.y, p.yaw, p.pitch, lens(p.zoom).fovV);
        f.update(0);
        this.stage.capture(cv);
      });
    this.queue = job.catch(() => {});
    return cv;
  }

  destroy() {
    this.stage.destroy();
  }
}
