/**
 * Dev scenes of the 3D forest for scripts/scene3d.ts: a fixed map, three figures, named camera poses.
 * Not used by the game.
 */
import { ChaseCam, Stage3D } from '/js/common/3d/index.js';
import { Forest3D, forestStage } from './world3d.js';
import { groundCanvas } from './ground.js';
import { buildMap } from '/shared/games/snapshot.js';

type Pose = {
  mode: 'chase' | 'first';
  x: number;
  y: number;
  yaw: number;
  pitch: number;
  zoom?: number;
};
export const POSES: Record<string, Pose> = {
  'chase-mansion': { mode: 'chase', x: 60, y: 60, yaw: -90, pitch: 0 },
  'chase-forest': { mode: 'chase', x: 24, y: 40, yaw: 20, pitch: 0 },
  'chase-shack': { mode: 'chase', x: 22, y: 20, yaw: -110, pitch: 0 },
  'first-mansion': { mode: 'first', x: 60, y: 58, yaw: -90, pitch: 8 },
  'first-zoom': { mode: 'first', x: 52, y: 31, yaw: 0, pitch: 0, zoom: 2.5 },
  'first-forest-up': { mode: 'first', x: 24, y: 40, yaw: 20, pitch: 15, zoom: 3 },
};

/** A simple figure (the real avatars need the platform). */
function fig(color: string, back: boolean) {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 48;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(8, 14, 16, 22);
  g.fillRect(10, 36, 5, 12);
  g.fillRect(17, 36, 5, 12);
  g.fillStyle = '#f2d7a6';
  g.fillRect(9, 0, 14, 14);
  if (!back) {
    g.fillStyle = '#000';
    g.fillRect(12, 5, 2, 2);
    g.fillRect(18, 5, 2, 2);
  }
  return c;
}

export async function setup(parent: HTMLElement) {
  const map = buildMap(5);
  const stage = new Stage3D(forestStage({ parent, scale: 1 }));
  await stage.ready;
  const forest = new Forest3D(map, stage.view, { ground: groundCanvas(map) });
  const chase = new ChaseCam({ ground: (x, z) => forest.ground(x, z), blocked: forest.blocked });
  ['#ff4f9a', '#3ef2ff', '#ffd23f'].forEach((c, i) => {
    forest.addPlayer(`p${i}`, fig(c, false), fig(c, true));
    if (i) stage.tags.add(`p${i}`, ['', 'Chip', 'Bit'][i], { color: parseInt(c.slice(1), 16) });
  });
  forest.setPickups([
    { spot: 0, kind: 'speed' },
    { spot: 1, kind: 'grenade' },
    { spot: 2, kind: 'tiny' },
  ]);
  return {
    stage,
    poses: Object.keys(POSES),
    pose(name: string) {
      const p = POSES[name];
      const rad = (p.yaw * Math.PI) / 180;
      const look = (x: number, y: number, yaw: number, status: 'tiny' | null = null) => ({
        x,
        y,
        yaw,
        pitch: 0,
        zoom: 1,
        moving: false,
        ready: true,
        status,
        dazzled: false,
      });
      chase.reset();
      if (p.mode === 'chase') {
        const at = chase.update(stage.view.camera, p.x, p.y, p.yaw, p.pitch);
        forest.firs.hideNear(at, { x: p.x, z: p.y });
      } else forest.firstPerson(p.x, p.y, p.yaw, p.pitch, 32 / (p.zoom ?? 1));
      const eye = { x: stage.view.camera.position.x, y: stage.view.camera.position.z };
      forest.setPlayer(
        'p0',
        p.mode === 'chase' ? { ...look(p.x, p.y, p.yaw), zoom: p.zoom ?? 1 } : null,
        eye,
      );
      const others: [number, number, number, 'tiny' | null][] = [
        [p.x + Math.cos(rad) * 7, p.y + Math.sin(rad) * 7, p.yaw + 180, null],
        [p.x + Math.cos(rad + 0.25) * 12, p.y + Math.sin(rad + 0.25) * 12, p.yaw + 60, 'tiny'],
      ];
      others.forEach(([x, y, yaw, st], i) => {
        forest.setPlayer(`p${i + 1}`, look(x, y, yaw, st), eye);
        stage.tags.place(
          `p${i + 1}`,
          { x, y: forest.ground(x, y) + 2.2, z: y },
          Math.hypot(x - eye.x, y - eye.y),
        );
      });
      forest.update(0.016);
      return {
        cam: [eye.x, stage.view.camera.position.y, eye.y].map((v) => Math.round(v * 10) / 10),
      };
    },
  };
}
