import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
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
  createKeyringFile,
  keyringExists,
  normalizeRecoveryCode,
  parseKeyring,
  parseRecoveryCode,
  readKeyring,
  replaceKeyring,
  unlockVault,
} from '../src';

const SMALL = { n: 1024, r: 8, p: 1 };

function withDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-keyring-'));
  return run(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

describe('keyring', () => {
  it('uses the documented scrypt defaults', async () => {
    expect([SCRYPT_N, SCRYPT_R, SCRYPT_P]).toEqual([2 ** 17, 8, 1]);
    const { keyring } = await createKeyring('a passphrase');
    expect(keyring.kdf.passphrase).toMatchObject({ n: 2 ** 17, r: 8, p: 1 });
  });

  it('creates a 32-character recovery code in 8 groups of four', async () => {
    const { recoveryCode } = await createKeyring('a passphrase', SMALL);
    expect(recoveryCode).toMatch(/^[0-9A-Z]{4}(?:-[0-9A-Z]{4}){7}$/);
    expect(parseRecoveryCode(recoveryCode)).toHaveLength(32);
  });

  it('reads a recovery code typed with lower case, spaces, look-alikes or any dash', async () => {
    expect(normalizeRecoveryCode('ab cd-ef')).toBe('ABCDEF');
    expect(normalizeRecoveryCode('o1l0-i0o1')).toBe('01101001');
    const { keyring, recoveryCode, key } = await createKeyring('correct horse', SMALL);
    const typed = recoveryCode.toLowerCase().replace(/-/g, '–').replace(/0/g, 'o');
    expect((await unlockVault(keyring, { recoveryCode: typed })).equals(key)).toBe(true);
  });

  it('refuses a malformed recovery code before any key work', async () => {
    const { keyring } = await createKeyring('correct horse', SMALL);
    for (const bad of ['', 'ABCD', 'UUUU-UUUU-UUUU-UUUU-UUUU-UUUU-UUUU-UUUU']) {
      await expect(unlockVault(keyring, { recoveryCode: bad })).rejects.toThrow(
        'not a valid recovery code',
      );
    }
  });

  it('opens the vault key with the passphrase and with the recovery code', async () => {
    const { keyring, recoveryCode, key } = await createKeyring('correct horse', SMALL);
    expect((await unlockVault(keyring, { passphrase: 'correct horse' })).equals(key)).toBe(true);
    expect((await unlockVault(keyring, { recoveryCode })).equals(key)).toBe(true);
  });

  it('accepts the same passphrase in another Unicode form', async () => {
    const { keyring, key } = await createKeyring('café', SMALL);
    expect((await unlockVault(keyring, { passphrase: 'café' })).equals(key)).toBe(true);
  });

  it('gives the same typed error for a wrong passphrase and a wrong recovery code', async () => {
    const { keyring } = await createKeyring('correct horse', SMALL);
    await expect(unlockVault(keyring, { passphrase: 'wrong' })).rejects.toThrow(WrongSecretError);
    await expect(
      unlockVault(keyring, { recoveryCode: '0000-0000-0000-0000-0000-0000-0000-0000' }),
    ).rejects.toThrow(WrongSecretError);
  });

  it('keeps the recovery code after a passphrase change, and drops the old passphrase', async () => {
    const { keyring, recoveryCode, key } = await createKeyring('first passphrase', SMALL);
    const changed = await changePassphrase(keyring, { recoveryCode }, 'second passphrase', SMALL);
    expect((await unlockVault(changed, { passphrase: 'second passphrase' })).equals(key)).toBe(
      true,
    );
    expect((await unlockVault(changed, { recoveryCode })).equals(key)).toBe(true);
    await expect(unlockVault(changed, { passphrase: 'first passphrase' })).rejects.toThrow(
      WrongSecretError,
    );
  });

  it('writes a 0600 file in a 0700 folder with no key in the clear, and reads it back', () =>
    withDir(async (dir) => {
      const { keyring, recoveryCode, key } = await createKeyring('secret passphrase', SMALL);
      expect(keyringExists(dir)).toBe(false);
      createKeyringFile(dir, keyring);
      expect(keyringExists(dir)).toBe(true);

      const filePath = join(dir, 'keys', 'keyring.json');
      expect(statSync(filePath).mode & 0o777).toBe(0o600);
      expect(statSync(join(dir, 'keys')).mode & 0o777).toBe(0o700);
      const raw = readFileSync(filePath, 'utf8');
      for (const secret of [key.toString('hex'), recoveryCode, 'secret passphrase']) {
        expect(raw).not.toContain(secret);
      }
      expect(readKeyring(dir)).toEqual(keyring);
      expect(readdirSync(join(dir, 'keys'))).toEqual(['keyring.json']);
    }));

  it('never replaces an existing keyring on create', () =>
    withDir(async (dir) => {
      const first = await createKeyring('first', SMALL);
      const second = await createKeyring('second', SMALL);
      createKeyringFile(dir, first.keyring);
      expect(() => createKeyringFile(dir, second.keyring)).toThrow('a keyring already exists');
      expect(readKeyring(dir)).toEqual(first.keyring);
      expect(readdirSync(join(dir, 'keys'))).toEqual(['keyring.json']);
    }));

  it('replaces only the keyring it was based on, and keeps the previous one', () =>
    withDir(async (dir) => {
      const { keyring } = await createKeyring('first', SMALL);
      createKeyringFile(dir, keyring);
      const changed = await changePassphrase(keyring, { passphrase: 'first' }, 'second', SMALL);
      replaceKeyring(dir, changed, keyring);
      expect(readKeyring(dir)).toEqual(changed);
      expect(parseKeyring(readFileSync(join(dir, 'keys', 'keyring.json.prev'), 'utf8'))).toEqual(
        keyring,
      );

      const stale = await changePassphrase(keyring, { passphrase: 'first' }, 'third', SMALL);
      expect(() => replaceKeyring(dir, stale, keyring)).toThrow('changed meanwhile');
      expect(readKeyring(dir)).toEqual(changed);
      expect(existsSync(join(dir, 'keys', 'keyring.json'))).toBe(true);
    }));

  it('refuses a keyring that is not the expected shape or needs too much memory', async () => {
    const { keyring } = await createKeyring('a passphrase', SMALL);
    type Loose = { format: string; vault?: unknown; kdf: { passphrase: { n: number; r: number } } };
    const copy = (): Loose => JSON.parse(JSON.stringify(keyring)) as Loose;

    const wrongFormat = copy();
    wrongFormat.format = 'alter-ego keyring 9';
    expect(() => parseKeyring(JSON.stringify(wrongFormat))).toThrow(KeyringError);

    const missingKey = copy();
    delete missingKey.vault;
    expect(() => parseKeyring(JSON.stringify(missingKey))).toThrow(KeyringError);

    const tooHeavy = copy();
    tooHeavy.kdf.passphrase.n = 2 ** 17;
    tooHeavy.kdf.passphrase.r = 32;
    expect(() => parseKeyring(JSON.stringify(tooHeavy))).toThrow(KeyringError);

    expect(() => parseKeyring('not json')).toThrow(KeyringError);
  });
});
