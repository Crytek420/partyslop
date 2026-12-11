// Where emotes pop up on the TV (shared/emote-layout.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeEmote, type Rect } from '../shared/emote-layout.ts';

/** A seeded random generator, so the tests are repeatable. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed / 2 ** 31;
  };
}
const inside = (r: Rect, a: Rect) =>
  r.x >= a.x - 1e-9 &&
  r.y >= a.y - 1e-9 &&
  r.x + r.w <= a.x + a.w + 1e-9 &&
  r.y + r.h <= a.y + a.h + 1e-9;
const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('emotes stay inside the allowed areas', () => {
  const areas = [
    { x: 0, y: 0, w: 200, h: 600 },
    { x: 800, y: 100, w: 200, h: 300 },
  ];
  const rand = seeded(1);
  for (let i = 0; i < 200; i++) {
    const r = placeEmote(areas, 100, { rand })!;
    assert.ok(
      areas.some((a) => inside(r, a)),
      JSON.stringify(r),
    );
    assert.equal(r.w, 100);
  }
  assert.equal(placeEmote([], 100), null, 'no area: no emote');
  assert.equal(placeEmote([{ x: 0, y: 0, w: 0, h: 50 }], 100), null);
});

test('emotes spread out and only overlap when the area is full', () => {
  const area = { x: 0, y: 0, w: 1000, h: 500 };
  const rand = seeded(7);
  const taken: Rect[] = [];
  // ten 100 px emotes fit easily into 1000×500 – none may overlap
  for (let i = 0; i < 10; i++) {
    const r = placeEmote([area], 100, { taken, rand })!;
    for (const t of taken) assert.ok(!overlaps(r, t), `emote ${i} overlaps`);
    taken.push(r);
  }
  // once it is full they do overlap – but still inside the area
  const full = Array.from({ length: 50 }, (_, i) => ({
    x: (i % 10) * 100,
    y: Math.floor(i / 10) * 100,
    w: 100,
    h: 100,
  }));
  const r = placeEmote([area], 100, { taken: full, rand })!;
  assert.ok(inside(r, area));
});

test('a big emote shrinks to fit a small area, and prefers an area where it fits', () => {
  const narrow = { x: 0, y: 0, w: 80, h: 600 };
  const r = placeEmote([narrow], 200, { rand: seeded(3) })!;
  assert.deepEqual([r.w, r.h], [80, 80]);
  assert.ok(inside(r, narrow));
  const wide = { x: 500, y: 0, w: 400, h: 400 };
  const rand = seeded(5);
  for (let i = 0; i < 20; i++) assert.equal(placeEmote([narrow, wide], 200, { rand })!.w, 200);
});

test('what must stay visible is never covered – emotes get smaller or are left out', () => {
  const screen = { x: 0, y: 0, w: 1000, h: 600 };
  // the game's board fills the middle, free strips of 150 px left and right
  const board = { x: 150, y: 0, w: 700, h: 600 };
  const rand = seeded(11);
  for (let i = 0; i < 100; i++) {
    const r = placeEmote([screen], 120, { avoid: [board], rand })!;
    assert.ok(!overlaps(r, board), JSON.stringify(r));
    assert.equal(r.w, 120);
  }
  // an L emote (300) doesn't fit next to it: half size does
  const big = placeEmote([screen], 300, { avoid: [board], minSide: 75, rand })!;
  assert.equal(big.w, 150);
  assert.ok(!overlaps(big, board));
  // no room at all (not even at the smallest size): left out
  assert.equal(placeEmote([screen], 300, { avoid: [screen], minSide: 75, rand }), null);
  assert.equal(placeEmote([screen], 200, { avoid: [board] }), null, 'no smaller size allowed');
});
