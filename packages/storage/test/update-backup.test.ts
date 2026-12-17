import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  allMigrations,
  migrateWithBackup,
  openDatabase,
  openMigratedDatabase,
  runMigrations,
  updateBackupDir,
} from '../src';
import type { Migration } from '../src';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-update-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const before = allMigrations.filter((m) => m.version <= 13);
const file = (): string => join(dir, 'alter-ego.sqlite');

/** A database as version 0.2.0 left it, with one recognizable value. */
function oldDatabase() {
  const db = openDatabase(file());
  runMigrations(db, before);
  db.prepare('UPDATE agent_settings SET daily_cap = 7').run();
  return db;
}

function failing(version: number): Migration {
  return {
    version,
    name: 'broken',
    up: () => {
      throw new Error('broken update');
    },
  };
}

describe('backup before a database update', () => {
  it('copies and checks the database first, and the copy can be put back', () => {
    const db = oldDatabase();
    const copy = migrateWithBackup(db, dir);
    db.close();
    expect(copy).toContain(`before-update-v13-to-v${allMigrations.length}-`);
    expect(statSync(copy ?? '').mode & 0o777).toBe(0o600);

    // Put the copy back the way the operations guide says, then start the app again.
    for (const suffix of ['', '-wal', '-shm']) rmSync(file() + suffix, { force: true });
    copyFileSync(copy ?? '', file());
    const restored = openDatabase(file());
    const version = restored.prepare('SELECT MAX(version) AS v FROM schema_migrations').get();
    expect(version).toEqual({ v: 13 });
    expect(restored.prepare('SELECT daily_cap AS c FROM agent_settings').get()).toEqual({ c: 7 });
    restored.close();
    openMigratedDatabase(dir).close();
  });

  it('makes no copy for a new database or when there is nothing to update', () => {
    openMigratedDatabase(dir).close();
    openMigratedDatabase(dir).close();
    expect(existsSync(updateBackupDir(dir))).toBe(false);
  });

  it('does not touch the database when no copy can be made', () => {
    const db = oldDatabase();
    writeFileSync(updateBackupDir(dir), 'a file where the folder should be');
    expect(() => migrateWithBackup(db, dir)).toThrow(/not updated, because no backup/);
    expect(db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get()).toEqual({ v: 13 });
    db.close();
  });

  it('keeps the copy when the update itself fails', () => {
    const db = oldDatabase();
    expect(() => migrateWithBackup(db, dir, [...before, failing(14)])).toThrow('broken update');
    expect(readdirSync(updateBackupDir(dir))).toHaveLength(1);
    db.close();
  });

  it('keeps the five newest copies and no other file is removed', () => {
    const db = oldDatabase();
    migrateWithBackup(db, dir);
    const folder = updateBackupDir(dir);
    for (const name of ['v8-to-v9', 'v9-to-v10', 'v10-to-v11', 'v11-to-v12', 'v12-to-v13']) {
      const day = name.split('-v')[1]?.padStart(2, '0');
      writeFileSync(join(folder, `before-update-${name}-2026-01-${day}T00-00-00-000Z.sqlite`), '');
    }
    writeFileSync(join(folder, 'mine.sqlite'), '');
    chmodSync(folder, 0o700);
    const extra: Migration = {
      version: allMigrations.length + 1,
      name: 'extra',
      up: () => undefined,
    };
    migrateWithBackup(db, dir, [...allMigrations, extra]);
    const left = readdirSync(folder).sort();
    expect(left).toContain('mine.sqlite');
    expect(left.filter((n) => n.startsWith('before-update-'))).toHaveLength(5);
    expect(left.some((n) => n.includes('v8-to-v9') || n.includes('v9-to-v10'))).toBe(false);
    expect(left.some((n) => n.includes(`to-v${extra.version}-`))).toBe(true);
    db.close();
  });
});

describe('carrying earlier applications into the ledger', () => {
  it('keeps successes, marks possibly sent ones as unclear and leaves the rest out', () => {
    const db = openDatabase(file());
    runMigrations(db, before);
    const task = db.prepare(
      `INSERT INTO agent_task (id, kind, status, payload, created_at, finished_at)
       VALUES (?, ?, ?, ?, '2026-12-16T08:00:00.000Z', '2026-12-16T09:00:00.000Z')`,
    );
    const job = (n: number): string =>
      JSON.stringify({ jobUrl: `https://www.linkedin.com/jobs/view/${n}/`, answers: {} });
    task.run('done', 'linkedin_apply', 'succeeded', job(1));
    task.run('early', 'linkedin_apply', 'failed', job(2));
    task.run('late', 'linkedin_apply', 'failed', job(3));
    task.run('read', 'gmail_read', 'succeeded', '{"query":"x","maxResults":1}');
    const event = db.prepare(
      `INSERT INTO agent_event (task_id, at, type, text, data) VALUES (?, '2026-12-16', 'tool', ?, ?)`,
    );
    event.run('early', 'playwright__browser_click', '{"element":"Next button","target":"e1"}');
    event.run(
      'late',
      'playwright__browser_click',
      '{"element":"Submit application","target":"e2"}',
    );

    migrateWithBackup(db, dir);
    expect(
      db
        .prepare('SELECT task_id, target, state, created_at FROM effect_ledger ORDER BY target')
        .all(),
    ).toEqual([
      {
        task_id: 'done',
        target: 'linkedin:job:1',
        state: 'confirmed',
        created_at: '2026-12-16T09:00:00.000Z',
      },
      {
        task_id: 'late',
        target: 'linkedin:job:3',
        state: 'unknown',
        created_at: '2026-12-16T09:00:00.000Z',
      },
    ]);
    // The task table was rebuilt on the way: every task is still there, and still referenced.
    expect(db.prepare('SELECT COUNT(*) AS n FROM agent_task').get()).toEqual({ n: 4 });
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(() =>
      db.prepare("UPDATE effect_ledger SET task_id = 'nobody' WHERE task_id = 'done'").run(),
    ).toThrow(/FOREIGN KEY/);
    db.close();
  });
});
