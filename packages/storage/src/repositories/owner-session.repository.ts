import type { DatabaseConnection } from '../database';
import { newId } from '../id';

export interface OwnerSessionRecord {
  id: string;
  tokenHash: string;
  csrfTokenHash: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

/**
 * Authenticated local UI sessions. The raw session token and CSRF token are
 * never stored; only their SHA-256 hashes are persisted, so a database read
 * cannot replay a session or forge a CSRF token.
 */
export class OwnerSessionRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(tokenHash: string, csrfTokenHash: string, expiresAt: string): OwnerSessionRecord {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO owner_session (id, token_hash, csrf_token_hash, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, tokenHash, csrfTokenHash, now, expiresAt);
    const row = this.db.prepare('SELECT * FROM owner_session WHERE id = ?').get(id) as
      | {
          id: string;
          token_hash: string;
          csrf_token_hash: string;
          created_at: string;
          expires_at: string;
          revoked_at: string | null;
        }
      | undefined;
    if (!row) {
      throw new Error('failed to create owner session');
    }
    return this.toRecord(row);
  }

  findByTokenHash(tokenHash: string): OwnerSessionRecord | null {
    const row = this.db
      .prepare('SELECT * FROM owner_session WHERE token_hash = ?')
      .get(tokenHash) as
      | {
          id: string;
          token_hash: string;
          csrf_token_hash: string;
          created_at: string;
          expires_at: string;
          revoked_at: string | null;
        }
      | undefined;
    return row ? this.toRecord(row) : null;
  }

  revoke(id: string): void {
    this.db
      .prepare('UPDATE owner_session SET revoked_at = ? WHERE id = ?')
      .run(new Date().toISOString(), id);
  }

  /** Moves the end of a session that lasts until the owner signs out. */
  extend(id: string, expiresAt: string): void {
    this.db.prepare('UPDATE owner_session SET expires_at = ? WHERE id = ?').run(expiresAt, id);
  }

  /** Rotates the CSRF hash on an existing session row. */
  updateCsrfTokenHash(id: string, csrfTokenHash: string): void {
    this.db
      .prepare('UPDATE owner_session SET csrf_token_hash = ? WHERE id = ?')
      .run(csrfTokenHash, id);
  }

  /** Removes expired sessions so the table cannot grow without bound. */
  deleteExpired(now: string): number {
    const info = this.db.prepare('DELETE FROM owner_session WHERE expires_at <= ?').run(now);
    return info.changes;
  }

  private toRecord(row: {
    id: string;
    token_hash: string;
    csrf_token_hash: string;
    created_at: string;
    expires_at: string;
    revoked_at: string | null;
  }): OwnerSessionRecord {
    return {
      id: row.id,
      tokenHash: row.token_hash,
      csrfTokenHash: row.csrf_token_hash,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
    };
  }
}
