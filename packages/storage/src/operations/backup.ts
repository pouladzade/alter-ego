import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appVersion } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { openDatabase, openDatabaseReadonly } from '../database';
import { newId } from '../id';
import { runMigrations } from '../migrate';
import { allMigrations } from '../migrations';

const MANIFEST_FILE_NAME = 'manifest.json';
const DATABASE_FILE_NAME = 'database.sqlite';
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

function vaultBlobRoot(dataDir: string): string {
  return join(dataDir, 'vault', 'blobs');
}

function vaultBlobPath(dataDir: string, hash: string): string {
  return join(vaultBlobRoot(dataDir), hash.slice(0, 2), hash);
}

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

function readManifest(backupDir: string): Manifest {
  const raw = readFileSync(join(backupDir, MANIFEST_FILE_NAME), 'utf8');
  const parsed = JSON.parse(raw) as Manifest;
  if (parsed.formatVersion !== FORMAT_VERSION) {
    throw new Error(`unsupported backup format version: ${parsed.formatVersion}`);
  }
  return parsed;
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
 * Creates a consistent backup of the database and vault. A backup pin is
 * recorded in the live database before the SQLite snapshot so the retention
 * cleanup defers physical blob removal for the duration of the copy; the pin is
 * released when the manifest is complete. Each vault blob and the database file
 * are recorded in a manifest with their plaintext SHA-256 and byte size.
 */
export async function createBackup(options: CreateBackupOptions): Promise<BackupSummary> {
  const dbPath = databasePath(options.dataDir);
  rmSync(options.outputDir, { recursive: true, force: true });
  mkdirSync(options.outputDir, { recursive: true, mode: 0o700 });

  const key = options.passphrase ? prepareEncryptionKey(options.passphrase) : null;
  const pinId = newId();

  const liveDb = openDatabase(dbPath);
  runMigrations(liveDb, allMigrations);
  liveDb
    .prepare('INSERT INTO backup_pin (id, started_at) VALUES (?, ?)')
    .run(pinId, new Date().toISOString());

  let snapshotPath: string;
  try {
    snapshotPath = join(options.outputDir, DATABASE_FILE_NAME);
    await liveDb.backup(snapshotPath);
  } finally {
    liveDb.close();
  }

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
    const relative = join('vault', hash.slice(0, 2), hash);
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
  };
  writeFileOwnerOnly(
    join(options.outputDir, MANIFEST_FILE_NAME),
    Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8'),
  );

  const releaseDb = openDatabase(dbPath);
  releaseDb
    .prepare('UPDATE backup_pin SET released_at = ? WHERE id = ?')
    .run(new Date().toISOString(), pinId);
  releaseDb.close();

  return {
    outputDir: options.outputDir,
    createdAt: manifest.createdAt,
    encrypted: key !== null,
    databaseSizeBytes: dbSize,
    vaultFileCount: vaultEntries.length,
    vaultTotalBytes,
  };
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

  const storedDb = readFileSync(join(options.backupDir, manifest.database.fileName));
  const plainDb = key ? decryptBytes(storedDb, key) : storedDb;
  if (sha256Hex(plainDb) !== manifest.database.sha256) {
    throw new Error('database snapshot failed its hash check');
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
 * Restores a verified backup into the target data directory. Verification runs
 * first and only reads the backup; the live directory is modified only after a
 * valid, internally consistent backup has been confirmed.
 */
export function restoreBackup(options: RestoreOptions): BackupSummary {
  verifyBackup(options);

  const manifest = readManifest(options.backupDir);
  const key = encryptionKeyFor(manifest.encryption, options.passphrase);

  mkdirSync(options.dataDir, { recursive: true, mode: 0o700 });

  const storedDb = readFileSync(join(options.backupDir, manifest.database.fileName));
  const plainDb = key ? decryptBytes(storedDb, key) : storedDb;
  writeFileOwnerOnly(databasePath(options.dataDir), plainDb);
  // Drop stale WAL/SHM sidecars so the restored database starts clean.
  rmSync(`${databasePath(options.dataDir)}-wal`, { force: true });
  rmSync(`${databasePath(options.dataDir)}-shm`, { force: true });

  let vaultTotalBytes = 0;
  for (const entry of manifest.vault) {
    const stored = readFileSync(join(options.backupDir, entry.path));
    const plain = key ? decryptBytes(stored, key) : stored;
    writeFileOwnerOnly(vaultBlobPath(options.dataDir, entry.sha256), plain);
    vaultTotalBytes += plain.length;
  }

  return {
    outputDir: options.dataDir,
    createdAt: manifest.createdAt,
    encrypted: manifest.encryption.algorithm !== 'none',
    databaseSizeBytes: manifest.database.sizeBytes,
    vaultFileCount: manifest.vault.length,
    vaultTotalBytes,
  };
}
