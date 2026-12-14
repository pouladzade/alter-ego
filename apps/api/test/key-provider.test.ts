import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AppMetaRepository,
  SecretRepository,
  createBackup,
  openDatabase,
  restoreBackup,
  runMigrations,
  allMigrations,
} from '@alter-ego/storage';
import type { DatabaseConnection } from '@alter-ego/storage';
import { LocalFileKeyProvider, type KeyMetadataStore } from '../src/integrations/key-provider';
import { SecretStore } from '../src/integrations/secret-store';

/** An in-memory metadata store so the lifecycle is testable without a database. */
class InMemoryMeta implements KeyMetadataStore {
  private readonly rows = new Map<string, string>();

  get(key: string): string | null {
    return this.rows.get(key) ?? null;
  }

  set(key: string, value: string): void {
    this.rows.set(key, value);
  }

  raw(): string | null {
    return this.rows.get('secret_key_meta') ?? null;
  }
}

describe('LocalFileKeyProvider', () => {
  it('stores only salt + verifier, never the raw key or passphrase', () => {
    const meta = new InMemoryMeta();
    const keys = new LocalFileKeyProvider(meta);
    keys.setup('correct horse battery staple');
    const raw = meta.raw();
    expect(raw).not.toContain('correct horse battery staple');
    const parsed = JSON.parse(raw as string) as { verifier: string; kdf: { salt: string } };
    expect(parsed.kdf.salt).toBeTruthy();
    expect(parsed.verifier).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects a wrong passphrase before accepting an unlock', () => {
    const meta = new InMemoryMeta();
    const keys = new LocalFileKeyProvider(meta);
    keys.setup('correct horse battery staple');
    keys.lock();
    expect(keys.isUnlocked()).toBe(false);
    expect(() => keys.unlock('wrong passphrase')).toThrow(/incorrect passphrase/);
    expect(keys.isUnlocked()).toBe(false);
  });

  it('survives a locked restart and restores with the correct passphrase', () => {
    const meta = new InMemoryMeta();
    const keys = new LocalFileKeyProvider(meta);
    keys.setup('correct horse battery staple');
    const store = new SecretStore(keys, new InMemorySecrets() as unknown as SecretRepository);
    const sealed = store.seal('k', 'l', 'plaintext');
    keys.lock();
    expect(() => keys.getKey()).toThrow(/locked/);

    // Simulate a restart: a fresh provider instance reads the same metadata.
    const restarted = new LocalFileKeyProvider(meta);
    expect(restarted.isConfigured()).toBe(true);
    expect(restarted.isUnlocked()).toBe(false);
    restarted.unlock('correct horse battery staple');
    expect(restarted.getKey().length).toBe(32);
    expect(sealed).toBeTruthy();
  });

  it('never silently mints a replacement key over existing ciphertext', () => {
    const meta = new InMemoryMeta();
    const keys = new LocalFileKeyProvider(meta);
    keys.setup('original passphrase');
    // A second setup over an already-configured key must fail, not replace it.
    expect(() => keys.setup('a new passphrase')).toThrow(/already configured/);
  });

  it('zeroizes the in-memory key buffer on lock()', () => {
    const meta = new InMemoryMeta();
    const keys = new LocalFileKeyProvider(meta);
    keys.setup('correct horse battery staple');
    const key = keys.getKey();
    expect(key.some((b) => b !== 0)).toBe(true);
    keys.lock();
    expect(keys.isUnlocked()).toBe(false);
    // The previously returned buffer is zeroed, not merely dropped.
    expect(key.every((b) => b === 0)).toBe(true);
  });

  it('fails closed when no key metadata exists', () => {
    const meta = new InMemoryMeta();
    const keys = new LocalFileKeyProvider(meta);
    expect(keys.isConfigured()).toBe(false);
    expect(() => keys.getKey()).toThrow(/not configured/);
    expect(() => keys.unlock('anything')).toThrow(/set it up first/);
  });
});

/** A minimal in-memory SecretRepository for the lifecycle test. */
class InMemorySecrets {
  private readonly rows = new Map<
    string,
    {
      id: string;
      kind: string;
      label: string;
      nonce: string;
      ciphertext: string;
      createdAt: string;
      updatedAt: string;
    }
  >();
  private n = 0;

  create(input: { kind: string; label: string; nonce: string; ciphertext: string }) {
    const id = `secret-${++this.n}`;
    const now = new Date().toISOString();
    this.rows.set(id, { id, ...input, createdAt: now, updatedAt: now });
    return this.rows.get(id) as {
      id: string;
      kind: string;
      label: string;
      nonce: string;
      ciphertext: string;
      createdAt: string;
      updatedAt: string;
    };
  }

  getById(id: string) {
    return this.rows.get(id) ?? null;
  }

  deleteById(id: string) {
    this.rows.delete(id);
  }
}

describe('secret key portability across backup/restore', () => {
  let base: string;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'alter-ego-key-backup-'));
  });

  afterEach(() => {
    rmSync(base, { recursive: true, force: true });
  });

  function openMigrated(dataDir: string): DatabaseConnection {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const db = openDatabase(join(dataDir, 'alter-ego.sqlite'));
    runMigrations(db, allMigrations);
    return db;
  }

  it('backup -> restore -> unlock -> open a secret in a separate data dir', async () => {
    const sourceDir = join(base, 'source');
    const backupDir = join(base, 'backup');
    const targetDir = join(base, 'target');

    const sourceDb = openMigrated(sourceDir);
    const meta = new AppMetaRepository(sourceDb);
    const secrets = new SecretRepository(sourceDb);

    const keys = new LocalFileKeyProvider(meta);
    keys.setup('correct horse battery staple');
    const store = new SecretStore(keys, secrets);
    const sealedId = store.seal('gmail_refresh_token', 'gmail:conn', '1//refresh-token-secret');
    keys.lock();
    sourceDb.close();

    await createBackup({ dataDir: sourceDir, outputDir: backupDir });
    restoreBackup({ backupDir, dataDir: targetDir });

    const targetDb = openMigrated(targetDir);
    try {
      const targetMeta = new AppMetaRepository(targetDb);
      const targetSecrets = new SecretRepository(targetDb);
      const restoredKeys = new LocalFileKeyProvider(targetMeta);
      expect(restoredKeys.isConfigured()).toBe(true);
      expect(restoredKeys.isUnlocked()).toBe(false);

      restoredKeys.unlock('correct horse battery staple');
      const restoredStore = new SecretStore(restoredKeys, targetSecrets);
      expect(restoredStore.open(sealedId)).toBe('1//refresh-token-secret');
    } finally {
      targetDb.close();
    }
  });

  it('a restored database with no key metadata fails closed on unlock', async () => {
    const sourceDir = join(base, 'source');
    const backupDir = join(base, 'backup');
    const targetDir = join(base, 'target');

    const sourceDb = openMigrated(sourceDir);
    sourceDb.close();

    await createBackup({ dataDir: sourceDir, outputDir: backupDir });
    restoreBackup({ backupDir, dataDir: targetDir });

    const targetDb = openMigrated(targetDir);
    try {
      const targetMeta = new AppMetaRepository(targetDb);
      const restoredKeys = new LocalFileKeyProvider(targetMeta);
      expect(restoredKeys.isConfigured()).toBe(false);
      expect(() => restoredKeys.unlock('correct horse battery staple')).toThrow(/set it up first/);
      expect(() => restoredKeys.getKey()).toThrow(/not configured/);
    } finally {
      targetDb.close();
    }
  });
});
