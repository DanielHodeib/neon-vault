import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { useTempDb } from './testdb';

// Parallel requests against a real (temporary) database: money must not be created or overdrawn.
type Mods = { hub: typeof import('./hub'); daily: typeof import('./daily'); wallet: typeof import('./wallet') };
let m: Mods;
let n = 0;

before(async () => {
  useTempDb();
  m = { hub: await import('./hub'), daily: await import('./daily'), wallet: await import('./wallet') };
});
after(() => m.hub.db.$disconnect());

const user = (balance: number) => m.hub.db.user.create({ data: { username: `r${n++}`, passwordHash: 'x', balance } });
const balanceOf = async (id: string) => Number((await m.hub.db.user.findUniqueOrThrow({ where: { id } })).balance);

test('daily spin: five parallel spins pay exactly once', async () => {
  const u = await user(0);
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => m.daily.spinDaily(u.id)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(await m.hub.db.ledgerEntry.count({ where: { userId: u.id, kind: 'FAUCET' } }), 1);
});

test('bets: parallel stakes can never overdraw the balance', async () => {
  const u = await user(100);
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => m.wallet.placeBet(u.id, 60, 'plinko')));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(await balanceOf(u.id), 40);
});
