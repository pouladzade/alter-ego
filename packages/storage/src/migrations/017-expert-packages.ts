import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * The files of experts the owner installed or wrote. Each row is one saved state
 * of one expert as a whole `.expert` file; the newest row is the one in use.
 * They live in the database so that every backup contains them.
 */
export const expertPackagesMigration: Migration = {
  version: 17,
  name: 'expert-packages',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE expert_package (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        expert_id TEXT NOT NULL REFERENCES expert (id),
        archive BLOB NOT NULL,
        saved_at TEXT NOT NULL
      );
      CREATE INDEX idx_expert_package_expert ON expert_package (expert_id, id);
    `);
  },
};
