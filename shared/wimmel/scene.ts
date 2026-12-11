/**
 * Wimmelbild: one round's picture. The base map (buildings, terrain, props) is the same every time;
 * the people, their poses, the animals and the one wanted person are placed anew from a seed.
 *
 * Two promises the game relies on:
 *  - exactly one person looks like the wanted poster – everybody else differs in at least one
 *    visible pixel *in their own pose* (`signature`), look-alikes included;
 *  - nothing is drawn over the wanted person: no prop, person or animal in front of them overlaps
 *    their box.
 */
import { Raster, rnd, type Rnd } from './raster.ts';
import {
  SCENE_W,
  SCENE_H,
  WALK,
  WATER,
  SWIM,
  type MapBuilder,
  type Prop,
  type Spot,
  type WinSpot,
  type AnimalGroup,
} from './kit.ts';
import {
  FULL_POSES,
  FREE_POSES,
  animalSize,
  decoyLook,
  drawAnimal,
  drawPerson,
  personBox,
  randomLook,
  signature,
  wantedLook,
  type Box,
  type Look,
  type Pose,
  type Season,
} from './people.ts';
import { MAPS, type MapId } from './maps.ts';

export { SCENE_W, SCENE_H };

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
/** people and look-alikes per picture (times the map's crowd factor) */
export const CROWD: Record<Difficulty, { people: number; decoys: number }> = {
  easy: { people: 140, decoys: 4 },
  medium: { people: 230, decoys: 10 },
  hard: { people: 340, decoys: 22 },
};

export interface BuiltMap {
  base: Raster;
  mask: Uint8Array;
  props: Prop[];
  seats: Spot[];
  leans: Spot[];
  windows: WinSpot[];
  insides: WinSpot[];
  towels: Spot[];
  animals: AnimalGroup[];
  season: Season;
  crowd: number;
}

const built = new Map<MapId, BuiltMap>();

/** The fixed part of a map (painted once per process). */
export function builtMap(id: MapId): BuiltMap {
  let m = built.get(id);
  if (!m) {
    const b: MapBuilder = MAPS[id].build();
    m = {
      base: b.r,
      mask: b.mask,
      props: b.props,
      seats: b.seats,
      leans: b.leans,
      windows: b.windows,
      insides: b.insides,
      towels: b.towels,
      animals: b.animals,
      season: b.season,
      crowd: b.crowd,
    };
    built.set(id, m);
  }
  return m;
}

export interface Wanted {
  look: Look;
  pose: Pose;
  flip: boolean;
  /** feet */
  x: number;
  y: number;
  /** what the wanted person covers in the picture (scene pixels) */
  box: Box;
}

export interface Scene {
  map: MapId;
  raster: Raster;
  wanted: Wanted;
  /** people in the picture, the wanted one included */
  people: number;
}

const INSIDE_POSES: Pose[] = ['stand', 'walk', 'phone', 'carry', 'point', 'hips'];
const ACC = [0xff4f9a, 0xffd23f, 0x29adff, 0x3ddc84, 0xe8323c, 0xa259ff, 0xff8a1a, 0xf4f0ff];

const hits = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Poses some outfits can't do (a top hat would leave the sprite when jumping). */
function fit(L: Look, pose: Pose): Pose {
  return pose === 'jump' && L.hat === 'top' ? 'cheer' : pose;
}

export function generateScene(
  mapId: MapId,
  seed: number,
  difficulty: Difficulty = 'medium',
): Scene {
  const m = builtMap(mapId);
  const R: Rnd = rnd(seed ^ 0x5bd1e995);
  const out = m.base.clone();
  const maskAt = (x: number, y: number) =>
    x < 0 || y < 0 || x >= SCENE_W || y >= SCENE_H
      ? 0
      : m.mask[Math.floor(y) * SCENE_W + Math.floor(x)];
  const feetOk = (x: number, y: number, bit = WALK) =>
    x >= 6 &&
    x < SCENE_W - 6 &&
    y >= 22 &&
    y < SCENE_H - 2 &&
    !!(maskAt(x, y) & bit) &&
    !!(maskAt(x - 3, y) & bit) &&
    !!(maskAt(x + 3, y) & bit) &&
    !!(maskAt(x, y - 2) & bit);

  // ------------------------------------------------ the wanted person
  const look = wantedLook(R, m.season);
  const sigs = new Map<Pose, string>();
  const wantedSig = (pose: Pose) => {
    let s = sigs.get(pose);
    if (s === undefined) sigs.set(pose, (s = signature(look, pose)));
    return s;
  };
  const clear = (box: Box, y: number) =>
    !m.props.some(
      (p) => p.base >= y && hits(p.box, { x: box.x - 1, y: box.y - 1, w: box.w + 2, h: box.h + 2 }),
    );
  let wanted: Wanted | null = null;
  let wantedBase = 0;
  const usedSeat = new Set<Spot>();
  const tryAt = (x: number, y: number, pose: Pose): boolean => {
    pose = fit(look, pose);
    const box = personBox(x, y, look, pose);
    if (box.x < 4 || box.x + box.w > SCENE_W - 4 || box.y < 4 || !clear(box, y)) return false;
    wanted = { look, pose, flip: R.chance(0.5), x, y, box };
    wantedBase = pose === 'sit' ? y + 0.5 : y;
    return true;
  };
  const roll = R();
  if (roll < 0.2 && m.seats.length) {
    for (const s of shuffled(R, m.seats))
      if (tryAt(s.x, s.y, 'sit')) {
        usedSeat.add(s);
        break;
      }
  } else if (roll < 0.35 && m.leans.length) {
    for (const s of shuffled(R, m.leans))
      if (feetOk(s.x, s.y) && tryAt(s.x, s.y, 'lean')) {
        usedSeat.add(s);
        break;
      }
  }
  const freeFull = FULL_POSES.filter((p) => p !== 'sit' && p !== 'lean');
  for (let i = 0; !wanted && i < 5000; i++) {
    const x = R.int(12, SCENE_W - 13);
    const y = R.int(30, SCENE_H - 4);
    if (feetOk(x, y)) tryAt(x, y, R.pick(freeFull));
  }
  if (!wanted) throw new Error(`wimmel: no place for the wanted person on ${mapId}`);
  const W: Wanted = wanted;
  const guard = { x: W.box.x - 2, y: W.box.y - 2, w: W.box.w + 4, h: W.box.h + 4 };

  // ------------------------------------------------ everybody else
  const items: { base: number; draw: (r: Raster) => void }[] = m.props.map((p) => ({
    base: p.base,
    draw: p.draw,
  }));
  items.push({
    base: wantedBase,
    draw: (r) => drawPerson(r, W.x, W.y, look, W.pose, { flip: W.flip, acc: R.pick(ACC) }),
  });
  const total = Math.round(CROWD[difficulty].people * m.crowd);
  let people = 1;
  const taken = new Set<number>();
  const cell = (x: number, y: number) => Math.floor(y / 4) * 1000 + Math.floor(x / 5);
  const inFront = (box: Box, base: number) => base >= wantedBase && hits(box, guard);

  /** Adds a person unless they would cover the wanted one or look exactly like them. */
  const add = (
    L: Look,
    pose: Pose,
    x: number,
    y: number,
    { base = y, reroll = true, clip }: { base?: number; reroll?: boolean; clip?: Box } = {},
  ): boolean => {
    pose = fit(L, pose);
    if (!clip && inFront(personBox(x, y, L, pose), base)) return false;
    for (let k = 0; signature(L, pose) === wantedSig(pose); k++) {
      if (!reroll || k > 8) return false;
      L = randomLook(R, m.season);
      pose = fit(L, pose);
    }
    const flip = R.chance(0.5);
    const acc = R.pick(ACC);
    if (clip) drawPerson(out, x, y, L, pose, { flip, clip });
    else items.push({ base, draw: (r) => drawPerson(r, x, y, L, pose, { flip, acc }) });
    people++;
    return true;
  };
  const freeSpot = (bit = WALK): [number, number] | null => {
    for (let i = 0; i < 60; i++) {
      const x = R.int(8, SCENE_W - 9);
      const y = R.int(24, SCENE_H - 3);
      if (feetOk(x, y, bit) && !taken.has(cell(x, y))) return [x, y];
    }
    return null;
  };

  // people in windows and behind stall counters: part of the background, drawn right away
  for (const w of m.windows)
    if (R.chance(0.42)) add(randomLook(R, m.season), 'window', w.x, w.y, { clip: w.clip });
  for (const w of m.insides)
    if (R.chance(0.5))
      add(randomLook(R, m.season), R.pick(INSIDE_POSES), w.x, w.y, { clip: w.clip });
  for (const s of m.seats)
    if (!usedSeat.has(s) && R.chance(0.55))
      add(randomLook(R, m.season), 'sit', s.x, s.y, { base: s.y + 0.5 });
  for (const s of m.leans) {
    if (usedSeat.has(s) || !R.chance(0.3) || !feetOk(s.x, s.y)) continue;
    if (add(randomLook(R, m.season), 'lean', s.x, s.y)) taken.add(cell(s.x, s.y));
  }
  for (const s of m.towels)
    if (R.chance(0.7)) add(randomLook(R, m.season), 'lie', s.x, s.y, { base: s.y + 2 });
  // swimmers
  const swimmers = Math.round(total * 0.06);
  for (let i = 0; i < swimmers; i++) {
    const p = freeSpot(SWIM);
    if (p && add(randomLook(R, m.season), 'swim', p[0], p[1])) taken.add(cell(p[0], p[1]));
  }
  // animals
  for (const g of m.animals) {
    const [aw, ah] = animalSize(g.kind);
    for (let i = 0, placed = 0; placed < g.n && i < g.n * 30; i++) {
      const x = g.area.x + R() * g.area.w;
      const y = g.area.y + R() * g.area.h;
      if (!(maskAt(x, y) & (g.water ? WATER : WALK)) || taken.has(cell(x, y))) continue;
      const box = { x: x - aw / 2, y: y - ah, w: aw, h: ah };
      if (inFront(box, y)) continue;
      const flip = R.chance(0.5);
      const kind = g.kind;
      const ar = rnd(R.int(0, 1e9));
      items.push({
        base: y,
        draw: (r) => drawAnimal(r, Math.round(x), Math.round(y), kind, ar, flip),
      });
      taken.add(cell(x, y));
      placed++;
    }
  }
  // look-alikes, then the crowd
  for (let i = 0, placed = 0; placed < CROWD[difficulty].decoys && i < 400; i++) {
    const p = freeSpot();
    if (!p) continue;
    if (add(decoyLook(R, look), R.pick(freeFull), p[0], p[1], { reroll: false })) {
      taken.add(cell(p[0], p[1]));
      placed++;
    }
  }
  for (let i = 0; people < total && i < total * 20; i++) {
    const p = freeSpot();
    if (!p) continue;
    if (add(randomLook(R, m.season), R.pick(FREE_POSES), p[0], p[1])) taken.add(cell(p[0], p[1]));
  }

  items.sort((a, b) => a.base - b.base);
  for (const it of items) it.draw(out);
  return { map: mapId, raster: out, wanted: W, people };
}

function shuffled<T>(R: Rnd, arr: readonly T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Is (x, y) – scene pixels – on the wanted person? `margin` forgives a thumb that is a bit off. */
export function hitsWanted(w: Pick<Wanted, 'box'>, x: number, y: number, margin = 4): boolean {
  const b = w.box;
  return (
    x >= b.x - margin && x <= b.x + b.w + margin && y >= b.y - margin && y <= b.y + b.h + margin
  );
}

export { type MapId, MAP_IDS } from './maps.ts';
