import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { z } from 'zod';

/**
 * The keyring holds one key, the vault key, which seals passwords and other
 * secrets. It is stored only wrapped: once with a key derived from the owner's
 * passphrase and once with a key derived from a recovery code shown once.
 * Documents, photos and videos are not encrypted (owner decision 2026-12-18).
 */
export const KEYRING_FORMAT = 'alter-ego keyring 1';
const KEYRING_FILE_NAME = 'keyring.json';
const PREVIOUS_FILE_NAME = 'keyring.json.prev';

const KEY_BYTES = 32;
const SALT_BYTES = 32;
const IV_BYTES = 12;
const RECOVERY_BYTES = 20;
const RECOVERY_CHARS = 32;

export const SCRYPT_N = 2 ** 17;
export const SCRYPT_R = 8;
export const SCRYPT_P = 1;
const SCRYPT_MAXMEM = 256 * 1024 * 1024;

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
  })
  // scrypt needs about 128 * n * r bytes; refuse a file that would exceed the cap.
  .refine((value) => 128 * value.n * value.r <= SCRYPT_MAXMEM / 2, {
    message: 'scrypt parameters need too much memory',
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
  vault: z.object({
    passphrase: wrappedKeySchema,
    recovery: wrappedKeySchema,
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
  /** Shown to the owner once; never stored. */
  recoveryCode: string;
  /** The vault key. The caller holds it while the vault is open and zeroes it on lock. */
  key: Buffer;
}

function secretKind(secret: KeyringSecret): SecretKind {
  return 'passphrase' in secret ? 'passphrase' : 'recovery';
}

/** The same passphrase typed on another system may arrive in another Unicode form. */
function normalizePassphrase(passphrase: string): string {
  return passphrase.normalize('NFC');
}

function secretValue(secret: KeyringSecret): string {
  return 'passphrase' in secret
    ? normalizePassphrase(secret.passphrase)
    : parseRecoveryCode(secret.recoveryCode);
}

function wrapAad(kind: SecretKind): string {
  return `${KEYRING_FORMAT}|vault|${kind}`;
}

function scryptParams(options: ScryptOptions | undefined): ScryptParams {
  return {
    salt: randomBytes(SALT_BYTES).toString('hex'),
    n: options?.n ?? SCRYPT_N,
    r: options?.r ?? SCRYPT_R,
    p: options?.p ?? SCRYPT_P,
  };
}

/** Runs on the libuv thread pool, so an unlock never stalls the API. */
function deriveSecretKey(secret: string, params: ScryptParams): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      secret,
      Buffer.from(params.salt, 'hex'),
      KEY_BYTES,
      { N: params.n, r: params.r, p: params.p, maxmem: SCRYPT_MAXMEM },
      (err, derived) => {
        if (err) reject(new KeyringError('the keyring key could not be derived'));
        else resolve(derived);
      },
    );
  });
}

function wrapKey(key: Buffer, kind: SecretKind, wrappingKey: Buffer): WrappedKey {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', wrappingKey, iv);
  cipher.setAAD(Buffer.from(wrapAad(kind), 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(key), cipher.final()]);
  return {
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
    ciphertext: ciphertext.toString('hex'),
  };
}

function unwrapEntry(entry: WrappedKey, kind: SecretKind, wrappingKey: Buffer): Buffer {
  const decipher = createDecipheriv('aes-256-gcm', wrappingKey, Buffer.from(entry.iv, 'hex'));
  decipher.setAAD(Buffer.from(wrapAad(kind), 'utf8'));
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
    buffer = ((buffer << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += CROCKFORD_ALPHABET[(buffer >> bits) & 0x1f];
    }
  }
  return (out.match(/.{1,4}/g) ?? []).join('-');
}

/** Ignores case, spaces and any kind of dash, and maps O->0 and I/L->1. */
export function normalizeRecoveryCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[\s\p{Pd}]/gu, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

/** A normalized recovery code, or a plain error before any slow key work is done. */
export function parseRecoveryCode(code: string): string {
  const normalized = normalizeRecoveryCode(code);
  const valid =
    normalized.length === RECOVERY_CHARS &&
    [...normalized].every((char) => CROCKFORD_ALPHABET.includes(char));
  if (!valid) {
    throw new KeyringError('not a valid recovery code: it has 32 letters and digits');
  }
  return normalized;
}

/**
 * Creates the vault key and wraps it twice, once with the passphrase and once
 * with a fresh recovery code. The recovery code is returned once and never stored.
 */
export async function createKeyring(
  passphrase: string,
  options?: ScryptOptions,
): Promise<CreateKeyringResult> {
  const passphraseParams = scryptParams(options);
  const recoveryParams = scryptParams(options);
  const recoveryCode = formatRecoveryCode(randomBytes(RECOVERY_BYTES));

  const [passphraseKey, recoveryKey] = await Promise.all([
    deriveSecretKey(normalizePassphrase(passphrase), passphraseParams),
    deriveSecretKey(normalizeRecoveryCode(recoveryCode), recoveryParams),
  ]);
  const key = randomBytes(KEY_BYTES);
  try {
    const keyring: Keyring = {
      format: KEYRING_FORMAT,
      kdf: { passphrase: passphraseParams, recovery: recoveryParams },
      vault: {
        passphrase: wrapKey(key, 'passphrase', passphraseKey),
        recovery: wrapKey(key, 'recovery', recoveryKey),
      },
    };
    return { keyring, recoveryCode, key };
  } finally {
    passphraseKey.fill(0);
    recoveryKey.fill(0);
  }
}

/** Opens the vault key with either the passphrase or the recovery code. */
export async function unlockVault(keyring: Keyring, secret: KeyringSecret): Promise<Buffer> {
  const kind = secretKind(secret);
  const wrappingKey = await deriveSecretKey(secretValue(secret), keyring.kdf[kind]);
  try {
    return unwrapEntry(keyring.vault[kind], kind, wrappingKey);
  } finally {
    wrappingKey.fill(0);
  }
}

/**
 * Rewraps the vault key with a new passphrase. The recovery wrap stays valid and
 * no secret is rewritten. The current passphrase or the recovery code opens it.
 */
export async function changePassphrase(
  keyring: Keyring,
  secret: KeyringSecret,
  newPassphrase: string,
  options?: ScryptOptions,
): Promise<Keyring> {
  const key = await unlockVault(keyring, secret);
  const newParams = scryptParams(options);
  const newKey = await deriveSecretKey(normalizePassphrase(newPassphrase), newParams);
  try {
    return {
      format: keyring.format,
      kdf: { passphrase: newParams, recovery: keyring.kdf.recovery },
      vault: { passphrase: wrapKey(key, 'passphrase', newKey), recovery: keyring.vault.recovery },
    };
  } finally {
    key.fill(0);
    newKey.fill(0);
  }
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

function keyringPath(dir: string): string {
  return path.join(dir, 'keys', KEYRING_FILE_NAME);
}

export function keyringExists(dir: string): boolean {
  return existsSync(keyringPath(dir));
}

export function readKeyring(dir: string): Keyring {
  let raw: string;
  try {
    raw = readFileSync(keyringPath(dir), 'utf8');
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? 'unknown';
    throw new KeyringError(`cannot read the keyring (${code})`);
  }
  return parseKeyring(raw);
}

function serialize(keyring: Keyring): string {
  return `${JSON.stringify(keyring, null, 2)}\n`;
}

function syncDirectory(dir: string): void {
  const fd = openSync(dir, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Creates `keys/` (0700) and makes sure its own entry reaches the disk. */
function ensureKeysDir(dir: string): string {
  const keysDir = path.join(dir, 'keys');
  if (!existsSync(keysDir)) {
    mkdirSync(keysDir, { recursive: true, mode: 0o700 });
    syncDirectory(dir);
  }
  chmodSync(keysDir, 0o700);
  return keysDir;
}

/** Writes a flushed 0600 temp file beside the keyring and hands it to `place`; removes it on failure. */
function withTempFile(keysDir: string, contents: string, place: (tempPath: string) => void): void {
  const tempPath = path.join(keysDir, `.keyring.json-${randomBytes(6).toString('hex')}.tmp`);
  try {
    writeFileSync(tempPath, contents, { mode: 0o600 });
    const fd = openSync(tempPath, 'r+');
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    place(tempPath);
  } finally {
    rmSync(tempPath, { force: true });
  }
  // Losing the keyring loses every secret, so the new name must reach the disk.
  syncDirectory(keysDir);
}

/**
 * Writes a new keyring and refuses when one already exists: a second setup must
 * never replace the wrapped vault key and lose every secret sealed with it.
 */
export function createKeyringFile(dir: string, keyring: Keyring): void {
  const keysDir = ensureKeysDir(dir);
  const filePath = path.join(keysDir, KEYRING_FILE_NAME);
  withTempFile(keysDir, serialize(keyring), (tempPath) => {
    try {
      linkSync(tempPath, filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new KeyringError('a keyring already exists');
      }
      throw err;
    }
  });
}

/**
 * Replaces the keyring (after a passphrase change), only if the file on disk is
 * still `previous`. The old file is kept as `keyring.json.prev` until the next replace.
 */
export function replaceKeyring(dir: string, keyring: Keyring, previous: Keyring): void {
  const keysDir = ensureKeysDir(dir);
  const filePath = path.join(keysDir, KEYRING_FILE_NAME);
  if (readFileSync(filePath, 'utf8') !== serialize(previous)) {
    throw new KeyringError('the keyring changed meanwhile; read it again');
  }
  withTempFile(keysDir, serialize(keyring), (tempPath) => {
    const prevPath = path.join(keysDir, PREVIOUS_FILE_NAME);
    rmSync(prevPath, { force: true });
    linkSync(filePath, prevPath);
    renameSync(tempPath, filePath);
  });
}
