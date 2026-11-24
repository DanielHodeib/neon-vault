import assert from 'node:assert/strict';
import { test } from 'node:test';

import { aviaFlight } from './avia';
import { arcShare, buildScene, HIT_R, itemPos, newHits, phaseAt, posAt, SHIP_HALF, VK } from './aviaScene';

// a fixed pseudo-random source, so every run checks the same 300 flights
const flights = Array.from({ length: 300 }, (_, k) => {
  let s = k * 7919 + 1;
  return aviaFlight((max) => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 8) % max);
});
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, (a.y - b.y) * VK);

test('scene: same flight, same picture', () => {
  assert.deepEqual(buildScene(flights[3]), buildScene(flights[3]));
});

test('scene: the path runs through every pick-up, in order', () => {
  for (const f of flights) {
    const scene = buildScene(f);
    scene.items.forEach((it, k) => {
      assert.ok(dist(posAt(scene, it.arc), it) < 0.6, 'plane passes through the item');
      if (k) assert.ok(it.arc > scene.items[k - 1].arc);
    });
  }
});

test('scene: no teleporting, no flying backwards', () => {
  for (const f of flights.slice(0, 60)) {
    const scene = buildScene(f);
    let prev = posAt(scene, 0);
    for (let k = 1; k <= 1000; k++) {
      const p = posAt(scene, (scene.length * k) / 1000);
      assert.ok(dist(prev, p) < (scene.length / 1000) * 1.2, 'steps stay small');
      assert.ok(p.x >= prev.x - 0.5, 'always moves forward');
      prev = p;
    }
  }
});

test('scene: decoys never sit on the flight line', () => {
  for (const f of flights) {
    const scene = buildScene(f);
    assert.ok(scene.decoys.length > 6);
    for (const d of scene.decoys) assert.ok(scene.path.every((p) => dist(p, d) > HIT_R * 3), 'a decoy would look collectable');
  }
});

test('scene: lands on the carrier only when the server says so', () => {
  for (const f of flights) {
    const scene = buildScene(f);
    const off = Math.abs(scene.end.x - scene.shipX);
    if (f.landed) assert.ok(off < 1);
    else assert.ok(off > SHIP_HALF + 30, `miss ends ${off} m from the ship`);
    assert.deepEqual(posAt(scene, scene.length).x, scene.end.x);
  }
});

test('scene: skipped frames still pick up every item once, in order', () => {
  for (const f of flights.slice(0, 60)) {
    const scene = buildScene(f);
    for (const step of [0.5, 7, 40, 400]) {
      const seen: number[] = [];
      for (let s = 0; s <= scene.length + step; s += step) seen.push(...newHits(scene, Math.min(s, scene.length), seen.length));
      assert.deepEqual(seen, f.items.map((_, i) => i));
    }
  }
});

test('scene: rockets fly in from ahead and meet the plane at their pick-up point', () => {
  const f = flights.find((x) => x.items.some((i) => i.kind === 'rocket'))!;
  const scene = buildScene(f);
  const it = scene.items.find((i) => i.item.kind === 'rocket')!;
  assert.ok(itemPos(it, it.arc - 20).x > it.x + 30);
  assert.deepEqual(itemPos(it, it.arc), { x: it.x, y: it.y });
});

test('timing: the plane speeds up, cruises and slows down; phases follow the flight', () => {
  assert.equal(arcShare(0), 0);
  assert.ok(Math.abs(arcShare(1) - 1) < 1e-9);
  let last = 0;
  for (let t = 0.01; t <= 1; t += 0.01) {
    const a = arcShare(t);
    assert.ok(a >= last, 'never goes back');
    last = a;
  }
  assert.ok(arcShare(0.1) < 0.1 && arcShare(0.5) > 0.4);
  const scene = buildScene(flights[0]);
  assert.equal(phaseAt(scene, 5, 0.05), 'TAKEOFF');
  assert.equal(phaseAt(scene, scene.items[3].arc, 0.5), 'IN_FLIGHT');
  assert.equal(phaseAt(scene, scene.items[9].arc + 5, 0.9), 'LANDING');
  assert.equal(phaseAt(scene, scene.length, 1), 'FINISHED');
});
