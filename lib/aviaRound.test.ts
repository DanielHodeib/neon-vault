import assert from 'node:assert/strict';
import { test } from 'node:test';

import { canStart, isActive, transition, type RoundEvent, type RoundState } from './aviaRound';

const run = (start: RoundState, ...events: RoundEvent[]) => events.reduce(transition, start);

test('round: the whole lifecycle in order, and back to idle', () => {
  const s = run('IDLE', { type: 'REQUEST' }, { type: 'FLIGHT_STARTED' }, { type: 'PHASE', phase: 'IN_FLIGHT' }, { type: 'PHASE', phase: 'LANDING' }, { type: 'DONE' });
  assert.equal(s, 'FINISHED');
  assert.equal(run(s, { type: 'NEXT' }, { type: 'RESET_DONE' }), 'IDLE');
});

test('round: a refused bet goes back to idle without a flight', () => {
  assert.equal(run('IDLE', { type: 'REQUEST' }, { type: 'FAILED' }), 'IDLE');
});

test('round: invalid steps are ignored (no second round, no going back, no early finish)', () => {
  assert.equal(run('IN_FLIGHT', { type: 'REQUEST' }), 'IN_FLIGHT');
  assert.equal(run('BETTING', { type: 'REQUEST' }), 'BETTING');
  assert.equal(run('IN_FLIGHT', { type: 'PHASE', phase: 'TAKEOFF' }), 'IN_FLIGHT');
  assert.equal(run('IDLE', { type: 'DONE' }), 'IDLE');
  assert.equal(run('FINISHED', { type: 'DONE' }), 'FINISHED');
  assert.equal(run('IDLE', { type: 'FLIGHT_STARTED' }), 'IDLE');
  assert.equal(run('TAKEOFF', { type: 'FAILED' }), 'TAKEOFF');
});

test('round: Start is only possible when nothing is running', () => {
  for (const s of ['IDLE', 'FINISHED'] as RoundState[]) assert.ok(canStart(s) && !isActive(s));
  for (const s of ['BETTING', 'TAKEOFF', 'IN_FLIGHT', 'LANDING'] as RoundState[]) assert.ok(!canStart(s) && isActive(s));
  assert.ok(!canStart('RESET'));
});
