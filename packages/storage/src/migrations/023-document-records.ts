import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * One record per uploaded document: what type it is, which group it belongs
 * to, its dates, its type-specific fields, and whether the owner has confirmed
 * it. Documents are not encrypted (owner decision 2026-12-18): only passwords
 * and secrets are, so the fields stay readable and are checked against the
 * type when written.
 *
 * Rollback story: restore a backup (migrations are forward-only).
 */
export const documentRecordsMigration: Migration = {
  version: 23,
  name: 'document-records',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE document_record (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL REFERENCES document(id),
        doc_type TEXT NOT NULL,
        group_name TEXT NOT NULL,
        title TEXT,
        issuer TEXT,
        issued TEXT,
        valid_until TEXT,
        period TEXT,
        fields TEXT NOT NULL DEFAULT '{}',
        review TEXT NOT NULL CHECK (review IN ('proposed','confirmed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (document_id)
      );
    `);
  },
};
