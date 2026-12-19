import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { appVersion } from '@alter-ego/shared';
import Database from 'better-sqlite3';
import type { DatabaseConnection } from '../database';
import { openDatabase, openDatabaseReadonly } from '../database';
import { newId } from '../id';
import { assertNoActiveProcess } from '../lifecycle-lock';
import { migrateWithBackup } from './update-backup';

const MANIFEST_FILE_NAME = 'manifest.json';
const DATABASE_FILE_NAME = 'database.sqlite';
const KEYRING_FILE_NAME = 'keyring.json';
const KEYRING_MANIFEST_PATH = 'keys/keyring.json';
const FORMAT_VERSION = 1;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 32;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

interface ManifestVaultEntry {
  path: string;
  sha256: string;
  sizeBytes: number;
}

type ManifestEncryption =
  | { algorithm: 'none' }
  | { algorithm: 'aes-256-gcm'; kdf: 'scrypt'; salt: string; n: number; r: number; p: number };

interface Manifest {
  formatVersion: number;
  appVersion: string;
  createdAt: string;
  database: { fileName: string; sha256: string; sizeBytes: number };
  encryption: ManifestEncryption;
  vault: ManifestVaultEntry[];
  /** The wrapped vault key, included when the data directory has one. */
  keyring?: ManifestVaultEntry | null;
}

export interface CreateBackupOptions {
  dataDir: string;
  outputDir: string;
  passphrase?: string;
}

export interface RestoreOptions {
  backupDir: string;
  dataDir: string;
  passphrase?: string;
}

export interface BackupSummary {
  outputDir: string;
  createdAt: string;
  encrypted: boolean;
  databaseSizeBytes: number;
  vaultFileCount: number;
  vaultTotalBytes: number;
}

function sha256Hex(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function databasePath(dataDir: string): string {
  return join(dataDir, 'alter-ego.sqlite');
}

function keyringPath(dataDir: string): string {
  return join(dataDir, 'keys', KEYRING_FILE_NAME);
}

function vaultBlobRoot(dataDir: string): string {
  return join(dataDir, 'vault', 'blobs');
}

function vaultBlobPath(dataDir: string, hash: string): string {
  return join(vaultBlobRoot(dataDir), hash.slice(0, 2), hash);
}

/** A manifest path for a vault blob is always derived from its content hash. */
function vaultManifestPath(hash: string): string {
  return `vault/${hash.slice(0, 2)}/${hash}`;
}

/** True when `child` resolves inside `parent` (or is equal to it). */
function isPathInside(child: string, parent: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

const SHA256_RE = /^[0-9a-f]{64}$/;

/** Live content hashes: blobs referenced by at least one non-tombstoned file. */
function liveContentHashes(db: DatabaseConnection): string[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT vfv.content_hash
       FROM vault_file_version vfv
       JOIN vault_file vf ON vf.id = vfv.vault_file_id
       WHERE vf.deleted_at IS NULL`,
    )
    .all() as Array<{ content_hash: string }>;
  return rows.map((row) => row.content_hash);
}

interface EncryptionKey {
  key: Buffer;
  saltHex: string;
}

function deriveKey(passphrase: string, saltHex: string): Buffer {
  return scryptSync(passphrase, Buffer.from(saltHex, 'hex'), KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  });
}

function prepareEncryptionKey(passphrase: string): EncryptionKey {
  const saltHex = randomBytes(16).toString('hex');
  return { key: deriveKey(passphrase, saltHex), saltHex };
}

function encryptBytes(plain: Buffer, key: Buffer): Buffer {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]);
}

function decryptBytes(data: Buffer, key: Buffer): Buffer {
  const iv = data.subarray(0, IV_LENGTH);
  const tag = data.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const ciphertext = data.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function assertString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new Error(`manifest field "${field}" must be a string`);
  }
  return value;
}

function assertNonNegativeInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`manifest field "${field}" must be a non-negative integer`);
  }
  return value;
}

/** Parses the optional keyring entry; its path is pinned to `keys/keyring.json`. */
function parseKeyringEntry(value: unknown): ManifestVaultEntry {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('manifest "keyring" must be an object');
  }
  const e = value as Record<string, unknown>;
  const path = assertString(e.path, 'keyring.path');
  if (path !== KEYRING_MANIFEST_PATH) {
    throw new Error(`manifest "keyring.path" must be "${KEYRING_MANIFEST_PATH}"`);
  }
  const sha256 = assertString(e.sha256, 'keyring.sha256');
  if (!SHA256_RE.test(sha256)) {
    throw new Error('manifest "keyring.sha256" is not a valid SHA-256 hash');
  }
  const sizeBytes = assertNonNegativeInteger(e.sizeBytes, 'keyring.sizeBytes');
  return { path, sha256, sizeBytes };
}

function parseEncryption(value: unknown): ManifestEncryption {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('manifest "encryption" must be an object');
  }
  const e = value as Record<string, unknown>;
  if (e.algorithm === 'none') {
    return { algorithm: 'none' };
  }
  if (e.algorithm === 'aes-256-gcm') {
    if (e.kdf !== 'scrypt') {
      throw new Error('unsupported key derivation function in backup manifest');
    }
    const salt = assertString(e.salt, 'encryption.salt');
    if (!/^[0-9a-f]{32}$/.test(salt)) {
      throw new Error('manifest "encryption.salt" is not a valid salt');
    }
    if (e.n !== SCRYPT_N || e.r !== SCRYPT_R || e.p !== SCRYPT_P) {
      throw new Error('manifest encryption parameters are unsupported');
    }
    return { algorithm: 'aes-256-gcm', kdf: 'scrypt', salt, n: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P };
  }
  throw new Error('unsupported encryption algorithm in backup manifest');
}

/**
 * Parses and fully validates a manifest. The manifest is untrusted input read
 * from the backup directory, so every field's shape is checked and every path
 * is confined before it is used to read or write files. Duplicate vault entries
 * are rejected and the database file name is pinned to the expected constant.
 */
function parseManifest(raw: string): Manifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('manifest is not valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('manifest must be a JSON object');
  }
  const m = parsed as Record<string, unknown>;

  if (m.formatVersion !== FORMAT_VERSION) {
    throw new Error(`unsupported backup format version: ${String(m.formatVersion)}`);
  }
  const appVersion = assertString(m.appVersion, 'appVersion');
  const createdAt = assertString(m.createdAt, 'createdAt');
  if (Number.isNaN(Date.parse(createdAt))) {
    throw new Error('manifest "createdAt" is not a valid date');
  }

  if (typeof m.database !== 'object' || m.database === null || Array.isArray(m.database)) {
    throw new Error('manifest "database" must be an object');
  }
  const db = m.database as Record<string, unknown>;
  const dbFileName = assertString(db.fileName, 'database.fileName');
  if (dbFileName !== DATABASE_FILE_NAME) {
    throw new Error(`manifest "database.fileName" must be "${DATABASE_FILE_NAME}"`);
  }
  const dbSha256 = assertString(db.sha256, 'database.sha256');
  if (!SHA256_RE.test(dbSha256)) {
    throw new Error('manifest "database.sha256" is not a valid SHA-256 hash');
  }
  const dbSizeBytes = assertNonNegativeInteger(db.sizeBytes, 'database.sizeBytes');

  const encryption = parseEncryption(m.encryption);

  if (!Array.isArray(m.vault)) {
    throw new Error('manifest "vault" must be an array');
  }
  const seenPaths = new Set<string>();
  const seenHashes = new Set<string>();
  const vault: ManifestVaultEntry[] = m.vault.map((entry, index) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new Error(`manifest "vault[${index}]" must be an object`);
    }
    const e = entry as Record<string, unknown>;
    const path = assertString(e.path, `vault[${index}].path`);
    const sha256 = assertString(e.sha256, `vault[${index}].sha256`);
    if (!SHA256_RE.test(sha256)) {
      throw new Error(`manifest "vault[${index}].sha256" is not a valid SHA-256 hash`);
    }
    const sizeBytes = assertNonNegativeInteger(e.sizeBytes, `vault[${index}].sizeBytes`);
    const expectedPath = vaultManifestPath(sha256);
    if (path !== expectedPath) {
      throw new Error(
        `manifest "vault[${index}].path" must be the confined vault path for its hash (got "${path}")`,
      );
    }
    if (seenPaths.has(path)) {
      throw new Error(`manifest "vault" contains a duplicate path: "${path}"`);
    }
    if (seenHashes.has(sha256)) {
      throw new Error(`manifest "vault" contains a duplicate hash: "${sha256}"`);
    }
    seenPaths.add(path);
    seenHashes.add(sha256);
    return { path, sha256, sizeBytes };
  });

  const keyring =
    m.keyring === undefined || m.keyring === null ? null : parseKeyringEntry(m.keyring);

  return {
    formatVersion: FORMAT_VERSION,
    appVersion,
    createdAt,
    database: { fileName: dbFileName, sha256: dbSha256, sizeBytes: dbSizeBytes },
    encryption,
    vault,
    keyring,
  };
}

function readManifest(backupDir: string): Manifest {
  const raw = readFileSync(join(backupDir, MANIFEST_FILE_NAME), 'utf8');
  return parseManifest(raw);
}

function encryptionKeyFor(
  encryption: ManifestEncryption,
  passphrase: string | undefined,
): Buffer | null {
  if (encryption.algorithm === 'none') {
    return null;
  }
  if (!passphrase) {
    throw new Error('this backup is encrypted; a passphrase is required to restore it');
  }
  if (encryption.kdf !== 'scrypt') {
    throw new Error('unsupported key derivation function in backup manifest');
  }
  return deriveKey(passphrase, encryption.salt);
}

function writeFileOwnerOnly(path: string, data: Buffer): void {
  mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 });
  writeFileSync(path, data, { mode: 0o600 });
}

/**
 * Releases the backup's own pin inside a freshly written SQLite snapshot. The
 * snapshot is taken after the pin is inserted into the live database, so it
 * would otherwise carry that pin in its unreleased state; after a restore,
 * retention treats any unreleased pin as "a backup may still be reading" and
 * fails closed forever. Only the caller's pin is released here — any other pin
 * captured in the snapshot is left untouched so its semantics are preserved.
 * The connection is opened with a rollback journal (never WAL) so the release
 * is committed into the main database file before that file is hashed and
 * encrypted, leaving no sidecar `-wal`/`-shm` files behind.
 */
function releaseBackupPinInSnapshot(snapshotPath: string, pinId: string, releasedAt: string): void {
  const db = new Database(snapshotPath);
  try {
    db.pragma('journal_mode = DELETE');
    db.prepare('UPDATE backup_pin SET released_at = ? WHERE id = ?').run(releasedAt, pinId);
  } finally {
    db.close();
  }
}

/**
 * Builds a consistent backup directly into `options.outputDir` (which must
 * already exist and be empty). A backup pin is recorded in the live database
 * before the SQLite snapshot so retention defers physical blob removal for the
 * duration of the copy; the live pin is released in a `finally` only after every
 * vault blob has been copied, so a failure can never leave a stale pin behind.
 * Because the snapshot is taken while the pin is active, the backup's own pin is
 * released *inside* the snapshot before it is hashed and encrypted, so a
 * restored snapshot never reintroduces an unreleased pin that would block
 * retention. Each vault blob and the database file are recorded in a manifest
 * with their plaintext SHA-256 and byte size.
 */
async function buildBackup(options: CreateBackupOptions): Promise<BackupSummary> {
  const dbPath = databasePath(options.dataDir);
  const key = options.passphrase ? prepareEncryptionKey(options.passphrase) : null;
  const pinId = newId();

  const liveDb = openDatabase(dbPath);
  migrateWithBackup(liveDb, options.dataDir);
  liveDb
    .prepare('INSERT INTO backup_pin (id, started_at) VALUES (?, ?)')
    .run(pinId, new Date().toISOString());

  try {
    const snapshotPath = join(options.outputDir, DATABASE_FILE_NAME);
    await liveDb.backup(snapshotPath);

    // The snapshot is a byte-for-byte copy of the live database taken while our
    // pin was active, so it contains that pin in its unreleased state. Release
    // only our own pin inside the snapshot before it is hashed and published;
    // otherwise a restore would reintroduce an unreleased pin and retention
    // would fail closed forever. The live pin stays active until every vault
    // blob has been copied and is released in the `finally` below.
    releaseBackupPinInSnapshot(snapshotPath, pinId, new Date().toISOString());

    let hashes: string[];
    const snapshotDb = openDatabaseReadonly(snapshotPath);
    try {
      hashes = liveContentHashes(snapshotDb);
    } finally {
      snapshotDb.close();
    }

    const vaultEntries: ManifestVaultEntry[] = [];
    let vaultTotalBytes = 0;
    for (const hash of hashes) {
      const src = vaultBlobPath(options.dataDir, hash);
      if (!existsSync(src)) {
        throw new Error(
          `vault blob missing for content hash ${hash}: the vault and database are inconsistent`,
        );
      }
      const plain = readFileSync(src);
      const data = key ? encryptBytes(plain, key.key) : plain;
      const relative = vaultManifestPath(hash);
      writeFileOwnerOnly(join(options.outputDir, relative), data);
      vaultEntries.push({ path: relative, sha256: hash, sizeBytes: plain.length });
      vaultTotalBytes += plain.length;
    }

    const plainDb = readFileSync(snapshotPath);
    const dbHash = sha256Hex(plainDb);
    const dbSize = plainDb.length;
    if (key) {
      writeFileOwnerOnly(snapshotPath, encryptBytes(plainDb, key.key));
    }

    // The wrapped vault key only (never a usable key): without it a restored
    // backup cannot open any secret, so it is part of the backup.
    let keyring: ManifestVaultEntry | null = null;
    const keyringFile = keyringPath(options.dataDir);
    if (existsSync(keyringFile)) {
      const plain = readFileSync(keyringFile);
      const data = key ? encryptBytes(plain, key.key) : plain;
      writeFileOwnerOnly(join(options.outputDir, KEYRING_MANIFEST_PATH), data);
      keyring = { path: KEYRING_MANIFEST_PATH, sha256: sha256Hex(plain), sizeBytes: plain.length };
    }

    const manifest: Manifest = {
      formatVersion: FORMAT_VERSION,
      appVersion,
      createdAt: new Date().toISOString(),
      database: { fileName: DATABASE_FILE_NAME, sha256: dbHash, sizeBytes: dbSize },
      encryption: key
        ? {
            algorithm: 'aes-256-gcm',
            kdf: 'scrypt',
            salt: key.saltHex,
            n: SCRYPT_N,
            r: SCRYPT_R,
            p: SCRYPT_P,
          }
        : { algorithm: 'none' },
      vault: vaultEntries,
      keyring,
    };
    writeFileOwnerOnly(
      join(options.outputDir, MANIFEST_FILE_NAME),
      Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8'),
    );

    return {
      outputDir: options.outputDir,
      createdAt: manifest.createdAt,
      encrypted: key !== null,
      databaseSizeBytes: dbSize,
      vaultFileCount: vaultEntries.length,
      vaultTotalBytes,
    };
  } finally {
    // Always release the pin, even if the backup failed, so retention can never
    // be blocked by an abandoned pin left behind by a crashed backup.
    try {
      liveDb
        .prepare('UPDATE backup_pin SET released_at = ? WHERE id = ?')
        .run(new Date().toISOString(), pinId);
    } finally {
      liveDb.close();
    }
  }
}

/**
 * Creates a consistent backup of the database and vault. The backup is built in
 * a staging directory beside the requested destination and is published (moved
 * into place) only after it has been fully written and verified, so a failure
 * never leaves a half-written backup and never deletes unrelated user files.
 */
export async function createBackup(options: CreateBackupOptions): Promise<BackupSummary> {
  const dataDir = resolve(options.dataDir);
  const outputDir = resolve(options.outputDir);
  const dbPath = databasePath(dataDir);

  // Reject a missing source database rather than silently creating an empty one.
  if (!existsSync(dbPath)) {
    throw new Error(`source database not found at ${dbPath}; nothing to back up`);
  }

  // Reject output nested within dataDir, and dataDir nested within outputDir.
  if (isPathInside(outputDir, dataDir)) {
    throw new Error('output directory must not be nested inside the data directory');
  }
  if (isPathInside(dataDir, outputDir)) {
    throw new Error('data directory must not be nested inside the output directory');
  }

  // Refuse an existing destination; never delete a path the user already has.
  if (existsSync(outputDir)) {
    throw new Error(`output directory already exists at ${outputDir}; refusing to overwrite it`);
  }

  const parent = dirname(outputDir);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const stagingDir = mkdtempSync(join(parent, '.alter-ego-backup-'));
  let published = false;
  try {
    const summary = await buildBackup({
      dataDir,
      outputDir: stagingDir,
      ...(options.passphrase !== undefined ? { passphrase: options.passphrase } : {}),
    });
    // Verify the staged backup before publishing it under the requested name.
    verifyBackup({
      backupDir: stagingDir,
      dataDir,
      ...(options.passphrase !== undefined ? { passphrase: options.passphrase } : {}),
    });
    renameSync(stagingDir, outputDir);
    published = true;
    return { ...summary, outputDir };
  } finally {
    if (!published) {
      rmSync(stagingDir, { recursive: true, force: true });
    }
  }
}

/**
 * Verifies a backup without writing anything: every manifest entry is hashed
 * against its recorded plaintext SHA-256 and size, and the database snapshot is
 * checked so it references only vault blobs present in the backup (a mismatched
 * database/vault pair is rejected rather than silently mixed).
 */
export function verifyBackup(options: RestoreOptions): { valid: boolean } {
  const manifest = readManifest(options.backupDir);
  const key = encryptionKeyFor(manifest.encryption, options.passphrase);

  const vaultHashes = new Set<string>();
  for (const entry of manifest.vault) {
    const stored = readFileSync(join(options.backupDir, entry.path));
    const plain = key ? decryptBytes(stored, key) : stored;
    if (sha256Hex(plain) !== entry.sha256) {
      throw new Error(`vault entry ${entry.path} failed its hash check`);
    }
    if (plain.length !== entry.sizeBytes) {
      throw new Error(`vault entry ${entry.path} size mismatch`);
    }
    vaultHashes.add(entry.sha256);
  }

  if (manifest.keyring) {
    const stored = readFileSync(join(options.backupDir, manifest.keyring.path));
    const plain = key ? decryptBytes(stored, key) : stored;
    if (sha256Hex(plain) !== manifest.keyring.sha256) {
      throw new Error('keyring failed its hash check');
    }
    if (plain.length !== manifest.keyring.sizeBytes) {
      throw new Error('keyring size mismatch');
    }
  }

  const storedDb = readFileSync(join(options.backupDir, manifest.database.fileName));
  const plainDb = key ? decryptBytes(storedDb, key) : storedDb;
  if (sha256Hex(plainDb) !== manifest.database.sha256) {
    throw new Error('database snapshot failed its hash check');
  }
  if (plainDb.length !== manifest.database.sizeBytes) {
    throw new Error('database snapshot size mismatch');
  }

  // Inspect the (decrypted) database for a mismatched database/vault pair.
  const tmpDir = mkdtempSync(join(tmpdir(), 'alter-ego-verify-'));
  let missing: string[];
  try {
    const tmpPath = join(tmpDir, 'database.sqlite');
    writeFileSync(tmpPath, plainDb);
    const db = openDatabaseReadonly(tmpPath);
    try {
      const referenced = liveContentHashes(db);
      missing = referenced.filter((hash) => !vaultHashes.has(hash));
    } finally {
      db.close();
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
  if (missing.length > 0) {
    throw new Error(
      `backup is inconsistent: ${missing.length} vault blob(s) referenced by the database are missing from the backup`,
    );
  }

  return { valid: true };
}

/**
 * Verifies that a staged restore directory (which holds the *decrypted* files)
 * matches the manifest's plaintext hashes and sizes. This is the re-check that
 * runs just before the atomic swap so a partial write can never be published.
 */
function verifyStagedRestore(stagingDir: string, manifest: Manifest): void {
  const stagedDb = readFileSync(databasePath(stagingDir));
  if (sha256Hex(stagedDb) !== manifest.database.sha256) {
    throw new Error('staged database failed its hash check');
  }
  if (stagedDb.length !== manifest.database.sizeBytes) {
    throw new Error('staged database size mismatch');
  }
  for (const entry of manifest.vault) {
    const staged = readFileSync(vaultBlobPath(stagingDir, entry.sha256));
    if (sha256Hex(staged) !== entry.sha256) {
      throw new Error(`staged vault entry ${entry.path} failed its hash check`);
    }
    if (staged.length !== entry.sizeBytes) {
      throw new Error(`staged vault entry ${entry.path} size mismatch`);
    }
  }
  if (manifest.keyring) {
    const staged = readFileSync(join(stagingDir, manifest.keyring.path));
    if (sha256Hex(staged) !== manifest.keyring.sha256) {
      throw new Error('staged keyring failed its hash check');
    }
    if (staged.length !== manifest.keyring.sizeBytes) {
      throw new Error('staged keyring size mismatch');
    }
  }
}

/**
 * Restores a verified backup into the target data directory. The restore is
 * built in a staging directory beside the target and swapped into place only
 * after it has been written and re-verified, so a failure never leaves the live
 * state partially overwritten. An existing target directory is renamed aside
 * first and restored on rollback if the swap fails, and a restore over an
 * actively used database is rejected up front.
 */
export function restoreBackup(options: RestoreOptions): BackupSummary {
  verifyBackup(options);

  const manifest = readManifest(options.backupDir);
  const key = encryptionKeyFor(manifest.encryption, options.passphrase);

  const dataDir = resolve(options.dataDir);
  assertNoActiveProcess(dataDir);

  const parent = dirname(dataDir);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const stagingDir = mkdtempSync(join(parent, '.alter-ego-restore-'));

  try {
    const storedDb = readFileSync(join(options.backupDir, manifest.database.fileName));
    const plainDb = key ? decryptBytes(storedDb, key) : storedDb;
    writeFileOwnerOnly(databasePath(stagingDir), plainDb);

    let vaultTotalBytes = 0;
    for (const entry of manifest.vault) {
      const stored = readFileSync(join(options.backupDir, entry.path));
      const plain = key ? decryptBytes(stored, key) : stored;
      writeFileOwnerOnly(vaultBlobPath(stagingDir, entry.sha256), plain);
      vaultTotalBytes += plain.length;
    }

    if (manifest.keyring) {
      const stored = readFileSync(join(options.backupDir, manifest.keyring.path));
      const plain = key ? decryptBytes(stored, key) : stored;
      writeFileOwnerOnly(join(stagingDir, manifest.keyring.path), plain);
    }

    // Verify the staged restore is complete and consistent before swapping.
    verifyStagedRestore(stagingDir, manifest);

    const backupOfExisting = `${dataDir}.pre-restore-${newId()}`;
    const hadExisting = existsSync(dataDir);
    if (hadExisting) {
      renameSync(dataDir, backupOfExisting);
    }
    try {
      renameSync(stagingDir, dataDir);
    } catch (err) {
      // Roll back: restore the original directory if the swap failed.
      if (hadExisting) {
        renameSync(backupOfExisting, dataDir);
      }
      throw err;
    }
    if (hadExisting) {
      rmSync(backupOfExisting, { recursive: true, force: true });
    }

    return {
      outputDir: dataDir,
      createdAt: manifest.createdAt,
      encrypted: manifest.encryption.algorithm !== 'none',
      databaseSizeBytes: manifest.database.sizeBytes,
      vaultFileCount: manifest.vault.length,
      vaultTotalBytes,
    };
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }
}
