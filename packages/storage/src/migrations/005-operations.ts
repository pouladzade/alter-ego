import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Stage 5 "Operations" schema: state needed for consistent backup/restore and
 * retention.
 *
 * `backup_pin` records an in-flight backup. The retention cleanup refuses to
 * physically delete vault blobs while any pin is active, so a blob referenced
 * by the database snapshot cannot disappear between the SQLite snapshot and the
 * vault file copy. This is the "active version pinning" consistency guarantee
 * documented in docs/11-installation-operations.md.
 *
 * `retention_event` is an append-only audit trail of physical blob removals so
 * retention is observable and reversible-by-restore, matching the audit
 * conventions in docs/06-security-authority.md.
 */
export const operationsMigration: Migration = {
  version: 5,
  name: 'operations',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE backup_pin (
        id TEXT PRIMARY KEY,
        started_at TEXT NOT NULL,
        released_at TEXT
      );

      CREATE TABLE retention_event (
        id TEXT PRIMARY KEY,
        content_hash TEXT NOT NULL,
        reason TEXT NOT NULL,
        occurred_at TEXT NOT NULL
      );
      CREATE INDEX retention_event_hash ON retention_event (content_hash);
    `);
  },
};
