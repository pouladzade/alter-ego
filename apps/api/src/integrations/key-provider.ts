import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

/**
 * Supplies the symmetric key used to encrypt secrets at rest. The production
 * path is an OS keyring (e.g. keytar); V1 ships a local file provider that
 * keeps the key owner-only (0600) in the data directory, which is already
 * `0700`. This protects against casual disk access, not a process with the key
 * loaded — the same honest limit documented in docs/06-security-authority.md.
 */
export interface KeyProvider {
  getKey(): Buffer;
}

/** Reads (or creates) a random 32-byte key from `dataDir/secret-key` (0600). */
export class LocalFileKeyProvider implements KeyProvider {
  constructor(private readonly dataDir: string) {}

  getKey(): Buffer {
    mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    const keyPath = join(this.dataDir, 'secret-key');
    if (existsSync(keyPath)) {
      const encoded = readFileSync(keyPath, 'utf8').trim();
      return Buffer.from(encoded, 'base64');
    }
    const key = randomBytes(32);
    writeFileSync(keyPath, `${key.toString('base64')}\n`, { mode: 0o600 });
    chmodSync(keyPath, 0o600);
    return key;
  }
}

/** A fixed in-memory key for tests and synthetic fixtures only. */
export class FixedKeyProvider implements KeyProvider {
  constructor(private readonly key: Buffer) {}

  getKey(): Buffer {
    return this.key;
  }
}
