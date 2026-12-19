import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  createBackup,
  restoreBackup,
  verifyBackup,
  createKeyring,
  createKeyringFile,
  keyringExists,
  readKeyring,
} from '../src';

const SMALL = { n: 1024, r: 8, p: 1 };

function makeDirs() {
  const base = mkdtempSync(join(tmpdir(), 'alter-ego-keyring-backup-'));
  const dataDir = join(base, 'data');
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  return { base, dataDir, outputDir: join(base, 'backup'), restoreDir: join(base, 'restore') };
}

function seedDatabase(dataDir: string): void {
  const db = openDatabase(join(dataDir, 'alter-ego.sqlite'));
  runMigrations(db, allMigrations);
  db.close();
}

describe('backup keeps and restores the keyring', () => {
  it('backs up and restores the wrapped vault key', async () => {
    const dirs = makeDirs();
    try {
      seedDatabase(dirs.dataDir);
      const { keyring } = await createKeyring('correct horse', SMALL);
      createKeyringFile(dirs.dataDir, keyring);

      await createBackup({ dataDir: dirs.dataDir, outputDir: dirs.outputDir });
      expect(existsSync(join(dirs.outputDir, 'keys', 'keyring.json'))).toBe(true);

      restoreBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir });
      expect(keyringExists(dirs.restoreDir)).toBe(true);
      expect(readKeyring(dirs.restoreDir)).toEqual(keyring);
    } finally {
      rmSync(dirs.base, { recursive: true, force: true });
    }
  });

  it('a backup without a keyring still restores and verifies as before', async () => {
    const dirs = makeDirs();
    try {
      seedDatabase(dirs.dataDir);

      await createBackup({ dataDir: dirs.dataDir, outputDir: dirs.outputDir });
      expect(verifyBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir })).toEqual({
        valid: true,
      });

      restoreBackup({ backupDir: dirs.outputDir, dataDir: dirs.restoreDir });
      expect(keyringExists(dirs.restoreDir)).toBe(false);
      expect(existsSync(join(dirs.restoreDir, 'alter-ego.sqlite'))).toBe(true);
    } finally {
      rmSync(dirs.base, { recursive: true, force: true });
    }
  });
});
