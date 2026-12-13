import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { SecretRepository } from '@alter-ego/storage';
import type { KeyProvider } from './key-provider';

const ALGORITHM = 'aes-256-gcm';
const NONCE_BYTES = 12;

/**
 * Encrypts secrets (refresh tokens) at rest using AES-256-GCM. Only nonce +
 * ciphertext (with auth tag) are persisted via the `SecretRepository`; the key
 * never enters the database and the plaintext is never logged or returned in
 * error messages.
 */
export class SecretStore {
  constructor(
    private readonly keys: KeyProvider,
    private readonly secrets: SecretRepository,
  ) {}

  /** Encrypts `plaintext` and stores it; returns the opaque secret id. */
  seal(kind: string, label: string, plaintext: string): string {
    const key = this.keys.getKey();
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, nonce);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const record = this.secrets.create({
      kind,
      label,
      nonce: nonce.toString('base64'),
      ciphertext: Buffer.concat([encrypted, tag]).toString('base64'),
    });
    return record.id;
  }

  /** Decrypts the secret with the given id. Throws on a tampered blob. */
  open(id: string): string {
    const record = this.secrets.getById(id);
    if (!record) {
      throw new Error(`secret not found: ${id}`);
    }
    const key = this.keys.getKey();
    const nonce = Buffer.from(record.nonce, 'base64');
    const data = Buffer.from(record.ciphertext, 'base64');
    const ciphertext = data.subarray(0, data.length - 16);
    const tag = data.subarray(data.length - 16);
    const decipher = createDecipheriv(ALGORITHM, key, nonce);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }

  delete(id: string): void {
    this.secrets.deleteById(id);
  }
}
