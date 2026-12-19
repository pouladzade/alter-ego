import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { SecretValue } from '@alter-ego/shared';
import { secretValueSchema } from '@alter-ego/shared';

/** Binds a sealed value to its row so it cannot be moved to another entry. */
const AAD_PREFIX = 'alter-ego secret 1|';
const TAG_BYTES = 16;

export interface SealedValue {
  nonce: string;
  ciphertext: string;
}

function aad(id: string): Buffer {
  return Buffer.from(`${AAD_PREFIX}${id}`, 'utf8');
}

/**
 * Seals one value with AES-256-GCM and a fresh 12-byte nonce. The additional
 * data carries the entry id, so the opened value is only accepted for its own
 * record. The nonce is returned as hex; the ciphertext plus the 16-byte tag is
 * returned as base64.
 */
export function sealValue(key: Buffer, id: string, value: SecretValue): SealedValue {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(aad(id));
  const plaintext = Buffer.from(JSON.stringify(value), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    nonce: nonce.toString('hex'),
    ciphertext: Buffer.concat([ciphertext, tag]).toString('base64'),
  };
}

/** Opens a sealed value, or returns `null` when the seal cannot be verified. */
export function openValue(
  key: Buffer,
  id: string,
  nonce: string,
  ciphertext: string,
): SecretValue | null {
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'hex'));
    decipher.setAAD(aad(id));
    const data = Buffer.from(ciphertext, 'base64');
    const tag = data.subarray(data.length - TAG_BYTES);
    const body = data.subarray(0, data.length - TAG_BYTES);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(body), decipher.final()]);
    const parsed = secretValueSchema.safeParse(JSON.parse(plaintext.toString('utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
