import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Passwords and secrets: the only things the app encrypts (owner decision
 * 2026-12-18). Each value is sealed with AES-256-GCM and a fresh nonce, bound
 * to its row, and stored here as nonce + ciphertext. Names stay readable so the
 * clone can find a secret; values never appear in this table in the clear.
 *
 * The older `secret` table (mail connector refresh tokens) is left alone.
 */
export const secretsMigration: Migration = {
  version: 21,
  name: 'secrets',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE vault_secret (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        site TEXT,
        nonce TEXT NOT NULL,
        ciphertext TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_vault_secret_name ON vault_secret (name);
    `);
  },
};
