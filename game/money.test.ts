import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { useTempDb } from '../lib/testdb';

// Ways a player could create or lose coins by timing: each drives the real socket handlers with a fake socket.
type Mods = {
  hub: typeof import('../lib/hub');
  slots: typeof import('./slotsHandler');
  bj: typeof import('./blackjack');
  poker: typeof import('./poker');
  table: typeof import('./pokerTable');
};
let m: Mods;
let n = 0;

before(async () => {
  useTempDb();
  m = {
    hub: await import('../lib/hub'),
    slots: await import('./slotsHandler'),
    bj: await import('./blackjack'),
    poker: await import('./poker'),
    table: await import('./pokerTable'),
  };
});
after(async () => {
  await m.bj.refundBlackjack(); // also stops the table timers
  await m.poker.refundPoker();
  await m.hub.db.$disconnect();
});

const user = async () => (await m.hub.db.user.create({ data: { username: `m${n++}`, passwordHash: 'x', balance: 10_000 } })).id;
const balance = async (id: string) => Number((await m.hub.db.user.findUniqueOrThrow({ where: { id } })).balance);

// Last state each room was sent.
/* eslint-disable @typescript-eslint/no-explicit-any -- minimal stand-ins for socket.io */
const states = new Map<string, any>();
const io = {
  to: (room: string) => ({ emit: (_e: string, state: unknown) => void states.set(room, state) }),
  in: () => ({ socketsLeave() {}, fetchSockets: async () => [] }),
  sockets: { adapter: { rooms: new Map() } },
} as any;

/** Registers a game for a user and returns a function that sends one event and resolves with the reply. */
function connect(register: (io: any, socket: any) => void, id: string) {
  const handlers: Record<string, (data: unknown, ack: (res: any) => void) => void> = {};
  const socket = { data: { user: { id, username: id, role: 'USER' } }, on: (e: string, fn: any) => void (handlers[e] = fn), join() {}, emit() {} };
  register(io, socket);
  return (event: string, data: unknown = {}) => new Promise<any>((resolve) => handlers[event](data, resolve));
}

test('slots: open free spins block paid spins elsewhere, so a cheap scatter cannot add rich spins', async () => {
  const id = await user();
  await m.hub.db.freeSpins.create({ data: { userId: id, machine: 'freespins', bet: 1000, spins: 3 } });
  const call = connect(m.slots.registerSlots, id);

  const other = await call('slots:spin', { machine: 'bookofra', amount: 50 });
  assert.equal(other.ok, false);
  assert.equal(await balance(id), 10_000);

  const own = await call('slots:spin', { machine: 'freespins', amount: 50 });
  assert.equal(own.ok, true);
  assert.equal(own.free, true);
  assert.equal(own.bet, 1000);
});

/** A blackjack hand that waits for its player; deals that end at once or ask for insurance are retried. */
async function dealt() {
  for (let i = 0; i < 40; i++) {
    const id = await user();
    const call = connect(m.bj.registerBlackjack(io), id);
    const room = `bj:${(await call('bj:create', { bots: 0, isPrivate: true })).state.id}`;
    await call('bj:bet', { amount: 100 });
    if (states.get(room).phase === 'playing' && states.get(room).turn) return { id, call, room };
    await call('bj:leave');
  }
  throw new Error('no playable hand in 40 deals');
}

/** Stakes that were kept: debits minus the ones handed back. */
const stakes = async (id: string) => {
  const rows = await m.hub.db.ledgerEntry.findMany({ where: { userId: id } });
  return rows.filter((r) => r.kind === 'BET').length - rows.filter((r) => r.kind === 'CANCEL').length;
};

test('blackjack: a double click on double debits one extra stake, not two', async () => {
  const { id, call } = await dealt();
  const replies = await Promise.all([call('bj:action', { action: 'double' }), call('bj:action', { action: 'double' })]);
  assert.equal(replies.filter((r) => r.ok).length, 1);
  assert.equal(await stakes(id), 2);
});

test('blackjack: standing while a double is being paid hands the extra stake back', async () => {
  const { id, call } = await dealt();
  await Promise.all([call('bj:action', { action: 'double' }), call('bj:action', { action: 'stand' })]);
  assert.equal(await stakes(id), 1);
});

test('blackjack: the last player leaving mid-hand still gets the round settled', async () => {
  const { call, room } = await dealt();
  await call('bj:leave');
  assert.equal(states.get(room).phase, 'result');
});

test('poker: two players joining the last seat get one seat, the other keeps the money', async () => {
  const host = connect(m.poker.registerPoker(io), await user());
  const { id: tableId } = await host('poker:create', { bots: m.table.MAX_SEATS - 2, isPrivate: true, buyIn: 1000 });
  const guests = [await user(), await user()];
  const replies = await Promise.all(guests.map((id) => connect(m.poker.registerPoker(io), id)('poker:join', { id: tableId, buyIn: 1000 })));

  assert.equal(replies.filter((r) => r.ok).length, 1);
  assert.equal(m.table.tables.get(tableId)!.seats.length, m.table.MAX_SEATS);
  assert.equal((await balance(guests[0])) + (await balance(guests[1])), 19_000);
});

test('poker: joining a table that closes during the buy-in loses nothing', async () => {
  const host = connect(m.poker.registerPoker(io), await user());
  const { id: tableId } = await host('poker:create', { bots: 1, isPrivate: true, buyIn: 1000 });
  const guest = await user();
  await Promise.all([host('poker:leave'), connect(m.poker.registerPoker(io), guest)('poker:join', { id: tableId, buyIn: 1000 })]);

  const seat = m.table.tables.get(tableId)?.seats.find((s) => s.userId === guest);
  assert.equal((await balance(guest)) + (seat?.stack ?? 0), 10_000);
});

test('poker: a table whose creator cannot pay the buy-in is not left behind', async () => {
  const call = connect(m.poker.registerPoker(io), await user());
  const before = m.table.tables.size;
  const reply = await call('poker:create', { bots: 2, isPrivate: false, buyIn: 100_000 });
  assert.equal(reply.ok, false);
  assert.equal(m.table.tables.size, before);
});
