import type { DatabaseConnection } from '../database';
import { newId } from '../id';

/** One sealed vault secret row: names are readable, values are sealed by the caller. */
export interface VaultSecretRecord {
  id: string;
  name: string;
  site: string | null;
  nonce: string;
  ciphertext: string;
  createdAt: string;
  updatedAt: string;
}

interface VaultSecretRow {
  id: string;
  name: string;
  site: string | null;
  nonce: string;
  ciphertext: string;
  created_at: string;
  updated_at: string;
}

function toRecord(row: VaultSecretRow): VaultSecretRecord {
  return {
    id: row.id,
    name: row.name,
    site: row.site,
    nonce: row.nonce,
    ciphertext: row.ciphertext,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Stores only what it is given: a name, an optional site, and the sealed
 * nonce + ciphertext for a password or secret. It never sees a vault key or a
 * plaintext value, so nothing readable is written to the database by this
 * repository.
 */
export class SecretsRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Every secret, ordered by name (case-insensitive) then by id. */
  list(): VaultSecretRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM vault_secret ORDER BY name COLLATE NOCASE ASC, id ASC')
      .all() as VaultSecretRow[];
    return rows.map(toRecord);
  }

  get(id: string): VaultSecretRecord | null {
    const row = this.db.prepare('SELECT * FROM vault_secret WHERE id = ?').get(id) as
      VaultSecretRow | undefined;
    return row ? toRecord(row) : null;
  }

  create(input: {
    id?: string;
    name: string;
    site: string | null;
    nonce: string;
    ciphertext: string;
  }): VaultSecretRecord {
    const id = input.id ?? newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO vault_secret (id, name, site, nonce, ciphertext, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.name, input.site, input.nonce, input.ciphertext, now, now);
    const created = this.get(id);
    if (!created) {
      throw new Error('failed to create vault secret');
    }
    return created;
  }

  update(
    id: string,
    input: { name: string; site: string | null; nonce: string; ciphertext: string },
  ): VaultSecretRecord | null {
    if (!this.get(id)) {
      return null;
    }
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE vault_secret
         SET name = ?, site = ?, nonce = ?, ciphertext = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(input.name, input.site, input.nonce, input.ciphertext, now, id);
    return this.get(id);
  }

  delete(id: string): boolean {
    const info = this.db.prepare('DELETE FROM vault_secret WHERE id = ?').run(id);
    return info.changes > 0;
  }
}
