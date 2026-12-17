import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, rmSync, chmodSync, renameSync } from 'node:fs';
import { stat, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const HASH_RE = /^[0-9a-f]{64}$/;

/**
 * Content-addressed blob storage for the private vault. Original files are
 * stored by SHA-256 hash (deduplicating identical bytes) under the installation
 * state directory, with restrictive permissions. Logical file names live in the
 * database, never in the filesystem path, so traversal is prevented by design.
 */
export class VaultStore {
  constructor(private readonly vaultRoot: string) {}

  /** Rejects any logical file name that could escape the vault. */
  static sanitizeRelativePath(name: string): string {
    if (name.length === 0) {
      throw new Error('file name must not be empty');
    }
    if (name.includes('\0')) {
      throw new Error('file name must not contain null bytes');
    }
    // Control characters are reserved: retired (deleted) records use them in their stored name.
    if ([...name].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f)) {
      throw new Error('file name must not contain control characters');
    }
    const normalized = path.posix.normalize(name);
    if (normalized.startsWith('/') || normalized.startsWith('..') || normalized === '..') {
      throw new Error('file name must be a relative path without traversal');
    }
    if (/^[a-zA-Z]:/.test(normalized)) {
      throw new Error('file name must not be an absolute path');
    }
    if (normalized.includes('/../') || normalized.endsWith('/..')) {
      throw new Error('file name must not contain path traversal');
    }
    return normalized;
  }

  private ensureDirs(): void {
    mkdirSync(this.vaultRoot, { recursive: true, mode: 0o700 });
    mkdirSync(path.join(this.vaultRoot, 'blobs'), { recursive: true, mode: 0o700 });
    chmodSync(this.vaultRoot, 0o700);
  }

  private blobPath(hash: string): string {
    if (!HASH_RE.test(hash)) {
      throw new Error('invalid content hash');
    }
    const dir = path.join(this.vaultRoot, 'blobs', hash.slice(0, 2));
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    return path.join(dir, hash);
  }

  /** Hashes and stores a buffer, returning the content hash. Idempotent. */
  async storeBuffer(buffer: Buffer): Promise<{ contentHash: string; sizeBytes: number }> {
    const hash = createHash('sha256').update(buffer).digest('hex');
    const target = this.blobPath(hash);
    if (!existsSync(target)) {
      await writeFile(target, buffer, { mode: 0o600 });
      chmodSync(target, 0o600);
    }
    return { contentHash: hash, sizeBytes: buffer.length };
  }

  /**
   * Hashes and moves an already-written temporary file (from a streaming
   * upload) into the content-addressed vault, streaming the hash so memory
   * stays bounded. Returns the hash and byte size.
   */
  async storeTempFile(tempPath: string): Promise<{ contentHash: string; sizeBytes: number }> {
    const fileStat = await stat(tempPath);
    const hash = await new Promise<string>((resolve, reject) => {
      const h = createHash('sha256');
      const stream = createReadStream(tempPath);
      stream.on('data', (chunk) => h.update(chunk));
      stream.on('error', reject);
      stream.on('end', () => resolve(h.digest('hex')));
    });
    const target = this.blobPath(hash);
    if (!existsSync(target)) {
      renameSync(tempPath, target);
      chmodSync(target, 0o600);
    } else {
      rmSync(tempPath, { force: true });
    }
    return { contentHash: hash, sizeBytes: fileStat.size };
  }

  /** Returns the absolute path to a stored blob, or null if absent. */
  blobPathIfExists(hash: string): string | null {
    if (!HASH_RE.test(hash)) {
      return null;
    }
    const target = path.join(this.vaultRoot, 'blobs', hash.slice(0, 2), hash);
    return existsSync(target) ? target : null;
  }

  /** Opens a stored blob for reading (download). */
  async openBlob(hash: string): Promise<Buffer | null> {
    if (!HASH_RE.test(hash)) {
      return null;
    }
    const target = path.join(this.vaultRoot, 'blobs', hash.slice(0, 2), hash);
    try {
      return await readFile(target);
    } catch {
      return null;
    }
  }

  /** Physically removes a blob. Governed by the retention policy at call sites. */
  deleteBlob(hash: string): void {
    if (!HASH_RE.test(hash)) {
      return;
    }
    rmSync(path.join(this.vaultRoot, 'blobs', hash.slice(0, 2), hash), { force: true });
  }
}
