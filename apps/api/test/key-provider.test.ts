import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalFileKeyProvider } from '../src/integrations/key-provider';
import { SecretStore } from '../src/integrations/secret-store';
import type { SecretRepository } from '@alter-ego/storage';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-key-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('LocalFileKeyProvider', () => {
  it('stores only salt + verifier, never the raw key or passphrase', () => {
    const keys = new LocalFileKeyProvider(dir);
    keys.setup('correct horse battery staple');
    const raw = readFileSync(join(dir, 'secret-key.json'), 'utf8');
    expect(raw).not.toContain('correct horse battery staple');
    expect(raw).not.toContain('secret-key'); // old raw-key filename never used
    const meta = JSON.parse(raw) as { verifier: string; kdf: { salt: string } };
    expect(meta.kdf.salt).toBeTruthy();
    expect(meta.verifier).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects a wrong passphrase before accepting an unlock', () => {
    const keys = new LocalFileKeyProvider(dir);
    keys.setup('correct horse battery staple');
    keys.lock();
    expect(keys.isUnlocked()).toBe(false);
    expect(() => keys.unlock('wrong passphrase')).toThrow(/incorrect passphrase/);
    expect(keys.isUnlocked()).toBe(false);
  });

  it('survives a locked restart and restores with the correct passphrase', () => {
    const keys = new LocalFileKeyProvider(dir);
    keys.setup('correct horse battery staple');
    const store = new SecretStore(keys, new InMemorySecrets() as unknown as SecretRepository);
    const sealed = store.seal('k', 'l', 'plaintext');
    keys.lock();
    expect(() => keys.getKey()).toThrow(/locked/);

    // Simulate a restart: a fresh provider instance reads the same file.
    const restarted = new LocalFileKeyProvider(dir);
    expect(restarted.isConfigured()).toBe(true);
    expect(restarted.isUnlocked()).toBe(false);
    restarted.unlock('correct horse battery staple');
    expect(restarted.getKey().length).toBe(32);
    expect(sealed).toBeTruthy();
  });

  it('never silently mints a replacement key over existing ciphertext', () => {
    const keys = new LocalFileKeyProvider(dir);
    keys.setup('original passphrase');
    // A second setup over an already-configured key must fail, not replace it.
    expect(() => keys.setup('a new passphrase')).toThrow(/already configured/);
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
