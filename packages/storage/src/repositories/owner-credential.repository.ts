import type { DatabaseConnection } from '../database';

export interface OwnerCredentialRecord {
  id: string;
  credentialHash: string;
  salt: string;
  createdAt: string;
  updatedAt: string;
}

const OWNER_ID = 'owner';

/**
 * The single owner authentication credential. Exactly one row may exist; it is
 * created during first-launch setup and never exposed back through the API.
 */
export class OwnerCredentialRepository {
  constructor(private readonly db: DatabaseConnection) {}

  get(): OwnerCredentialRecord | null {
    const row = this.db.prepare('SELECT * FROM owner_credential WHERE id = ?').get(OWNER_ID) as
      | {
          id: string;
          credential_hash: string;
          salt: string;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      credentialHash: row.credential_hash,
      salt: row.salt,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /** Creates the credential. Fails if one already exists (setup is first-launch only). */
  create(credentialHash: string, salt: string): OwnerCredentialRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO owner_credential (id, credential_hash, salt, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(OWNER_ID, credentialHash, salt, now, now);
    const created = this.get();
    if (!created) {
      throw new Error('failed to create owner credential');
    }
    return created;
  }

  /**
   * Atomically creates the credential only when none exists yet. Returns `null`
   * when a credential is already present, so racing setup requests cannot both
   * succeed and a fresh installation cannot be taken over.
   */
  createIfAbsent(credentialHash: string, salt: string): OwnerCredentialRecord | null {
    const now = new Date().toISOString();
    const info = this.db
      .prepare(
        `INSERT INTO owner_credential (id, credential_hash, salt, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
      )
      .run(OWNER_ID, credentialHash, salt, now, now);
    if (info.changes === 0) {
      return null;
    }
    const created = this.get();
    if (!created) {
      throw new Error('failed to create owner credential');
    }
    return created;
  }
}
