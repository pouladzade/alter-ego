import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';

/** Injection token for the at-rest secret key provider. */
export const KEY_PROVIDER = 'KEY_PROVIDER';

/**
 * Supplies the symmetric key used to encrypt secrets at rest.
 *
 * The V1 provider derives the key from an owner passphrase with scrypt; the
 * passphrase itself is never persisted, logged, or placed in a URL. Only a
 * random salt and a keyed verification value are stored, so the raw key never
 * sits beside the ciphertext and a wrong passphrase is rejected *before* any
 * secret is decrypted. `setup`/`unlock`/`lock` form an explicit lifecycle:
 * a locked process cannot seal or open secrets until the owner unlocks it, and
 * a restart does not silently mint a replacement key over existing ciphertext.
 */
export interface KeyProvider {
  /** True when a key has been created (a passphrase was set up). */
  isConfigured(): boolean;
  /** True when the key is loaded in memory and ready for use. */
  isUnlocked(): boolean;
  /** Creates the key from a new passphrase. Fails if a key already exists. */
  setup(passphrase: string): void;
  /** Loads the key from the passphrase, rejecting a wrong passphrase. */
  unlock(passphrase: string): void;
  /** Drops the in-memory key (secrets can no longer be sealed/opened). */
  lock(): void;
  /** The current unlocked key. Throws when locked or unconfigured. */
  getKey(): Buffer;
}

const KEY_FILE = 'secret-key.json';
const KDF_ITERATIONS = 2 ** 15;
const KEY_BYTES = 32;
const VERSION = 1;
const VERIFIER_LABEL = 'alter-ego-secret-key-v1';

interface KeyFile {
  version: number;
  kdf: { name: 'scrypt'; salt: string; iterations: number; keyBytes: number };
  verifier: string;
}

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return scryptSync(passphrase, salt, KEY_BYTES, {
    N: KDF_ITERATIONS,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
}

function computeVerifier(key: Buffer): string {
  return createHmac('sha256', key).update(VERIFIER_LABEL).digest('hex');
}

/**
 * A passphrase-derived at-rest key with an explicit setup/unlock/lock
 * lifecycle. The file holds only `{salt, verifier}` — no key material — and is
 * written 0600 inside the owner-only (0700) data directory.
 */
export class LocalFileKeyProvider implements KeyProvider {
  private key: Buffer | null = null;

  constructor(private readonly dataDir: string) {}

  private keyPath(): string {
    return join(this.dataDir, KEY_FILE);
  }

  isConfigured(): boolean {
    return existsSync(this.keyPath());
  }

  isUnlocked(): boolean {
    return this.key !== null;
  }

  setup(passphrase: string): void {
    if (this.isConfigured()) {
      throw new Error('secret key already configured; unlock instead of replacing it');
    }
    const salt = randomBytes(16);
    const key = deriveKey(passphrase, salt);
    const meta: KeyFile = {
      version: VERSION,
      kdf: {
        name: 'scrypt',
        salt: salt.toString('base64'),
        iterations: KDF_ITERATIONS,
        keyBytes: KEY_BYTES,
      },
      verifier: computeVerifier(key),
    };
    mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    writeFileSync(this.keyPath(), JSON.stringify(meta), { mode: 0o600 });
    chmodSync(this.keyPath(), 0o600);
    this.key = key;
  }

  unlock(passphrase: string): void {
    if (!this.isConfigured()) {
      throw new Error('no secret key configured; set it up first');
    }
    const meta = JSON.parse(readFileSync(this.keyPath(), 'utf8')) as KeyFile;
    if (meta.version !== VERSION || meta.kdf.name !== 'scrypt') {
      throw new Error('unsupported secret key format');
    }
    const salt = Buffer.from(meta.kdf.salt, 'base64');
    const key = deriveKey(passphrase, salt);
    const expected = Buffer.from(meta.verifier, 'hex');
    const actual = Buffer.from(computeVerifier(key), 'hex');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      throw new Error('incorrect passphrase');
    }
    this.key = key;
  }

  lock(): void {
    this.key = null;
  }

  getKey(): Buffer {
    if (!this.isConfigured()) {
      throw new Error('secret key is not configured');
    }
    if (!this.isUnlocked()) {
      throw new Error('secret key is locked; unlock before use');
    }
    return this.key as Buffer;
  }
}

/** A fixed in-memory key for tests and synthetic fixtures only. */
export class FixedKeyProvider implements KeyProvider {
  constructor(private readonly key: Buffer) {}

  isConfigured(): boolean {
    return true;
  }

  isUnlocked(): boolean {
    return true;
  }

  setup(): void {
    throw new Error('FixedKeyProvider does not support setup');
  }

  unlock(): void {
    throw new Error('FixedKeyProvider does not support unlock');
  }

  lock(): void {
    throw new Error('FixedKeyProvider does not support lock');
  }

  getKey(): Buffer {
    return this.key;
  }
}
