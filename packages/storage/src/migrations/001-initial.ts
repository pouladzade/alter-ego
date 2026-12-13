import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Establishes the foundation schema: the `app_meta` key/value table used by
 * the operations layer to record installation-level state. The domain schema
 * (claims, documents, authority, workflows) arrives in later stages.
 */
export const initialMigration: Migration = {
  version: 1,
  name: 'initial',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
  },
};
