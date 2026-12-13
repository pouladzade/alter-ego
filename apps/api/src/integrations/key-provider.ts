import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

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

/**
 * The key/value store that persists the key metadata. The production
 * implementation is the SQLite `app_meta` table (via `AppMetaRepository`), so
 * the salt + verifier travel inside the database snapshot and survive
 * backup/restore together with the encrypted `secret` rows they unlock.
 */
export interface KeyMetadataStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

const KEY_META_KEY = 'secret_key_meta';
const KDF_ITERATIONS = 2 ** 15;
const KEY_BYTES = 32;
const VERSION = 1;
const VERIFIER_LABEL = 'alter-ego-secret-key-v1';

interface KeyMeta {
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
 * lifecycle. The metadata holds only `{salt, verifier}` — no key material —
 * and is stored in the database's `app_meta` table so it is portable with the
 * database snapshot (backup/restore carries it alongside the encrypted secret
 * rows). `lock()` zeroizes the in-memory key buffer before dropping the
 * reference so a locked process leaves no key bytes in memory.
 */
export class LocalFileKeyProvider implements KeyProvider {
  private key: Buffer | null = null;

  constructor(private readonly meta: KeyMetadataStore) {}

  isConfigured(): boolean {
    return this.meta.get(KEY_META_KEY) !== null;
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
    const meta: KeyMeta = {
      version: VERSION,
      kdf: {
        name: 'scrypt',
        salt: salt.toString('base64'),
        iterations: KDF_ITERATIONS,
        keyBytes: KEY_BYTES,
      },
      verifier: computeVerifier(key),
    };
    this.meta.set(KEY_META_KEY, JSON.stringify(meta));
    this.key = key;
  }

  unlock(passphrase: string): void {
    if (!this.isConfigured()) {
      throw new Error('no secret key configured; set it up first');
    }
    const raw = this.meta.get(KEY_META_KEY);
    if (raw === null) {
      throw new Error('no secret key configured; set it up first');
    }
    let meta: KeyMeta;
    try {
      meta = JSON.parse(raw) as KeyMeta;
    } catch {
      throw new Error('unsupported secret key format');
    }
    if (meta.version !== VERSION || meta.kdf.name !== 'scrypt') {
      throw new Error('unsupported secret key format');
    }
    const salt = Buffer.from(meta.kdf.salt, 'base64');
    const key = deriveKey(passphrase, salt);
    const expected = Buffer.from(meta.verifier, 'hex');
    const actual = Buffer.from(computeVerifier(key), 'hex');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      // Do not keep the (wrong) derived key in memory.
      key.fill(0);
      throw new Error('incorrect passphrase');
    }
    this.key = key;
  }

  lock(): void {
    if (this.key) {
      this.key.fill(0);
    }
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
