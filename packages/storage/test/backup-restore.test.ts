import { describe, it, expect } from 'vitest';
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  existsSync,
  readFileSync,
  writeFileSync,
  readdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  VaultRepository,
  VaultStore,
  SearchRepository,
  createBackup,
  restoreBackup,
  verifyBackup,
  runRetention,
  activeBackupPinIds,
  acquireLifecycleLock,
} from '../src';
import type { DatabaseConnection } from '../src';

interface TempDirs {
  dataDir: string;
  outputDir: string;
  restoreDir: string;
}

function makeDirs(): TempDirs {
  const base = mkdtempSync(join(tmpdir(), 'alter-ego-backup-'));
  const dataDir = join(base, 'data');
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  return {
    dataDir,
    outputDir: join(base, 'backup'),
    restoreDir: join(base, 'restore'),
  };
}

async function ingest(
  db: DatabaseConnection,
  store: VaultStore,
  relativePath: string,
  text: string,
): Promise<string> {
  const vaultRepo = new VaultRepository(db);
  const file = vaultRepo.createVaultFile(relativePath);
  const buffer = Buffer.from(text, 'utf8');
  const { contentHash, sizeBytes } = await store.storeBuffer(buffer);
  const version = vaultRepo.addVersion(file.id, {
    contentHash,
    mimeType: 'text/plain',
    sizeBytes,
    origin: 'uploaded',
  });
  const documentId = vaultRepo.createDocument(version.id, 'text/plain');
  vaultRepo.addPage(documentId, 1, contentHash);
  vaultRepo.addPassage({
    documentId,
    vaultFileVersionId: version.id,
    pageNo: 1,
    startOffset: 0,
    endOffset: text.length,
    text,
    textHash: contentHash,
  });
  return file.id;
}

describe('backup and restore (synthetic exercise)', () => {
  it('backs up and restores the database and vault as one consistent unit', async () => {
    const dirs = makeDirs();
    try {
      const db = openDatabase(join(dirs.dataDir, 'alter-ego.sqlite'));
      runMigrations(db, allMigrations);
      const store = new VaultStore(join(dirs.dataDir, 'vault'));
      await ingest(
        db,
        store,
        'docs/resume.txt',
        'Experienced engineer with TypeScript and SQLite.',
      );
      await ingest(db, store, 'docs/notes.md', 'The word zephyr appears exactly once here.');
      db.close();

      const backup = await createBackup({ dataDir: dirs.dataDir, outputDir: dirs.outputDir });
      expect(backup.encrypted).toBe(false);
      expect(backup.vaultFileCount).toBe(2);
      expect(existsSync(join(dirs.outputDir, 'manifest.json'))).toBe(true);

      restoreBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir });

      const restored = openDatabase(join(dirs.restoreDir, 'alter-ego.sqlite'));
      runMigrations(restored, allMigrations);
      const search = new SearchRepository(restored);
      expect(search.search('TypeScript')).toHaveLength(1);
      expect(search.search('zephyr')).toHaveLength(1);

      const files = new VaultRepository(restored).listFiles();
      expect(files.map((f) => f.relativePath)).toEqual(['docs/notes.md', 'docs/resume.txt']);
      restored.close();

      const vaultDir = join(dirs.restoreDir, 'vault', 'blobs');
      expect(existsSync(vaultDir)).toBe(true);
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });

  it('round-trips an encrypted backup and rejects a wrong passphrase', async () => {
    const dirs = makeDirs();
    try {
      const db = openDatabase(join(dirs.dataDir, 'alter-ego.sqlite'));
      runMigrations(db, allMigrations);
      const store = new VaultStore(join(dirs.dataDir, 'vault'));
      await ingest(db, store, 'secret.txt', 'confidential content');
      db.close();

      const backup = await createBackup({
        dataDir: dirs.dataDir,
        outputDir: dirs.outputDir,
        passphrase: 'correct horse battery staple',
      });
      expect(backup.encrypted).toBe(true);

      const stored = readFileSync(join(dirs.outputDir, 'database.sqlite'));
      expect(stored.toString('latin1').startsWith('SQLite format')).toBe(false);

      expect(() => restoreBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir })).toThrow(
        /passphrase/,
      );

      expect(() =>
        restoreBackup({
          backupDir: dirs.outputDir,
          dataDir: dirs.restoreDir,
          passphrase: 'wrong passphrase',
        }),
      ).toThrow();

      restoreBackup({
        backupDir: dirs.outputDir,
        dataDir: dirs.restoreDir,
        passphrase: 'correct horse battery staple',
      });

      const restored = openDatabase(join(dirs.restoreDir, 'alter-ego.sqlite'));
      runMigrations(restored, allMigrations);
      expect(new SearchRepository(restored).search('confidential')).toHaveLength(1);
      restored.close();
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });

  it('rejects a backup whose vault blob was tampered with', async () => {
    const dirs = makeDirs();
    try {
      const db = openDatabase(join(dirs.dataDir, 'alter-ego.sqlite'));
      runMigrations(db, allMigrations);
      const store = new VaultStore(join(dirs.dataDir, 'vault'));
      await ingest(db, store, 'doc.txt', 'tamper me');
      db.close();

      await createBackup({ dataDir: dirs.dataDir, outputDir: dirs.outputDir });

      const manifest = JSON.parse(readFileSync(join(dirs.outputDir, 'manifest.json'), 'utf8')) as {
        vault: Array<{ path: string }>;
      };
      const blobPath = join(dirs.outputDir, manifest.vault[0]?.path ?? '');
      const data = readFileSync(blobPath);
      data[0] = data[0] === 65 ? 66 : 65;
      writeFileSync(blobPath, data);

      expect(() => verifyBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir })).toThrow(
        /hash check/,
      );
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });

  it('rejects a backup with a database referencing a missing vault blob', async () => {
    const dirs = makeDirs();
    try {
      const db = openDatabase(join(dirs.dataDir, 'alter-ego.sqlite'));
      runMigrations(db, allMigrations);
      const store = new VaultStore(join(dirs.dataDir, 'vault'));
      await ingest(db, store, 'one.txt', 'first');
      await ingest(db, store, 'two.txt', 'second');
      db.close();

      await createBackup({ dataDir: dirs.dataDir, outputDir: dirs.outputDir });

      // Remove one vault entry from both the manifest and the filesystem while
      // leaving the database snapshot referencing it (a mismatched pair).
      const manifestPath = join(dirs.outputDir, 'manifest.json');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
        vault: Array<{ path: string }>;
      };
      const removed = manifest.vault.splice(0, 1)[0];
      rmSync(join(dirs.outputDir, removed?.path ?? ''), { force: true });
      writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

      expect(() => verifyBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir })).toThrow(
        /inconsistent/,
      );
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });
});

describe('restore and retention integration', () => {
  it('restores a snapshot free of its own backup pin and retention then reclaims without manual release', async () => {
    const dirs = makeDirs();
    try {
      const db = openDatabase(join(dirs.dataDir, 'alter-ego.sqlite'));
      runMigrations(db, allMigrations);
      const store = new VaultStore(join(dirs.dataDir, 'vault'));
      await ingest(
        db,
        store,
        'docs/resume.txt',
        'Experienced engineer with TypeScript and SQLite.',
      );
      db.close();

      await createBackup({ dataDir: dirs.dataDir, outputDir: dirs.outputDir });
      restoreBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir });

      const restored = openDatabase(join(dirs.restoreDir, 'alter-ego.sqlite'));
      runMigrations(restored, allMigrations);
      try {
        // The SQLite snapshot is taken after the backup pin is inserted, so it
        // would carry that pin unreleased unless the backup strips its own pin
        // before hashing/publishing. A stale unreleased pin here makes retention
        // fail closed forever until a manual release-pins step.
        expect(activeBackupPinIds(restored)).toEqual([]);

        // Tombstone the restored file and age it past the grace period, then
        // confirm retention physically reclaims its blob with no manual recovery.
        const restoredRepo = new VaultRepository(restored);
        const file = restoredRepo.listFiles()[0];
        expect(file).toBeDefined();
        if (!file) {
          throw new Error('expected a restored vault file');
        }
        restoredRepo.tombstoneFile(file.id);
        restored
          .prepare('UPDATE vault_file SET deleted_at = ? WHERE id = ?')
          .run('2000-01-01T00:00:00.000Z', file.id);

        const hash = (
          restored
            .prepare('SELECT content_hash FROM vault_file_version WHERE vault_file_id = ?')
            .get(file.id) as { content_hash: string }
        ).content_hash;

        const restoredStore = new VaultStore(join(dirs.restoreDir, 'vault'));
        const result = runRetention(restored, restoredStore, {
          now: new Date('2000-01-02T00:00:00.000Z'),
          gracePeriodMs: 24 * 60 * 60 * 1000,
        });
        expect(result.skippedPinned).toBe(false);
        expect(result.deletedBlobs).toBe(1);
        expect(existsSync(join(dirs.restoreDir, 'vault', 'blobs', hash.slice(0, 2), hash))).toBe(
          false,
        );
      } finally {
        restored.close();
      }
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });
});

describe('backup path safety (reviewer fixes)', () => {
  function seedEmptyDatabase(dataDir: string): void {
    const db = openDatabase(join(dataDir, 'alter-ego.sqlite'));
    runMigrations(db, allMigrations);
    db.close();
  }

  it('rejects a missing source database instead of creating an empty one', async () => {
    const base = mkdtempSync(join(tmpdir(), 'alter-ego-nodb-'));
    const dataDir = join(base, 'data');
    const outputDir = join(base, 'backup');
    try {
      await expect(createBackup({ dataDir, outputDir })).rejects.toThrow(
        /source database not found/,
      );
      expect(existsSync(join(dataDir, 'alter-ego.sqlite'))).toBe(false);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('refuses an existing output directory and does not delete its contents', async () => {
    const dirs = makeDirs();
    try {
      seedEmptyDatabase(dirs.dataDir);
      mkdirSync(dirs.outputDir, { recursive: true });
      const sentinel = join(dirs.outputDir, 'keep.txt');
      writeFileSync(sentinel, 'do not delete');

      await expect(
        createBackup({ dataDir: dirs.dataDir, outputDir: dirs.outputDir }),
      ).rejects.toThrow(/already exists/);
      expect(existsSync(sentinel)).toBe(true);
      expect(readFileSync(sentinel, 'utf8')).toBe('do not delete');
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });

  it('rejects an output directory nested inside the data directory', async () => {
    const dirs = makeDirs();
    try {
      seedEmptyDatabase(dirs.dataDir);
      const nested = join(dirs.dataDir, 'backups', 'out');
      await expect(createBackup({ dataDir: dirs.dataDir, outputDir: nested })).rejects.toThrow(
        /nested inside the data directory/,
      );
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });

  it('rejects a data directory nested inside the output directory', async () => {
    const base = mkdtempSync(join(tmpdir(), 'alter-ego-nest-'));
    try {
      const outputDir = join(base, 'out');
      const dataDir = join(outputDir, 'data');
      mkdirSync(dataDir, { recursive: true });
      seedEmptyDatabase(dataDir);
      await expect(createBackup({ dataDir, outputDir })).rejects.toThrow(
        /nested inside the output directory/,
      );
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('publishes the backup beside the destination and leaves no staging directory', async () => {
    const dirs = makeDirs();
    try {
      seedEmptyDatabase(dirs.dataDir);
      await createBackup({ dataDir: dirs.dataDir, outputDir: dirs.outputDir });
      expect(existsSync(join(dirs.outputDir, 'manifest.json'))).toBe(true);
      expect(existsSync(join(dirs.outputDir, 'database.sqlite'))).toBe(true);
      const parent = join(dirs.outputDir, '..');
      const leftovers = readdirSync(parent).filter((name) => name.startsWith('.alter-ego-backup-'));
      expect(leftovers).toEqual([]);
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });

  it('always releases the backup pin even when the backup fails', async () => {
    const dirs = makeDirs();
    try {
      const db = openDatabase(join(dirs.dataDir, 'alter-ego.sqlite'));
      runMigrations(db, allMigrations);
      const store = new VaultStore(join(dirs.dataDir, 'vault'));
      await ingest(db, store, 'gone.txt', 'will be deleted before backup');
      const hash = (
        db.prepare('SELECT content_hash FROM vault_file_version').get() as {
          content_hash: string;
        }
      ).content_hash;
      db.close();

      rmSync(join(dirs.dataDir, 'vault', 'blobs', hash.slice(0, 2), hash), { force: true });

      await expect(
        createBackup({ dataDir: dirs.dataDir, outputDir: dirs.outputDir }),
      ).rejects.toThrow(/blob missing/);

      const check = openDatabase(join(dirs.dataDir, 'alter-ego.sqlite'));
      try {
        const pins = check
          .prepare('SELECT COUNT(*) AS n FROM backup_pin WHERE released_at IS NULL')
          .get() as { n: number };
        expect(pins.n).toBe(0);
      } finally {
        check.close();
      }
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });
});

describe('manifest validation (untrusted input)', () => {
  interface TamperedManifest {
    formatVersion: number;
    appVersion: string;
    createdAt: string;
    database: { fileName: string; sha256: string; sizeBytes: number };
    encryption: { algorithm: string };
    vault: Array<{ path: string; sha256: string; sizeBytes: number }>;
  }

  async function makeBackup(): Promise<TempDirs> {
    const dirs = makeDirs();
    const db = openDatabase(join(dirs.dataDir, 'alter-ego.sqlite'));
    runMigrations(db, allMigrations);
    const store = new VaultStore(join(dirs.dataDir, 'vault'));
    await ingest(db, store, 'a.txt', 'alpha');
    await ingest(db, store, 'b.txt', 'beta');
    db.close();
    await createBackup({ dataDir: dirs.dataDir, outputDir: dirs.outputDir });
    return dirs;
  }

  function tamper(dirs: TempDirs, mutate: (m: TamperedManifest) => void): void {
    const manifestPath = join(dirs.outputDir, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as TamperedManifest;
    mutate(manifest);
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }

  it('rejects a manifest with a path-traversal vault entry', async () => {
    const dirs = await makeBackup();
    try {
      tamper(dirs, (m) => {
        const entry = m.vault[0];
        if (entry) entry.path = '../../etc/passwd';
      });
      expect(() => verifyBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir })).toThrow(
        /confined vault path/,
      );
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });

  it('rejects a manifest with a duplicate vault entry', async () => {
    const dirs = await makeBackup();
    try {
      tamper(dirs, (m) => {
        const first = m.vault[0];
        if (first) m.vault.push({ ...first });
      });
      expect(() => verifyBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir })).toThrow(
        /duplicate/,
      );
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });

  it('rejects a manifest with an invalid hash format', async () => {
    const dirs = await makeBackup();
    try {
      tamper(dirs, (m) => {
        const entry = m.vault[0];
        if (entry) entry.sha256 = 'not-a-sha256';
      });
      expect(() => verifyBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir })).toThrow(
        /valid SHA-256/,
      );
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });

  it('rejects a manifest whose database file name is not pinned', async () => {
    const dirs = await makeBackup();
    try {
      tamper(dirs, (m) => {
        m.database.fileName = '../evil.sqlite';
      });
      expect(() => verifyBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir })).toThrow(
        /database\.fileName/,
      );
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });

  it('rejects restoring while the application holds its lifecycle lock (even when idle)', async () => {
    const dirs = await makeBackup();
    try {
      mkdirSync(dirs.restoreDir, { recursive: true, mode: 0o700 });
      // The lifecycle lock is a held advisory lock, not a transient SQLite
      // transaction: the holder is "alive but idle" here and restore must still
      // refuse to overwrite its state.
      const lock = acquireLifecycleLock(dirs.restoreDir);
      try {
        expect(() =>
          restoreBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir }),
        ).toThrow(/active database/);
      } finally {
        lock.release();
      }
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });

  it('restores after the lifecycle lock is released, leaving no stale lock behind to block', async () => {
    const dirs = await makeBackup();
    try {
      mkdirSync(dirs.restoreDir, { recursive: true, mode: 0o700 });
      const lock = acquireLifecycleLock(dirs.restoreDir);
      lock.release();
      // The lock file may still exist on disk after release (it is never
      // unlinked), but the advisory lock was dropped, so restore proceeds.
      expect(() =>
        restoreBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir }),
      ).not.toThrow();
      expect(existsSync(join(dirs.restoreDir, 'alter-ego.sqlite'))).toBe(true);
    } finally {
      rmSync(join(dirs.dataDir, '..'), { recursive: true, force: true });
    }
  });

  it('refuses a second lifecycle lock holder for the same data directory', () => {
    const base = mkdtempSync(join(tmpdir(), 'alter-ego-lock-'));
    try {
      const lock = acquireLifecycleLock(base);
      try {
        expect(() => acquireLifecycleLock(base)).toThrow(/already holds the lifecycle lock/);
      } finally {
        lock.release();
      }
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
