import assert from 'node:assert/strict';
import { test } from 'node:test';

import { WHEEL_OPTIONS, WHEEL_SEGMENTS } from '../lib/wheel';

test('wheel has 30 segments matching the option counts', () => {
  assert.equal(WHEEL_SEGMENTS.length, 30);
  for (const o of WHEEL_OPTIONS) assert.equal(WHEEL_SEGMENTS.filter((m) => m === o.multiplier).length, o.count);
});

test('every wheel option returns 95–100 %', () => {
  for (const o of WHEEL_OPTIONS) {
    const rtp = (o.multiplier * WHEEL_SEGMENTS.filter((m) => m === o.multiplier).length) / WHEEL_SEGMENTS.length;
    assert.ok(rtp >= 0.95 && rtp <= 1, `${o.multiplier}x returns ${rtp}`);
  }
});

test('wheel bonus: the bonus wheel averages exactly 30×, so the gold segment keeps its 100 % return', async () => {
  const { WHEEL_BONUS, WHEEL_BONUS_SEGMENTS } = await import('../lib/wheel');
  const avg = WHEEL_BONUS_SEGMENTS.reduce((s, m) => s + m, 0) / WHEEL_BONUS_SEGMENTS.length;
  assert.equal(avg, 30);
  assert.equal(WHEEL_BONUS_SEGMENTS.length, WHEEL_BONUS.reduce((s, b) => s + b.weight, 0));
  for (const b of WHEEL_BONUS) assert.equal(WHEEL_BONUS_SEGMENTS.filter((m) => m === b.multiplier).length, b.weight);
});
