import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  VaultRepository,
  VaultStore,
  runRetention,
  activeBackupPinIds,
  releaseAbandonedBackupPins,
} from '../src';
import type { DatabaseConnection } from '../src';

function blobPath(dataDir: string, hash: string): string {
  return join(dataDir, 'vault', 'blobs', hash.slice(0, 2), hash);
}

describe('retention and deletion propagation', () => {
  it('defers physical blob removal during the grace period, then reclaims it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'alter-ego-retention-'));
    try {
      const db = openDatabase(join(dir, 'alter-ego.sqlite'));
      runMigrations(db, allMigrations);
      const store = new VaultStore(join(dir, 'vault'));
      const vaultRepo = new VaultRepository(db);

      const file = vaultRepo.createVaultFile('doc.txt');
      const buffer = Buffer.from('retention candidate', 'utf8');
      const { contentHash } = await store.storeBuffer(buffer);
      vaultRepo.addVersion(file.id, {
        contentHash,
        mimeType: 'text/plain',
        sizeBytes: buffer.length,
        origin: 'uploaded',
      });

      vaultRepo.tombstoneFile(file.id);
      expect(existsSync(blobPath(dir, contentHash))).toBe(true);

      // Within the grace period: nothing is reclaimed.
      const fresh = runRetention(db, store, {
        now: new Date(),
        gracePeriodMs: 24 * 60 * 60 * 1000,
      });
      expect(fresh.deletedBlobs).toBe(0);
      expect(existsSync(blobPath(dir, contentHash))).toBe(true);

      // Force the tombstone into the past and advance past the grace period.
      db.prepare('UPDATE vault_file SET deleted_at = ? WHERE id = ?').run(
        '2000-01-01T00:00:00.000Z',
        file.id,
      );
      const reclaimed = runRetention(db, store, {
        now: new Date('2000-01-02T00:00:00.000Z'),
        gracePeriodMs: 24 * 60 * 60 * 1000,
      });
      expect(reclaimed.deletedBlobs).toBe(1);
      expect(existsSync(blobPath(dir, contentHash))).toBe(false);

      const events = db.prepare('SELECT COUNT(*) AS n FROM retention_event').get() as { n: number };
      expect(events.n).toBe(1);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips physical removal while a backup pin is active', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'alter-ego-retention-'));
    try {
      const db = openDatabase(join(dir, 'alter-ego.sqlite'));
      runMigrations(db, allMigrations);
      const store = new VaultStore(join(dir, 'vault'));
      const vaultRepo = new VaultRepository(db);

      const file = vaultRepo.createVaultFile('doc.txt');
      const buffer = Buffer.from('pinned blob', 'utf8');
      const { contentHash } = await store.storeBuffer(buffer);
      vaultRepo.addVersion(file.id, {
        contentHash,
        mimeType: 'text/plain',
        sizeBytes: buffer.length,
        origin: 'uploaded',
      });
      vaultRepo.tombstoneFile(file.id);
      db.prepare('UPDATE vault_file SET deleted_at = ? WHERE id = ?').run(
        '2000-01-01T00:00:00.000Z',
        file.id,
      );

      db.prepare('INSERT INTO backup_pin (id, started_at) VALUES (?, ?)').run(
        'pin-1',
        new Date('2000-01-02T00:00:00.000Z').toISOString(),
      );

      const result = runRetention(db, store, {
        now: new Date('2000-01-02T00:00:00.000Z'),
        gracePeriodMs: 24 * 60 * 60 * 1000,
      });
      expect(result.skippedPinned).toBe(true);
      expect(result.deletedBlobs).toBe(0);
      expect(existsSync(blobPath(dir, contentHash))).toBe(true);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('invalidates passage embeddings when a file is tombstoned', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alter-ego-retention-'));
    try {
      const db: DatabaseConnection = openDatabase(join(dir, 'alter-ego.sqlite'));
      runMigrations(db, allMigrations);
      const vaultRepo = new VaultRepository(db);

      const file = vaultRepo.createVaultFile('doc.txt');
      const version = vaultRepo.addVersion(file.id, {
        contentHash: 'a'.repeat(64),
        mimeType: 'text/plain',
        sizeBytes: 1,
        origin: 'uploaded',
      });
      const documentId = vaultRepo.createDocument(version.id, 'text/plain');
      const passage = vaultRepo.addPassage({
        documentId,
        vaultFileVersionId: version.id,
        pageNo: 1,
        startOffset: 0,
        endOffset: 1,
        text: 'x',
        textHash: 'b'.repeat(64),
      });
      db.prepare(
        'INSERT INTO passage_embedding (id, passage_id, embedder_ref, model_version) VALUES (?, ?, ?, ?)',
      ).run('emb-1', passage.id, 'test', 'v1');

      vaultRepo.tombstoneFile(file.id);

      const row = db
        .prepare('SELECT invalidated_at FROM passage_embedding WHERE id = ?')
        .get('emb-1') as { invalidated_at: string | null };
      expect(row.invalidated_at).not.toBeNull();
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails closed for an old (stale) active pin instead of timing it out', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'alter-ego-retention-'));
    try {
      const db = openDatabase(join(dir, 'alter-ego.sqlite'));
      runMigrations(db, allMigrations);
      const store = new VaultStore(join(dir, 'vault'));
      const vaultRepo = new VaultRepository(db);

      const file = vaultRepo.createVaultFile('doc.txt');
      const buffer = Buffer.from('long-lived blob', 'utf8');
      const { contentHash } = await store.storeBuffer(buffer);
      vaultRepo.addVersion(file.id, {
        contentHash,
        mimeType: 'text/plain',
        sizeBytes: buffer.length,
        origin: 'uploaded',
      });
      vaultRepo.tombstoneFile(file.id);
      db.prepare('UPDATE vault_file SET deleted_at = ? WHERE id = ?').run(
        '2000-01-01T00:00:00.000Z',
        file.id,
      );

      // A pin that is far older than any reasonable backup duration must still
      // block deletion (fail closed), not be ignored as "stale".
      db.prepare('INSERT INTO backup_pin (id, started_at) VALUES (?, ?)').run(
        'pin-old',
        '1999-01-01T00:00:00.000Z',
      );

      const result = runRetention(db, store, {
        now: new Date('2000-01-02T00:00:00.000Z'),
        gracePeriodMs: 24 * 60 * 60 * 1000,
      });
      expect(result.skippedPinned).toBe(true);
      expect(result.deletedBlobs).toBe(0);
      expect(existsSync(blobPath(dir, contentHash))).toBe(true);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('recovers abandoned pins only via explicit release', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'alter-ego-retention-'));
    try {
      const db = openDatabase(join(dir, 'alter-ego.sqlite'));
      runMigrations(db, allMigrations);
      const store = new VaultStore(join(dir, 'vault'));
      const vaultRepo = new VaultRepository(db);

      const file = vaultRepo.createVaultFile('doc.txt');
      const buffer = Buffer.from('reclaim after release', 'utf8');
      const { contentHash } = await store.storeBuffer(buffer);
      vaultRepo.addVersion(file.id, {
        contentHash,
        mimeType: 'text/plain',
        sizeBytes: buffer.length,
        origin: 'uploaded',
      });
      vaultRepo.tombstoneFile(file.id);
      db.prepare('UPDATE vault_file SET deleted_at = ? WHERE id = ?').run(
        '2000-01-01T00:00:00.000Z',
        file.id,
      );
      db.prepare('INSERT INTO backup_pin (id, started_at) VALUES (?, ?)').run(
        'pin-abandoned',
        '2000-01-01T00:00:00.000Z',
      );

      expect(activeBackupPinIds(db)).toEqual(['pin-abandoned']);

      const released = releaseAbandonedBackupPins(db);
      expect(released).toBe(1);
      expect(activeBackupPinIds(db)).toEqual([]);

      const result = runRetention(db, store, {
        now: new Date('2000-01-02T00:00:00.000Z'),
        gracePeriodMs: 24 * 60 * 60 * 1000,
      });
      expect(result.skippedPinned).toBe(false);
      expect(result.deletedBlobs).toBe(1);
      expect(existsSync(blobPath(dir, contentHash))).toBe(false);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
