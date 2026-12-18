import { createHash, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
} from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { decryptStream, encryptStream } from './object-cipher';
import type { Purpose } from './object-cipher';

const ID_RE = /^[0-9a-f]{64}$/;
const ID_KDF_INFO_PREFIX = 'alter-ego object id 1|';
const KEY_BYTES = 32;

export interface StoredObject {
  id: string;
  sha256: string;
  size: number;
}

export class ObjectStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ObjectStoreError';
  }
}

/**
 * Content-addressed encrypted object storage. Original bytes become one
 * encrypted file under `objects/<first 2 hex>/<id>`; the live id is a keyed
 * HMAC of the plaintext (different for documents and the vault), so the store
 * deduplicates without ever holding a whole object in memory.
 */
export class ObjectStore {
  private readonly objectsRoot: string;
  private readonly stagingRoot: string;

  constructor(
    dataDir: string,
    /** The vault key is absent while the vault is locked. */
    private readonly keys: Partial<Record<Purpose, Buffer>>,
  ) {
    this.objectsRoot = path.join(dataDir, 'objects');
    this.stagingRoot = path.join(dataDir, 'staging');
  }

  private assertId(id: string): void {
    if (!ID_RE.test(id)) {
      throw new ObjectStoreError('invalid object id');
    }
  }

  private objectPathNoCreate(id: string): string {
    this.assertId(id);
    return path.join(this.objectsRoot, id.slice(0, 2), id);
  }

  private objectPathForWrite(id: string): string {
    const filePath = this.objectPathNoCreate(id);
    const dir = path.dirname(filePath);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    return filePath;
  }

  private keyFor(purpose: Purpose): Buffer {
    const key = this.keys[purpose];
    if (key === undefined) {
      throw new ObjectStoreError(
        purpose === 'vault' ? 'the vault is locked' : 'documents are locked',
      );
    }
    return key;
  }

  /** The plaintext of a file; a read error of the file becomes an error of the result. */
  private decrypted(filePath: string, purpose: Purpose): Readable {
    const file = createReadStream(filePath);
    const plain = decryptStream(this.keyFor(purpose), purpose);
    file.on('error', (err) => plain.destroy(err));
    plain.on('close', () => file.destroy());
    return file.pipe(plain);
  }

  /**
   * Encrypts `source` into `staging/` while computing the id, the plain SHA-256
   * and the size in one pass, then flushes and renames it into place. Identical
   * content is stored once: if the id already exists the temp file is deleted.
   */
  async put(source: Readable, purpose: Purpose): Promise<StoredObject> {
    const key = this.keyFor(purpose);
    const idKey = deriveIdKey(key, purpose);
    const hmac = createHmac('sha256', idKey);
    const sha = createHash('sha256');
    let size = 0;

    mkdirSync(this.stagingRoot, { recursive: true, mode: 0o700 });
    chmodSync(this.stagingRoot, 0o700);
    const tempPath = path.join(this.stagingRoot, `object-${randomBytes(12).toString('hex')}.tmp`);

    const meter = new PassThrough();
    meter.on('data', (chunk: Buffer) => {
      hmac.update(chunk);
      sha.update(chunk);
      size += chunk.length;
    });

    const out = createWriteStream(tempPath, { mode: 0o600 });
    try {
      await pipeline(source, meter, encryptStream(key, purpose), out);
    } catch (err) {
      rmSync(tempPath, { force: true });
      throw err;
    }

    const id = hmac.digest('hex');
    const sha256 = sha.digest('hex');

    const fd = openSync(tempPath, 'r+');
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }

    const finalPath = this.objectPathForWrite(id);
    if (existsSync(finalPath)) {
      rmSync(tempPath, { force: true });
      return { id, sha256, size };
    }
    try {
      renameSync(tempPath, finalPath);
    } catch (err) {
      rmSync(tempPath, { force: true });
      throw err;
    }
    chmodSync(finalPath, 0o600);
    syncDirectory(path.dirname(finalPath));
    return { id, sha256, size };
  }

  /**
   * Streams the decrypted plaintext. A failed check is an error on the stream:
   * the caller must not use the data before the stream ends without an error.
   */
  open(id: string, purpose: Purpose): Readable {
    const filePath = this.objectPathNoCreate(id);
    if (!existsSync(filePath)) {
      throw new ObjectStoreError('object not found');
    }
    return this.decrypted(filePath, purpose);
  }

  /** Reads everything and checks that the decrypted content hashes to `id`. */
  async verify(id: string, purpose: Purpose): Promise<boolean> {
    const key = this.keyFor(purpose);
    const idKey = deriveIdKey(key, purpose);
    const hmac = createHmac('sha256', idKey);
    const filePath = this.objectPathNoCreate(id);
    if (!existsSync(filePath)) {
      return false;
    }

    try {
      const stream = this.decrypted(filePath, purpose);
      await new Promise<void>((resolve, reject) => {
        stream.on('data', (chunk: Buffer) => {
          hmac.update(chunk);
        });
        stream.on('error', reject);
        stream.on('end', resolve);
      });
    } catch {
      return false;
    }
    return hmac.digest('hex') === id;
  }

  /** Physically removes an object; the id is validated before any path is built. */
  remove(id: string): void {
    rmSync(this.objectPathNoCreate(id), { force: true });
  }
}

function deriveIdKey(key: Buffer, purpose: Purpose): Buffer {
  return Buffer.from(
    hkdfSync('sha256', key, Buffer.alloc(0), `${ID_KDF_INFO_PREFIX}${purpose}`, KEY_BYTES),
  );
}

/** Makes a rename in this directory survive a power cut. */
export function syncDirectory(dir: string): void {
  const fd = openSync(dir, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
