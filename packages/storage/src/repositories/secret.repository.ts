import type { DatabaseConnection } from '../database';
import { newId } from '../id';

/** An encrypted secret blob (refresh token) held at rest in the database. */
export interface SecretRecord {
  id: string;
  kind: string;
  label: string;
  nonce: string;
  ciphertext: string;
  createdAt: string;
  updatedAt: string;
}

interface SecretRow {
  id: string;
  kind: string;
  label: string;
  nonce: string;
  ciphertext: string;
  created_at: string;
  updated_at: string;
}

function toSecret(row: SecretRow): SecretRecord {
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    nonce: row.nonce,
    ciphertext: row.ciphertext,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Stores only nonce + ciphertext for a secret; the encryption key lives outside
 * the database in an owner-only key provider. Never stores plaintext.
 */
export class SecretRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(input: { kind: string; label: string; nonce: string; ciphertext: string }): SecretRecord {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO secret (id, kind, label, nonce, ciphertext, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.kind, input.label, input.nonce, input.ciphertext, now, now);
    const created = this.getById(id);
    if (!created) {
      throw new Error('failed to create secret');
    }
    return created;
  }

  getById(id: string): SecretRecord | null {
    const row = this.db.prepare('SELECT * FROM secret WHERE id = ?').get(id) as
      SecretRow | undefined;
    return row ? toSecret(row) : null;
  }

  deleteById(id: string): void {
    this.db.prepare('DELETE FROM secret WHERE id = ?').run(id);
  }
}
