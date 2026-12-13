import type { MailConnection, MailConnectionStatus } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface MailConnectionRow {
  id: string;
  client_id: string;
  client_secret: string | null;
  email: string | null;
  status: MailConnectionStatus;
  scopes_granted: string;
  refresh_token_ref: string | null;
  connected_at: string | null;
  revoked_at: string | null;
  revoked_reason: string | null;
  created_at: string;
  updated_at: string;
}

function toConnection(row: MailConnectionRow): MailConnection {
  return {
    id: row.id,
    clientId: row.client_id,
    clientSecret: row.client_secret,
    email: row.email,
    status: row.status,
    scopesGranted: JSON.parse(row.scopes_granted) as string[],
    refreshTokenRef: row.refresh_token_ref,
    connectedAt: row.connected_at,
    revokedAt: row.revoked_at,
    revokedReason: row.revoked_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * A configuration-gated local OAuth Gmail connection. Only the client id and a
 * `refresh_token_ref` are stored; the token itself lives encrypted in the
 * `secret` store and is never persisted in this row.
 */
export class MailConnectionRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(input: { clientId: string; clientSecret?: string }): MailConnection {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO mail_connection (id, client_id, client_secret, status, scopes_granted, created_at, updated_at)
         VALUES (?, ?, ?, 'disconnected', '[]', ?, ?)`,
      )
      .run(id, input.clientId, input.clientSecret ?? null, now, now);
    const created = this.getById(id);
    if (!created) {
      throw new Error('failed to create mail connection');
    }
    return created;
  }

  getById(id: string): MailConnection | null {
    const row = this.db.prepare('SELECT * FROM mail_connection WHERE id = ?').get(id) as
      MailConnectionRow | undefined;
    return row ? toConnection(row) : null;
  }

  list(): MailConnection[] {
    const rows = this.db
      .prepare('SELECT * FROM mail_connection ORDER BY created_at')
      .all() as MailConnectionRow[];
    return rows.map(toConnection);
  }

  setStatus(id: string, status: MailConnectionStatus): MailConnection | null {
    const existing = this.getById(id);
    if (!existing) {
      return null;
    }
    this.db
      .prepare('UPDATE mail_connection SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, new Date().toISOString(), id);
    return this.getById(id);
  }

  /** Marks the connection connected, recording the granted scopes + token ref. */
  setConnected(
    id: string,
    input: { email: string; scopesGranted: string[]; refreshTokenRef: string },
  ): MailConnection | null {
    const existing = this.getById(id);
    if (!existing) {
      return null;
    }
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE mail_connection SET email = ?, status = 'connected',
           scopes_granted = ?, refresh_token_ref = ?, connected_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(input.email, JSON.stringify(input.scopesGranted), input.refreshTokenRef, now, now, id);
    return this.getById(id);
  }

  /** Marks the connection revoked (owner action or token invalidation). */
  revoke(id: string, reason: string): MailConnection | null {
    const existing = this.getById(id);
    if (!existing) {
      return null;
    }
    this.db
      .prepare(
        `UPDATE mail_connection SET status = 'revoked', revoked_at = ?, revoked_reason = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(new Date().toISOString(), reason, new Date().toISOString(), id);
    return this.getById(id);
  }

  /** Clears the refresh-token reference (e.g. on revocation or error). */
  clearRefreshTokenRef(id: string): void {
    this.db
      .prepare('UPDATE mail_connection SET refresh_token_ref = NULL, updated_at = ? WHERE id = ?')
      .run(new Date().toISOString(), id);
  }
}
