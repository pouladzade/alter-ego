import type { DatabaseConnection } from '../database';
import { newId } from '../id';
import type { VaultStore } from '../vault/vault-store';

const DEFAULT_GRACE_PERIOD_MS = 24 * 60 * 60 * 1000;

export interface RetentionOptions {
  /** Minimum time a file must be tombstoned before its blobs are reclaimed. */
  gracePeriodMs?: number;
  /** Override "now" for deterministic tests. */
  now?: Date;
}

export interface RetentionResult {
  deletedBlobs: number;
  candidateCount: number;
  skippedPinned: boolean;
}

interface ContentHashRow {
  content_hash: string;
}

/**
 * Returns the IDs of backup pins that have not yet been released. An active pin
 * means a backup may still be reading vault blobs, so retention must fail
 * closed and leave every blob in place regardless of how old the pin is.
 */
export function activeBackupPinIds(db: DatabaseConnection): string[] {
  const rows = db
    .prepare('SELECT id FROM backup_pin WHERE released_at IS NULL ORDER BY started_at')
    .all() as Array<{ id: string }>;
  return rows.map((row) => row.id);
}

/**
 * Releases every unreleased backup pin. This is the manual recovery path for a
 * pin that was left behind by a crashed or killed backup process: the operator
 * confirms no backup is still running, then calls this once so retention can
 * proceed again. It must never be invoked automatically while a backup could
 * still be in flight.
 */
export function releaseAbandonedBackupPins(db: DatabaseConnection): number {
  const result = db
    .prepare('UPDATE backup_pin SET released_at = ? WHERE released_at IS NULL')
    .run(new Date().toISOString());
  return result.changes;
}

/**
 * Retention cleanup for the private vault. Physically removes content-addressed
 * blobs that are referenced only by tombstoned files and whose grace period has
 * elapsed, but only when no backup is in flight: any unreleased backup pin
 * defers deletion, regardless of age, so a blob referenced by a long-running
 * backup snapshot cannot disappear between the SQLite snapshot and the vault
 * copy. Every removal is appended to `retention_event` for auditability
 * (recovery is by restore).
 *
 * Derived search indexes (FTS rows and passage embeddings) are already
 * invalidated/removed at tombstone time by `VaultRepository.tombstoneFile`; this
 * operation governs physical blob reclamation only.
 */
export function runRetention(
  db: DatabaseConnection,
  vaultStore: VaultStore,
  options: RetentionOptions = {},
): RetentionResult {
  const gracePeriodMs = options.gracePeriodMs ?? DEFAULT_GRACE_PERIOD_MS;
  const now = options.now ?? new Date();

  // Fail closed: any active (unreleased) pin blocks deletion. A pin has no
  // maximum age here, so an abandoned pin must be resolved explicitly via
  // `releaseAbandonedBackupPins` rather than silently timed out while a backup
  // could still be reading.
  const activePins = db
    .prepare('SELECT COUNT(*) AS n FROM backup_pin WHERE released_at IS NULL')
    .get() as { n: number };
  if (activePins.n > 0) {
    return { deletedBlobs: 0, candidateCount: 0, skippedPinned: true };
  }

  const tombstoneCutoff = new Date(now.getTime() - gracePeriodMs).toISOString();
  const candidates = db
    .prepare(
      `SELECT DISTINCT vfv.content_hash
       FROM vault_file_version vfv
       JOIN vault_file vf ON vf.id = vfv.vault_file_id
       WHERE vf.deleted_at IS NOT NULL
         AND vf.deleted_at <= ?
         AND vfv.content_hash NOT IN (
           SELECT vfv2.content_hash
           FROM vault_file_version vfv2
           JOIN vault_file vf2 ON vf2.id = vfv2.vault_file_id
           WHERE vf2.deleted_at IS NULL
         )`,
    )
    .all(tombstoneCutoff) as ContentHashRow[];

  let deletedBlobs = 0;
  for (const row of candidates) {
    vaultStore.deleteBlob(row.content_hash);
    db.prepare(
      'INSERT INTO retention_event (id, content_hash, reason, occurred_at) VALUES (?, ?, ?, ?)',
    ).run(newId(), row.content_hash, 'retention', now.toISOString());
    deletedBlobs += 1;
  }

  return { deletedBlobs, candidateCount: candidates.length, skippedPinned: false };
}
