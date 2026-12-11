// 📳 Phone nudges: "your turn" buzz and the "hurry up" buzz before a deadline (client/js/common/attention.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAttention, HURRY_BUZZ, TURN_BUZZ } from '../client/js/common/attention.ts';

function setup(t: import('node:test').TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const buzzes: (number | number[])[] = [];
  const a = createAttention(
    (p) => buzzes.push(p),
    () => Date.now(),
  );
  const tick = (ms: number) => t.mock.timers.tick(ms);
  return { a, buzzes, tick, now: () => Date.now() };
}

test('attention: hurry buzz 5 s before a short deadline, once', (t) => {
  const { a, buzzes, tick, now } = setup(t);
  a.set({ key: 'q1', endsAt: now() + 20_000 });
  assert.deepEqual(buzzes, []);
  tick(14_900);
  assert.deepEqual(buzzes, []);
  tick(200);
  assert.deepEqual(buzzes, [HURRY_BUZZ]);
  // the same question again (every view update): no second buzz
  a.set({ key: 'q1', endsAt: now() + 4_000 });
  tick(10_000);
  assert.equal(buzzes.length, 1);
});

test('attention: long timers warn 10 s ahead', (t) => {
  const { a, buzzes, tick, now } = setup(t);
  a.set({ key: 'q1', endsAt: now() + 60_000 });
  tick(49_900);
  assert.deepEqual(buzzes, []);
  tick(200);
  assert.deepEqual(buzzes, [HURRY_BUZZ]);
});

test('attention: answering in time cancels the hurry buzz', (t) => {
  const { a, buzzes, tick, now } = setup(t);
  a.set({ key: 'q1', endsAt: now() + 20_000 });
  tick(5_000);
  a.set(null);
  tick(30_000);
  assert.deepEqual(buzzes, []);
});

test('attention: turn buzz once per key, also after clearing in between', (t) => {
  const { a, buzzes, tick, now } = setup(t);
  a.set({ key: 'turn1', endsAt: now() + 30_000, turn: true });
  assert.deepEqual(buzzes, [TURN_BUZZ]);
  a.set({ key: 'turn1', endsAt: now() + 30_000, turn: true });
  a.set(null);
  a.set({ key: 'turn1', endsAt: now() + 30_000, turn: true });
  assert.deepEqual(buzzes, [TURN_BUZZ]);
  tick(26_000);
  assert.deepEqual(buzzes, [TURN_BUZZ, HURRY_BUZZ]);
  // the next turn buzzes again
  a.set({ key: 'turn2', turn: true });
  assert.deepEqual(buzzes, [TURN_BUZZ, HURRY_BUZZ, TURN_BUZZ]);
});

test('attention: no hurry buzz when there was barely time from the start', (t) => {
  const { a, buzzes, tick, now } = setup(t);
  // joined (or reconnected) with 4 s left: no buzz
  a.set({ key: 'q1', endsAt: now() + 4_000 });
  tick(10_000);
  // no deadline at all
  a.set({ key: 'q2' });
  tick(10_000);
  assert.deepEqual(buzzes, []);
});

test('attention: a new deadline for the same key reschedules (before it has buzzed)', (t) => {
  const { a, buzzes, tick, now } = setup(t);
  a.set({ key: 'q1', endsAt: now() + 20_000 });
  tick(10_000);
  a.set({ key: 'q1', endsAt: now() + 20_000 });
  tick(10_000);
  assert.deepEqual(buzzes, []);
  tick(5_100);
  assert.deepEqual(buzzes, [HURRY_BUZZ]);
});
