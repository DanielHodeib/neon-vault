import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { useTempDb } from './testdb';

// The spin's XP goes through the ledger, so a level crossed by it pays its bonus.
type Mods = { hub: typeof import('./hub'); daily: typeof import('./daily') };
let m: Mods;

before(async () => {
  useTempDb();
  m = { hub: await import('./hub'), daily: await import('./daily') };
});
after(() => m.hub.db.$disconnect());

test('daily spin: 120 XP, and crossing a level pays the level bonus exactly once', async () => {
  const u = await m.hub.db.user.create({ data: { username: 'spinner', passwordHash: 'x', balance: 0, xp: 950 } });
  const { reward } = await m.daily.spinDaily(u.id);
  await assert.rejects(m.daily.spinDaily(u.id), /Heute schon/);

  const row = await m.hub.db.user.findUniqueOrThrow({ where: { id: u.id } });
  assert.equal(row.xp, 1_070);
  assert.equal(Number(row.balance), reward + 1_000); // level 2 pays 2 × 500
  assert.equal(await m.hub.db.ledgerEntry.count({ where: { userId: u.id, kind: 'BONUS', note: 'Level 2' } }), 1);
});
