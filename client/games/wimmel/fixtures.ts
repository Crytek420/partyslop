/** Sample TV screens for /preview.html?game=wimmel (see client/js/preview/fixture.js). */
import type { Fixtures, PreviewCtx } from '/js/preview/fixture.js';
import { generateScene, SCENE_W, SCENE_H, type Scene } from '/shared/wimmel/scene.js';
import type { MapId } from '/shared/wimmel/maps.js';
import type { FBox, SceneInfo, WimmelTypes } from '/shared/games/wimmel.js';

const cache = new Map<MapId, { scene: Scene; info: SceneInfo; target: FBox }>();

/** A picture painted in the browser (the server writes a PNG; here a data URL does). */
function picture(map: MapId) {
  let c = cache.get(map);
  if (c) return c;
  const scene = generateScene(map, 4242, 'medium');
  const canvas = document.createElement('canvas');
  canvas.width = SCENE_W;
  canvas.height = SCENE_H;
  canvas
    .getContext('2d')!
    .putImageData(new ImageData(new Uint8ClampedArray(scene.raster.data), SCENE_W, SCENE_H), 0, 0);
  const b = scene.wanted.box;
  c = {
    scene,
    info: { map, url: canvas.toDataURL(), width: SCENE_W, height: SCENE_H },
    target: { x: b.x / SCENE_W, y: b.y / SCENE_H, w: b.w / SCENE_W, h: b.h / SCENE_H },
  };
  cache.set(map, c);
  return c;
}

const round = { round: 2, rounds: 5 };
const pids = (ctx: PreviewCtx) => ctx.players.map((p) => p.id);

export const fixtures: Fixtures<WimmelTypes> = {
  intro: {
    title: 'Intro',
    view: (ctx) => ({
      screen: 'intro',
      key: 'intro',
      rounds: 5,
      time: 60,
      difficulty: 'medium',
      endsAt: ctx.now + 12_000,
    }),
  },
  wanted: {
    title: 'Wanted poster',
    view: (ctx) => ({
      screen: 'wanted',
      key: 'w2',
      ...round,
      look: picture('village').scene.wanted.look,
      map: 'village',
      endsAt: ctx.now + 6000,
    }),
  },
  search: {
    title: 'Searching (two found, one miss)',
    players: 6,
    view: (ctx) => {
      const p = picture('beach');
      const ids = pids(ctx);
      return {
        screen: 'search',
        key: 'q2',
        ...round,
        scene: p.info,
        look: p.scene.wanted.look,
        endsAt: ctx.now + 41_000,
        hint: null,
        players: ids,
        found: ids
          .slice(0, 2)
          .map((pid, i) => ({ pid, ms: 9000 + i * 4000, points: 880 - i * 50 })),
        misses: { [ids[2]]: 1, [ids[3]]: 3 },
        out: [ids[3]],
      };
    },
  },
  hint: {
    title: 'Searching with hint',
    view: (ctx) => {
      const p = picture('castle');
      const t = p.target;
      return {
        screen: 'search',
        key: 'q2',
        ...round,
        scene: p.info,
        look: p.scene.wanted.look,
        endsAt: ctx.now + 12_000,
        hint: { x: t.x + t.w / 2 + 0.05, y: t.y + t.h / 2 - 0.04, r: 0.1 },
        players: pids(ctx),
        found: [],
        misses: {},
        out: [],
      };
    },
  },
  reveal: {
    title: 'Reveal',
    players: 5,
    view: (ctx) => {
      const p = picture('winter');
      const c: [number, number] = [p.target.x + p.target.w / 2, p.target.y + p.target.h / 2];
      return {
        screen: 'reveal',
        key: 'r2',
        ...round,
        scene: p.info,
        look: p.scene.wanted.look,
        target: p.target,
        results: ctx.players.map((pl, i) =>
          i < 3
            ? {
                pid: pl.id,
                ms: 6000 + i * 7000,
                points: 1000 - i * 120 + (i ? 0 : 150),
                misses: i,
                pins: [c],
              }
            : {
                pid: pl.id,
                ms: null,
                points: 0,
                misses: 3,
                pins: [
                  [0.2 + i * 0.1, 0.5],
                  [0.3, 0.6 - i * 0.05],
                ],
              },
        ),
      };
    },
  },
  scores: {
    title: 'Standings',
    view: (ctx) => ({
      screen: 'scores',
      key: 's2',
      last: false,
      standings: ctx.players.map((p, i) => ({
        pid: p.id,
        score: 3000 - i * 400,
        rank: i + 1,
        delta: 900 - i * 150,
      })),
    }),
  },
};
