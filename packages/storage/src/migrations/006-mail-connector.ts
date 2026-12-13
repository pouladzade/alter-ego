import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Stage "Gmail connector + LinkedIn job source" schema.
 *
 * `mail_connection` records a configuration-gated local OAuth desktop Gmail
 * connection. It stores only the user-provided OAuth client id and a reference
 * (`refresh_token_ref`) into the encrypted `secret` store — never a token.
 *
 * `secret` holds AES-256-GCM encrypted blobs (refresh tokens). The key is kept
 * owner-only (0600) outside the database by the API's secret-store key
 * provider; this table stores only nonce + ciphertext.
 *
 * `mail_import` stores owner-selected threads/messages with provenance (the
 * Gmail message/thread ids) and a link to the read grant that authorized the
 * import. Bodies are sanitized; the sanitized body hash is recorded.
 *
 * `mail_dispatch` is the Gmail send attempt ledger: because Gmail `send` has no
 * idempotency key, the stable RFC Message-ID is recorded *before* the API call
 * and unknown outcomes are reconciled by searching Sent via `rfc822msgid`.
 *
 * `job_source` records LinkedIn-assisted opportunities (user-pasted links or
 * LinkedIn job-alert emails imported from Gmail) with an honest attempted vs
 * confirmed submission distinction. No scraping/login/automation is performed.
 */
export const mailConnectorMigration: Migration = {
  version: 6,
  name: 'mail-connector',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE mail_connection (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        email TEXT,
        status TEXT NOT NULL CHECK (status IN (
          'not_configured','disconnected','authorizing','connected',
          'expired','revoked','error'
        )),
        scopes_granted TEXT NOT NULL DEFAULT '[]',
        refresh_token_ref TEXT,
        connected_at TEXT,
        revoked_at TEXT,
        revoked_reason TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE secret (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        label TEXT NOT NULL,
        nonce TEXT NOT NULL,
        ciphertext TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE mail_import (
        id TEXT PRIMARY KEY,
        connection_id TEXT NOT NULL REFERENCES mail_connection(id),
        gmail_message_id TEXT NOT NULL,
        gmail_thread_id TEXT NOT NULL,
        rfc822_message_id TEXT,
        subject TEXT NOT NULL,
        from_address TEXT NOT NULL,
        to_address TEXT,
        date TEXT,
        body TEXT NOT NULL,
        body_sha256 TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('thread','message','alert')),
        provenance TEXT NOT NULL,
        grant_id TEXT NOT NULL,
        imported_at TEXT NOT NULL,
        UNIQUE (connection_id, gmail_message_id)
      );
      CREATE INDEX mail_import_connection ON mail_import (connection_id, imported_at);

      CREATE TABLE mail_dispatch (
        id TEXT PRIMARY KEY,
        action_id TEXT NOT NULL,
        connection_id TEXT NOT NULL REFERENCES mail_connection(id),
        rfc822_message_id TEXT NOT NULL,
        gmail_thread_id TEXT,
        to_address TEXT NOT NULL,
        subject TEXT NOT NULL,
        sent_message_id TEXT,
        status TEXT NOT NULL CHECK (status IN ('attempting','sent','failed','unknown')),
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (action_id, rfc822_message_id)
      );
      CREATE INDEX mail_dispatch_action ON mail_dispatch (action_id, created_at);

      CREATE TABLE job_source (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('linkedin_link','linkedin_alert')),
        ref TEXT NOT NULL,
        title TEXT,
        role TEXT NOT NULL,
        case_id TEXT,
        status TEXT NOT NULL CHECK (status IN (
          'pending_review','preparing','prepared','handed_off',
          'submitted_by_owner','confirmed','abandoned'
        )),
        attempted_at TEXT,
        handed_off_at TEXT,
        confirmed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX job_source_status ON job_source (status, created_at);
    `);
  },
};
