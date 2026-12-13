import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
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
