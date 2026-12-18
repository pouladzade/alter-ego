import {
  chmodSync,
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { z } from 'zod';

export const KEYRING_FORMAT = 'alter-ego keyring 1';
const KEYRING_FILE_NAME = 'keyring.json';

const KEY_BYTES = 32;
const SALT_BYTES = 32;
const IV_BYTES = 12;
const RECOVERY_BYTES = 20;

export const SCRYPT_N = 2 ** 17;
export const SCRYPT_R = 8;
export const SCRYPT_P = 1;
const SCRYPT_MAXMEM = 256 * 1024 * 1024;

export type KeyName = 'documents' | 'vault';
export type SecretKind = 'passphrase' | 'recovery';

export interface ScryptOptions {
  /** scrypt cost (power of two). Tests pass a small value; the default is 2^17. */
  n?: number;
  r?: number;
  p?: number;
}

const scryptParamsSchema = z
  .object({
    salt: z.string().regex(/^[0-9a-f]{64}$/),
    n: z
      .number()
      .int()
      .min(2)
      .max(2 ** 17),
    r: z.number().int().min(1).max(32),
    p: z.number().int().min(1).max(4),
  })
  .refine((value) => (value.n & (value.n - 1)) === 0, {
    message: 'scrypt n must be a power of two',
  });

const wrappedKeySchema = z.object({
  iv: z.string().regex(/^[0-9a-f]{24}$/),
  tag: z.string().regex(/^[0-9a-f]{32}$/),
  ciphertext: z.string().regex(/^[0-9a-f]{64}$/),
});

export const keyringSchema = z.object({
  format: z.literal(KEYRING_FORMAT),
  kdf: z.object({
    passphrase: scryptParamsSchema,
    recovery: scryptParamsSchema,
  }),
  keys: z.object({
    documents: z.object({
      passphrase: wrappedKeySchema,
      recovery: wrappedKeySchema,
    }),
    vault: z.object({
      passphrase: wrappedKeySchema,
      recovery: wrappedKeySchema,
    }),
  }),
});

export type ScryptParams = z.infer<typeof scryptParamsSchema>;
export type WrappedKey = z.infer<typeof wrappedKeySchema>;
export type Keyring = z.infer<typeof keyringSchema>;

export class KeyringError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KeyringError';
  }
}

/** One typed error for a wrong passphrase or a wrong recovery code, with no hint which part was wrong. */
export class WrongSecretError extends KeyringError {
  constructor() {
    super('wrong passphrase or recovery code');
    this.name = 'WrongSecretError';
  }
}

export type KeyringSecret = { passphrase: string } | { recoveryCode: string };

export interface CreateKeyringResult {
  keyring: Keyring;
  recoveryCode: string;
  keys: Record<KeyName, Buffer>;
}

function secretKind(secret: KeyringSecret): SecretKind {
  return 'passphrase' in secret ? 'passphrase' : 'recovery';
}

function secretValue(secret: KeyringSecret): string {
  return 'passphrase' in secret ? secret.passphrase : normalizeRecoveryCode(secret.recoveryCode);
}

function wrapAad(keyName: KeyName, kind: SecretKind): string {
  return `${KEYRING_FORMAT}|${keyName}|${kind}`;
}

function scryptParams(salt: Buffer, options: ScryptOptions | undefined): ScryptParams {
  return {
    salt: salt.toString('hex'),
    n: options?.n ?? SCRYPT_N,
    r: options?.r ?? SCRYPT_R,
    p: options?.p ?? SCRYPT_P,
  };
}

function deriveSecretKey(secret: string, params: ScryptParams): Buffer {
  return scryptSync(secret, Buffer.from(params.salt, 'hex'), KEY_BYTES, {
    N: params.n,
    r: params.r,
    p: params.p,
    maxmem: SCRYPT_MAXMEM,
  });
}

function wrapKey(key: Buffer, keyName: KeyName, kind: SecretKind, wrappingKey: Buffer): WrappedKey {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', wrappingKey, iv);
  cipher.setAAD(Buffer.from(wrapAad(keyName, kind), 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(key), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext: ciphertext.toString('hex'),
  };
}

function unwrapEntry(
  entry: WrappedKey,
  keyName: KeyName,
  kind: SecretKind,
  wrappingKey: Buffer,
): Buffer {
  const decipher = createDecipheriv('aes-256-gcm', wrappingKey, Buffer.from(entry.iv, 'hex'));
  decipher.setAAD(Buffer.from(wrapAad(keyName, kind), 'utf8'));
  decipher.setAuthTag(Buffer.from(entry.tag, 'hex'));
  try {
    return Buffer.concat([decipher.update(Buffer.from(entry.ciphertext, 'hex')), decipher.final()]);
  } catch {
    throw new WrongSecretError();
  }
}

const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 20 random bytes -> 32 Crockford base32 characters, grouped in fours with dashes. */
function formatRecoveryCode(bytes: Buffer): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += CROCKFORD_ALPHABET[(buffer >> bits) & 0x1f];
    }
  }
  const grouped = out.match(/.{1,4}/g) ?? [];
  return grouped.join('-');
}

/** Parsing ignores case, spaces and dashes, and maps O->0 and I/L->1. */
export function normalizeRecoveryCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/I/g, '1')
    .replace(/L/g, '1');
}

function wrapKeyBothKinds(
  key: Buffer,
  keyName: KeyName,
  passphraseKey: Buffer,
  recoveryKey: Buffer,
): Record<SecretKind, WrappedKey> {
  return {
    passphrase: wrapKey(key, keyName, 'passphrase', passphraseKey),
    recovery: wrapKey(key, keyName, 'recovery', recoveryKey),
  };
}

/**
 * Creates the two separate keys (`documents` and `vault`) and wraps each twice,
 * once with a key derived from the passphrase and once with a key derived from a
 * fresh recovery code. The recovery code is returned once and never stored.
 */
export function createKeyring(passphrase: string, options?: ScryptOptions): CreateKeyringResult {
  const passphraseSalt = randomBytes(SALT_BYTES);
  const recoverySalt = randomBytes(SALT_BYTES);

  const passphraseParams = scryptParams(passphraseSalt, options);
  const recoveryParams = scryptParams(recoverySalt, options);

  const passphraseKey = deriveSecretKey(passphrase, passphraseParams);
  const recoveryBytes = randomBytes(RECOVERY_BYTES);
  const recoveryCode = formatRecoveryCode(recoveryBytes);
  const recoveryKey = deriveSecretKey(normalizeRecoveryCode(recoveryCode), recoveryParams);

  const keys: Record<KeyName, Buffer> = {
    documents: randomBytes(KEY_BYTES),
    vault: randomBytes(KEY_BYTES),
  };

  const keyring: Keyring = {
    format: KEYRING_FORMAT,
    kdf: {
      passphrase: passphraseParams,
      recovery: recoveryParams,
    },
    keys: {
      documents: wrapKeyBothKinds(keys.documents, 'documents', passphraseKey, recoveryKey),
      vault: wrapKeyBothKinds(keys.vault, 'vault', passphraseKey, recoveryKey),
    },
  };

  return { keyring, recoveryCode, keys };
}

/** Recovers one of the two keys with either the passphrase or the recovery code. */
export function unwrapKey(keyring: Keyring, keyName: KeyName, secret: KeyringSecret): Buffer {
  const kind = secretKind(secret);
  const wrappingKey = deriveSecretKey(secretValue(secret), keyring.kdf[kind]);
  return unwrapEntry(keyring.keys[keyName][kind], keyName, kind, wrappingKey);
}

/**
 * Rewraps both keys with a new passphrase. The recovery wrap stays valid and no
 * object is rewritten. The existing secret (passphrase or recovery code) unlocks
 * the current wraps; a wrong secret gives the same typed error as everywhere else.
 */
export function changePassphrase(
  keyring: Keyring,
  secret: KeyringSecret,
  newPassphrase: string,
  options?: ScryptOptions,
): Keyring {
  const kind = secretKind(secret);
  const oldKey = deriveSecretKey(secretValue(secret), keyring.kdf[kind]);

  const documentsKey = unwrapEntry(keyring.keys.documents[kind], 'documents', kind, oldKey);
  const vaultKey = unwrapEntry(keyring.keys.vault[kind], 'vault', kind, oldKey);

  const newSalt = randomBytes(SALT_BYTES);
  const newParams = scryptParams(newSalt, options);
  const newKey = deriveSecretKey(newPassphrase, newParams);

  return {
    format: keyring.format,
    kdf: {
      passphrase: newParams,
      recovery: keyring.kdf.recovery,
    },
    keys: {
      documents: {
        passphrase: wrapKey(documentsKey, 'documents', 'passphrase', newKey),
        recovery: keyring.keys.documents.recovery,
      },
      vault: {
        passphrase: wrapKey(vaultKey, 'vault', 'passphrase', newKey),
        recovery: keyring.keys.vault.recovery,
      },
    },
  };
}

export function parseKeyring(raw: string): Keyring {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new KeyringError('keyring file is not valid JSON');
  }
  const result = keyringSchema.safeParse(parsed);
  if (!result.success) {
    throw new KeyringError('keyring file failed validation');
  }
  return result.data;
}

export function readKeyring(dir: string): Keyring {
  const filePath = path.join(dir, 'keys', KEYRING_FILE_NAME);
  let raw: string;
  try {
    raw = readFileSync(filePath, 'utf8');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new KeyringError(`cannot read keyring at ${filePath}: ${message}`);
  }
  return parseKeyring(raw);
}

/** Writes the keyring to `keys/keyring.json` atomically: temp file, flush, rename, mode 0600. */
export function writeKeyring(dir: string, keyring: Keyring): void {
  const keysDir = path.join(dir, 'keys');
  mkdirSync(keysDir, { recursive: true, mode: 0o700 });
  chmodSync(keysDir, 0o700);

  const filePath = path.join(keysDir, KEYRING_FILE_NAME);
  const tempPath = path.join(keysDir, `.keyring.json-${randomBytes(6).toString('hex')}.tmp`);
  const contents = `${JSON.stringify(keyring, null, 2)}\n`;

  writeFileSync(tempPath, contents, { mode: 0o600 });
  const fd = openSync(tempPath, 'r+');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tempPath, filePath);
  chmodSync(filePath, 0o600);
  // Losing the keyring loses every object, so the rename itself must reach the disk.
  const dirFd = openSync(keysDir, 'r');
  try {
    fsyncSync(dirFd);
  } finally {
    closeSync(dirFd);
  }
}
