import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { useTempDb } from './testdb';

// "rounds" week: only real stakes count, and cancelled ones are taken off again.
type Mods = { hub: typeof import('./hub'); t: typeof import('./tournament'); wallet: typeof import('./wallet') };
let m: Mods;

before(async () => {
  useTempDb();
  m = { hub: await import('./hub'), t: await import('./tournament'), wallet: await import('./wallet') };
});
after(() => m.hub.db.$disconnect());

test('rounds count stakes from 100 NVC, minus cancelled ones, never below zero', async () => {
  let week = m.wallet.startOfWeek(new Date('2026-11-09T12:00:00Z'));
  while (m.t.kindOf(week) !== 'rounds') week = new Date(week.getTime() + 7 * 86_400_000);
  const createdAt = new Date(week.getTime() + 3_600_000);
  const player = async (username: string, rows: [string, number][]) => {
    const u = await m.hub.db.user.create({ data: { username, passwordHash: 'x' } });
    for (const [kind, amount] of rows) await m.hub.db.ledgerEntry.create({ data: { userId: u.id, kind, amount, createdAt } });
  };
  await player('spammer', [['BET', -1], ['BET', -99]]);
  await player('canceller', [['BET', -100], ['CANCEL', 100], ['CANCEL', 100]]);
  await player('player', [['BET', -100], ['BET', -500], ['BET', -100], ['CANCEL', 100], ['CANCEL', 50]]);

  const top = await m.t.standings(week);
  assert.deepEqual(top.map((s) => [s.username, s.score]), [['player', 2]]);
});
