/**
 * A PixiJS application with one 3D view, ready for a party game:
 *
 * - on screen (`parent`): fills the element, renders at a reduced resolution that adapts to the
 *   frame rate (`scale: 'auto'`) – chunky pixels fit the pixel look and keep cheap phones smooth
 * - offscreen (no `parent`): a fixed size, rendered on demand and copied into a 2D canvas
 *   (photos, replays, thumbnails on the TV)
 * - name tags: 2D labels that follow points in the world
 *
 * Everything 3D goes into `view.root`; the camera is `view.camera`.
 */
import { Application, Container, Text } from '/vendor/pixi.mjs';
import { DirectionalLight, View3D } from './pixi3d.js';

export interface StageOptions {
  /** on screen: the element to fill; omitted: offscreen */
  parent?: HTMLElement;
  /** offscreen size */
  width?: number;
  height?: number;
  /** render scale of CSS pixels on screen: a number, or 'auto' (0.5 … 1 by the frame rate) */
  scale?: number | 'auto';
  background?: number;
  fog?: { color?: number; near: number; far: number } | false;
  /** hemisphere light: sky and ground colours */
  sky?: number;
  groundLight?: number;
  sun?: {
    color?: number;
    intensity?: number;
    from: { x: number; y: number; z: number };
    to: { x: number; y: number; z: number };
  };
  fov?: number;
  near?: number;
  far?: number;
}

export interface TagStyle {
  color?: number;
  size?: number;
}

/** Labels that follow points in the world (names over heads). */
export class Tags {
  layer = new Container();
  map = new Map<string, Container>();

  stage: Stage3D;

  constructor(stage: Stage3D) {
    this.stage = stage;
  }

  add(id: string, text: string, s: TagStyle = {}) {
    const tag = new Container();
    const label = new Text({
      text,
      style: {
        fontFamily: 'VT323, monospace',
        fontSize: s.size ?? 16,
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 3 },
      },
      resolution: 2,
    });
    label.anchor.set(0.5, 1);
    const dot = new Text({
      text: '▼',
      style: { fontSize: 10, fill: s.color ?? 0xffffff },
      resolution: 2,
    });
    dot.anchor.set(0.5, 0);
    tag.addChild(label, dot);
    this.map.set(id, tag);
    this.layer.addChild(tag);
  }

  /** Puts a tag over a world point (null: hidden); smaller with the distance. */
  place(id: string, at: { x: number; y: number; z: number } | null, dist = 8) {
    const tag = this.map.get(id);
    if (!tag) return;
    const { width: w, height: h } = this.stage.app.screen;
    // null behind the camera
    const sp = at ? this.stage.view.worldToScreen(at) : null;
    tag.visible = !!sp && sp.x > -50 && sp.x < w + 50 && sp.y > -20 && sp.y < h + 20;
    if (!tag.visible || !sp) return;
    tag.position.set(Math.round(sp.x), Math.round(sp.y));
    tag.scale.set(Math.max(0.6, Math.min(1.1, 9 / Math.max(1, dist))));
  }
}

export class Stage3D {
  app = new Application();
  view!: View3D;
  tags = new Tags(this);
  ready: Promise<void>;
  destroyed = false;
  /** the current render scale (on screen) */
  scale = 1;
  /** average frame interval (ms) of the last second */
  frameMs = 16.7;
  private frameFns: ((dt: number) => void)[] = [];
  private acc = { n: 0, ms: 0, quiet: 0 };

  o: StageOptions;

  constructor(o: StageOptions) {
    this.o = o;
    const on = !!o.parent;
    this.scale = typeof o.scale === 'number' ? o.scale : 1;
    this.ready = this.app
      .init({
        ...(on
          ? { resizeTo: o.parent }
          : {
              width: o.width ?? 448,
              height: o.height ?? 252,
              preserveDrawingBuffer: true,
              autoStart: false,
            }),
        preference: 'webgl',
        antialias: false,
        resolution: on ? this.scale : 1,
        background: o.background ?? 0x000000,
        powerPreference: 'high-performance',
      })
      .then(() => {
        if (this.destroyed) return;
        const { width, height } = this.app.screen;
        this.view = new View3D({
          width,
          height,
          autoResize: on,
          background: o.background ?? 0x000000,
          environment: { skyColor: o.sky ?? 0xffffff, groundColor: o.groundLight ?? 0x606060 },
          ...(o.fog === false || !o.fog
            ? {}
            : {
                fog: {
                  type: 'linear',
                  color: o.fog.color ?? o.background ?? 0xffffff,
                  near: o.fog.near,
                  far: o.fog.far,
                },
              }),
          toneMapping: 'none',
        });
        const cam = this.view.camera;
        cam.fov = o.fov ?? 50;
        cam.near = o.near ?? 0.2;
        cam.far = o.far ?? 100;
        if (o.sun) {
          const sun = new DirectionalLight({
            intensity: o.sun.intensity ?? 1.2,
            color: o.sun.color ?? 0xffffff,
          });
          sun.position.set(o.sun.from.x, o.sun.from.y, o.sun.from.z);
          this.view.root.addChild(sun);
          sun.lookAt(o.sun.to);
        }
        this.app.stage.addChild(this.view, this.tags.layer);
        if (on) {
          const cv = this.app.canvas;
          cv.classList.add('pp-3d');
          o.parent!.append(cv);
          this.app.ticker.add((t) => this.tick(t.deltaMS));
        } else this.app.ticker.stop();
      });
  }

  /** Called every frame with the seconds since the last one (at most 0.1). */
  onFrame(fn: (dt: number) => void) {
    this.frameFns.push(fn);
  }

  private tick(ms: number) {
    for (const f of this.frameFns) f(Math.min(0.1, ms / 1000));
    const a = this.acc;
    a.n++;
    a.ms += ms;
    if (a.ms < 1000) return;
    this.frameMs = a.ms / a.n;
    a.n = 0;
    a.ms = 0;
    if (this.o.scale !== 'auto') return;
    // missing frames: fewer pixels; smooth for a while: try more again
    if (this.frameMs > 24 && this.scale > 0.5) this.setScale(this.scale - 0.15);
    else if (this.frameMs < 18 && this.scale < 1 && ++a.quiet >= 4) {
      a.quiet = 0;
      this.setScale(this.scale + 0.1);
    }
  }

  setScale(s: number) {
    this.scale = Math.max(0.5, Math.min(1, Math.round(s * 100) / 100));
    const { width, height } = this.app.screen;
    this.app.renderer.resize(width, height, this.scale);
  }

  /** Offscreen: renders now and copies the picture into `out`. */
  capture(out: HTMLCanvasElement) {
    this.app.render();
    out.getContext('2d')!.drawImage(this.app.canvas, 0, 0, out.width, out.height);
  }

  destroy() {
    this.destroyed = true;
    this.ready.then(() => this.app.destroy(true, { children: true, texture: true }));
  }
}
