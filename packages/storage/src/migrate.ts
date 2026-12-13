import type { DatabaseConnection } from './database';

/** A forward-only schema migration. `up` runs inside a transaction. */
export interface Migration {
  version: number;
  name: string;
  up: (db: DatabaseConnection) => void;
}

/**
 * Applies pending migrations in version order, recording each in the
 * `schema_migrations` table. Each migration runs inside its own transaction,
 * so a failure rolls back that migration and leaves the schema untouched.
 * Returns the number of migrations applied in this call.
 */
export function runMigrations(db: DatabaseConnection, migrations: Migration[]): number {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all() as Array<{
    version: number;
  }>;
  const applied = new Set(appliedRows.map((row) => row.version));

  const insert = db.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
  );

  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  let appliedCount = 0;

  for (const migration of sorted) {
    if (applied.has(migration.version)) {
      continue;
    }
    const run = db.transaction(() => {
      migration.up(db);
      insert.run(migration.version, migration.name, new Date().toISOString());
    });
    run();
    appliedCount += 1;
  }

  return appliedCount;
}
