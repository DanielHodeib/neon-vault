import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addBets, rouletteMultiplier, type RouletteBet } from './roulette';

test('bets on the same field merge into one entry without changing stake or payout', () => {
  const bets: RouletteBet[] = [
    { type: 'number', value: 7, amount: 10 },
    { type: 'red', amount: 100 },
    { type: 'number', value: 7, amount: 5 },
    { type: 'dozen', value: 1, amount: 20 },
    { type: 'column', value: 1, amount: 30 },
    { type: 'red', amount: 1 },
  ];
  const slip: RouletteBet[] = [];
  for (const b of bets) addBets(slip, [b]);
  assert.equal(slip.length, 4);
  assert.equal(bets[0].amount, 10, 'the input is not changed');
  const sum = (list: RouletteBet[], n: number) => list.reduce((s, b) => s + b.amount * rouletteMultiplier(b, n), 0);
  for (let n = 0; n <= 36; n++) assert.equal(sum(slip, n), sum(bets, n), `number ${n}`);
});
