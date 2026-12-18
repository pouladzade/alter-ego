import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  SCRYPT_N,
  SCRYPT_P,
  SCRYPT_R,
  KeyringError,
  WrongSecretError,
  changePassphrase,
  createKeyring,
  normalizeRecoveryCode,
  parseKeyring,
  readKeyring,
  unwrapKey,
  writeKeyring,
} from '../src';

const SMALL = { n: 1024, r: 8, p: 1 };

describe('keyring', () => {
  it('uses the documented scrypt defaults', () => {
    expect(SCRYPT_N).toBe(2 ** 17);
    expect(SCRYPT_R).toBe(8);
    expect(SCRYPT_P).toBe(1);
  });

  it('writes the default cost (2^17) into a keyring when no option is given', () => {
    const { keyring } = createKeyring('a passphrase');
    expect(keyring.kdf.passphrase.n).toBe(2 ** 17);
    expect(keyring.kdf.passphrase.r).toBe(8);
    expect(keyring.kdf.passphrase.p).toBe(1);
  });

  it('creates a 32-character recovery code in 8 groups of four', () => {
    const { recoveryCode } = createKeyring('a passphrase', SMALL);
    expect(recoveryCode).toMatch(/^[0-9A-Z]{4}(?:-[0-9A-Z]{4}){7}$/);
    expect(normalizeRecoveryCode(recoveryCode)).toHaveLength(32);
  });

  it('normalizes a recovery code by case, spacing and look-alike letters', () => {
    expect(normalizeRecoveryCode('ab cd-ef')).toBe('ABCDEF');
    expect(normalizeRecoveryCode('o1l0-i0o1')).toBe('01101001');
  });

  it('opens both keys with the passphrase and with the recovery code', () => {
    const { keyring, recoveryCode, keys } = createKeyring('correct horse', SMALL);
    expect(
      unwrapKey(keyring, 'documents', { passphrase: 'correct horse' }).equals(keys.documents),
    ).toBe(true);
    expect(unwrapKey(keyring, 'vault', { passphrase: 'correct horse' }).equals(keys.vault)).toBe(
      true,
    );
    expect(unwrapKey(keyring, 'documents', { recoveryCode }).equals(keys.documents)).toBe(true);
    expect(unwrapKey(keyring, 'vault', { recoveryCode }).equals(keys.vault)).toBe(true);
  });

  it('gives the same typed error for a wrong passphrase and a wrong recovery code', () => {
    const { keyring } = createKeyring('correct horse', SMALL);
    expect(() => unwrapKey(keyring, 'documents', { passphrase: 'wrong' })).toThrow(
      WrongSecretError,
    );
    expect(() =>
      unwrapKey(keyring, 'documents', { recoveryCode: '0000-0000-0000-0000-0000-0000-0000-0000' }),
    ).toThrow(WrongSecretError);
  });

  it('lets a recovery code survive a passphrase change, and invalidates the old passphrase', () => {
    const { keyring, recoveryCode, keys } = createKeyring('first passphrase', SMALL);
    const changed = changePassphrase(keyring, { recoveryCode }, 'second passphrase', SMALL);

    expect(
      unwrapKey(changed, 'documents', { passphrase: 'second passphrase' }).equals(keys.documents),
    ).toBe(true);
    expect(
      unwrapKey(changed, 'vault', { passphrase: 'second passphrase' }).equals(keys.vault),
    ).toBe(true);
    expect(unwrapKey(changed, 'documents', { recoveryCode }).equals(keys.documents)).toBe(true);
    expect(unwrapKey(changed, 'vault', { recoveryCode }).equals(keys.vault)).toBe(true);

    expect(() => unwrapKey(changed, 'documents', { passphrase: 'first passphrase' })).toThrow(
      WrongSecretError,
    );
  });

  it('reads back exactly what it wrote, mode 0600, with no key in the clear', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alter-ego-keyring-'));
    try {
      const { keyring, recoveryCode, keys } = createKeyring('secret passphrase', SMALL);
      writeKeyring(dir, keyring);

      const filePath = join(dir, 'keys', 'keyring.json');
      const mode = statSync(filePath).mode & 0o777;
      expect(mode).toBe(0o600);

      const raw = readFileSync(filePath, 'utf8');
      expect(raw).not.toContain(keys.documents.toString('hex'));
      expect(raw).not.toContain(keys.vault.toString('hex'));
      expect(raw).not.toContain(recoveryCode);
      expect(raw).not.toContain('secret passphrase');

      expect(readKeyring(dir)).toEqual(keyring);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a keyring that is not the expected shape', () => {
    const { keyring } = createKeyring('a passphrase', SMALL);
    const valid = JSON.parse(JSON.stringify(keyring)) as Record<string, unknown>;
    valid.format = 'alter-ego keyring 9';
    expect(() => parseKeyring(JSON.stringify(valid))).toThrow(KeyringError);

    const missingKey = JSON.parse(JSON.stringify(keyring)) as {
      keys: Record<string, unknown>;
    };
    delete missingKey.keys.documents;
    expect(() => parseKeyring(JSON.stringify(missingKey))).toThrow(KeyringError);

    expect(() => parseKeyring('not json')).toThrow(KeyringError);
  });
});
