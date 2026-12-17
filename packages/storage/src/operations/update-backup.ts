import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseConnection } from '../database';
import { openDatabase, openDatabaseReadonly } from '../database';
import type { Migration } from '../migrate';
import { runMigrations } from '../migrate';
import { allMigrations } from '../migrations';

/** How many automatic backups are kept; older ones are removed. */
const KEEP = 5;
const NAME = /^before-update-v\d+-to-v\d+-([\dTZ-]+)\.sqlite$/;

export function updateBackupDir(dataDir: string): string {
  return join(dataDir, 'update-backups');
}

function appliedVersions(db: DatabaseConnection): number[] {
  const table = db
    .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'`)
    .get();
  if (table === undefined) {
    return [];
  }
  const rows = db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[];
  return rows.map((r) => r.version);
}

function check(path: string, applied: number): void {
  const copy = openDatabaseReadonly(path);
  try {
    const result = copy.pragma('integrity_check', { simple: true });
    if (result !== 'ok' || appliedVersions(copy).length !== applied) {
      throw new Error('the copy does not match the database');
    }
  } finally {
    copy.close();
  }
}

/**
 * Applies pending migrations after copying the database and checking the copy.
 * If no good copy can be made, nothing is changed and this throws. A new, empty
 * database needs no copy. Returns the path of the copy, if one was made.
 */
export function migrateWithBackup(
  db: DatabaseConnection,
  dataDir: string,
  migrations: Migration[] = allMigrations,
): string | null {
  const applied = appliedVersions(db);
  const pending = migrations.filter((m) => !applied.includes(m.version)).map((m) => m.version);
  if (pending.length === 0 || applied.length === 0) {
    runMigrations(db, migrations);
    return null;
  }

  const dir = updateBackupDir(dataDir);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const path = join(
    dir,
    `before-update-v${Math.max(...applied)}-to-v${Math.max(...pending)}-${stamp}.sqlite`,
  );
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    db.prepare('VACUUM INTO ?').run(path);
    chmodSync(path, 0o600);
    check(path, applied.length);
  } catch (error) {
    if (existsSync(path)) {
      rmSync(path);
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `The database was not updated, because no backup could be made first: ${reason}`,
      { cause: error },
    );
  }

  runMigrations(db, migrations);
  const madeAt = (name: string): string => NAME.exec(name)?.[1] ?? '';
  const old = readdirSync(dir)
    .filter((name) => NAME.test(name))
    .sort((a, b) => madeAt(a).localeCompare(madeAt(b)));
  for (const name of old.slice(0, Math.max(0, old.length - KEEP))) {
    rmSync(join(dir, name));
  }
  return path;
}

/** Opens the application database and brings it up to date, with a backup first. */
export function openMigratedDatabase(dataDir: string): DatabaseConnection {
  const db = openDatabase(join(dataDir, 'alter-ego.sqlite'));
  try {
    migrateWithBackup(db, dataDir);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
