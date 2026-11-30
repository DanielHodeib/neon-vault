import assert from 'node:assert/strict';
import test from 'node:test';

import path from 'node:path';

import { backupName, outdated } from './backup';

test('backup names are dated and safe', () => {
  assert.equal(backupName(new Date('2026-11-11T20:00:00Z')), 'neon-vault-2026-11-11.db.gz');
});

test('only the newest snapshots are kept, other files are ignored', () => {
  const files = ['neon-vault-2026-11-01.db', 'neon-vault-2026-11-03.db.gz', 'neon-vault-2026-11-02.db.gz', 'notes.txt', 'pre-update-20261126-093020.db'];
  assert.deepEqual(outdated(files, 2), ['neon-vault-2026-11-01.db']); // old uncompressed snapshots age out like the rest
  assert.deepEqual(outdated(files, 5), []);
});

test('offsite copy runs the configured command with BACKUP_DIR and does nothing when unset', async () => {
  const { mkdtemp, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { offsiteCopy } = await import('./backup');
  const dir = await mkdtemp(path.join(tmpdir(), 'nv-offsite-'));
  delete process.env.OFFSITE_BACKUP_CMD;
  await offsiteCopy(); // no command: no error
  process.env.BACKUP_DIR = dir;
  process.env.OFFSITE_BACKUP_CMD = 'echo done > "$BACKUP_DIR/marker.txt"';
  await offsiteCopy();
  assert.equal((await readFile(path.join(dir, 'marker.txt'), 'utf8')).trim(), 'done');
  delete process.env.OFFSITE_BACKUP_CMD;
  delete process.env.BACKUP_DIR;
});

test('backupNow writes one gzipped SQLite snapshot and leaves no raw or partial file behind', async () => {
  const { mkdtemp, readdir, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { gunzipSync } = await import('node:zlib');
  const { useTempDb } = await import('./testdb');
  useTempDb();
  const dir = await mkdtemp(path.join(tmpdir(), 'nv-backup-'));
  process.env.BACKUP_DIR = dir;
  const { backupNow } = await import('./backup');
  await backupNow({ force: true });
  await backupNow({ force: true }); // a second manual backup the same day replaces the first
  const files = await readdir(dir);
  assert.deepEqual(files, [backupName()]);
  assert.equal(gunzipSync(await readFile(path.join(dir, files[0]))).subarray(0, 15).toString(), 'SQLite format 3');
  delete process.env.BACKUP_DIR;
  await (await import('./hub')).db.$disconnect();
});
