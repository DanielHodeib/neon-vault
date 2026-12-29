import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { useTempDb } from './testdb';

// Sessions and accounts: broken cookies, logout, and names that differ only in case.
type Mods = { hub: typeof import('./hub'); s: typeof import('./session') };
let m: Mods;

before(async () => {
  useTempDb();
  m = { hub: await import('./hub'), s: await import('./session') };
});
after(() => m.hub.db.$disconnect());

test('a malformed cookie reads as no cookie instead of throwing', () => {
  assert.equal(m.s.readCookie('a=1; nv=%E0%A4%A', 'nv'), undefined);
  assert.equal(m.s.readCookie('nv=%', 'nv'), undefined);
  assert.equal(m.s.readCookie('a=1; nv=x%20y', 'nv'), 'x y');
});

test('a username that differs only in case is taken', async () => {
  await m.s.createAccount('Daniel_1', 'x');
  await assert.rejects(m.s.createAccount('daniel_1', 'x'), /vergeben/);
  await assert.rejects(m.s.createAccount('Daniel_1', 'x'), /vergeben/);
  await m.s.createAccount('Daniel_2', 'x');
  const both = await Promise.allSettled([m.s.createAccount('Race', 'x'), m.s.createAccount('race', 'x')]);
  assert.equal(both.filter((r) => r.status === 'fulfilled').length, 1);
});

test('logout ends only that session and disconnects only its sockets', async () => {
  const u = await m.s.createAccount('logout', 'x');
  const here = await m.s.newSession(u.id);
  const phone = await m.s.newSession(u.id);
  const cut: string[] = [];
  m.hub.hub.io = { in: (room: string) => ({ disconnectSockets: () => cut.push(room) }) } as never;
  await m.s.dropSession(here.token);
  m.hub.hub.io = null;
  assert.deepEqual(cut, [m.s.sessionRoom(here.token)]);
  assert.equal(await m.s.userFromToken(here.token), null);
  assert.equal((await m.s.userFromToken(phone.token))?.id, u.id);
});
