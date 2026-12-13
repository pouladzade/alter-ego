import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Hardens the Gmail connector schema.
 *
 * - `mail_connection.client_secret` holds an optional desktop OAuth client
 *   secret (Google issues none for PKCE-only desktop clients, but older web
 *   client ids may have one).
 * - `mail_dispatch.in_reply_to` records the RFC Message-ID being replied to so
 *   threaded replies preserve `In-Reply-To`/`References` and can be reconciled
 *   against the original thread.
 */
export const mailConnectorHardeningMigration: Migration = {
  version: 8,
  name: 'mail-connector-hardening',
  up: (db: DatabaseConnection) => {
    db.exec(`
      ALTER TABLE mail_connection ADD COLUMN client_secret TEXT;
      ALTER TABLE mail_dispatch ADD COLUMN in_reply_to TEXT;
    `);
  },
};
