import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { Transform } from 'node:stream';
import type { TransformCallback } from 'node:stream';

export const OBJECT_MAGIC = 'AEO1';
export const OBJECT_VERSION = 0x01;
export const HEADER_LENGTH = 44;
export const CHUNK_SIZE = 65536;

const SALT_BYTES = 32;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const OBJECT_KDF_INFO = 'alter-ego object 1';

export type Purpose = 'documents' | 'vault';

const PURPOSE_BYTES: Record<Purpose, number> = {
  documents: 0x01,
  vault: 0x02,
};

export class ObjectCipherError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ObjectCipherError';
  }
}

function assertKey(key: Buffer): void {
  if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) {
    throw new ObjectCipherError(`object key must be ${KEY_BYTES} bytes`);
  }
}

function deriveFileKey(key: Buffer, salt: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', key, salt, OBJECT_KDF_INFO, KEY_BYTES));
}

function buildHeader(purpose: Purpose, salt: Buffer): Buffer {
  const header = Buffer.alloc(HEADER_LENGTH);
  header.write(OBJECT_MAGIC, 0, 'latin1');
  header.writeUInt8(OBJECT_VERSION, 4);
  header.writeUInt8(PURPOSE_BYTES[purpose], 5);
  header.writeUInt16BE(0, 6);
  salt.copy(header, 8);
  header.writeUInt32BE(CHUNK_SIZE, 40);
  return header;
}

function validateHeader(header: Buffer, expected: Purpose): Buffer {
  if (header.length !== HEADER_LENGTH) {
    throw new ObjectCipherError('invalid object header length');
  }
  if (header.subarray(0, 4).toString('latin1') !== OBJECT_MAGIC) {
    throw new ObjectCipherError('invalid object magic');
  }
  if (header[4] !== OBJECT_VERSION) {
    throw new ObjectCipherError('unsupported object version');
  }
  const purposeByte = header[5];
  if (purposeByte !== PURPOSE_BYTES[expected]) {
    throw new ObjectCipherError('object is not of the expected purpose');
  }
  if (header.readUInt32BE(40) !== CHUNK_SIZE) {
    throw new ObjectCipherError('unsupported object chunk size');
  }
  return header;
}

function buildNonce(index: number, isLast: boolean): Buffer {
  const nonce = Buffer.alloc(IV_BYTES);
  nonce.writeBigUInt64BE(BigInt(index), 0);
  if (isLast) {
    nonce.writeUInt32BE(1, 8);
  }
  return nonce;
}

function encryptChunk(
  key: Buffer,
  header: Buffer,
  plain: Buffer,
  index: number,
  isLast: boolean,
): Buffer {
  const cipher = createCipheriv('aes-256-gcm', key, buildNonce(index, isLast));
  cipher.setAAD(header);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([ciphertext, tag]);
}

function decryptChunk(
  key: Buffer,
  header: Buffer,
  payload: Buffer,
  index: number,
  isLast: boolean,
): Buffer {
  if (payload.length < TAG_BYTES) {
    throw new ObjectCipherError('chunk is shorter than its authentication tag');
  }
  const ciphertext = payload.subarray(0, payload.length - TAG_BYTES);
  const tag = payload.subarray(payload.length - TAG_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', key, buildNonce(index, isLast));
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new ObjectCipherError('chunk failed authentication');
  }
}

class EncryptTransform extends Transform {
  private headerPushed = false;
  private index = 0;
  private pending: Buffer = Buffer.alloc(0);
  private readonly fileKey: Buffer;
  private readonly header: Buffer;

  constructor(key: Buffer, purpose: Purpose) {
    super();
    assertKey(key);
    const salt = randomBytes(SALT_BYTES);
    this.header = buildHeader(purpose, salt);
    this.fileKey = deriveFileKey(key, salt);
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    try {
      this.pushHeader();
      this.pending = this.pending.length === 0 ? chunk : Buffer.concat([this.pending, chunk]);
      while (this.pending.length > CHUNK_SIZE) {
        const plain = this.pending.subarray(0, CHUNK_SIZE);
        this.pending = this.pending.subarray(CHUNK_SIZE);
        this.push(encryptChunk(this.fileKey, this.header, plain, this.index, false));
        this.index += 1;
      }
      callback();
    } catch (err) {
      callback(err instanceof Error ? err : new ObjectCipherError(String(err)));
    }
  }

  override _flush(callback: TransformCallback): void {
    try {
      this.pushHeader();
      this.push(encryptChunk(this.fileKey, this.header, this.pending, this.index, true));
      callback();
    } catch (err) {
      callback(err instanceof Error ? err : new ObjectCipherError(String(err)));
    }
  }

  private pushHeader(): void {
    if (!this.headerPushed) {
      this.push(this.header);
      this.headerPushed = true;
    }
  }
}

class DecryptTransform extends Transform {
  private buffer: Buffer = Buffer.alloc(0);
  private index = 0;
  private headerRead = false;
  private fileKey: Buffer | null = null;
  private header: Buffer | null = null;
  private readonly key: Buffer;
  private readonly expected: Purpose;

  constructor(key: Buffer, expected: Purpose) {
    super();
    assertKey(key);
    this.key = key;
    this.expected = expected;
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    try {
      this.process();
      callback();
    } catch (err) {
      callback(err instanceof Error ? err : new ObjectCipherError(String(err)));
    }
  }

  override _flush(callback: TransformCallback): void {
    try {
      if (!this.headerRead) {
        throw new ObjectCipherError('truncated object header');
      }
      if (this.buffer.length === 0) {
        throw new ObjectCipherError('missing last chunk');
      }
      if (this.buffer.length < TAG_BYTES) {
        throw new ObjectCipherError('chunk is shorter than its authentication tag');
      }
      const plain = this.decryptChunk(this.buffer, true);
      this.buffer = Buffer.alloc(0);
      this.push(plain);
      callback();
    } catch (err) {
      callback(err instanceof Error ? err : new ObjectCipherError(String(err)));
    }
  }

  private process(): void {
    if (!this.headerRead) {
      if (this.buffer.length < HEADER_LENGTH) {
        return;
      }
      const header = this.buffer.subarray(0, HEADER_LENGTH);
      this.buffer = this.buffer.subarray(HEADER_LENGTH);
      this.header = validateHeader(header, this.expected);
      this.fileKey = deriveFileKey(this.key, this.header.subarray(8, 8 + SALT_BYTES));
      this.headerRead = true;
    }

    while (this.buffer.length > CHUNK_SIZE + TAG_BYTES) {
      const payload = this.buffer.subarray(0, CHUNK_SIZE + TAG_BYTES);
      this.buffer = this.buffer.subarray(CHUNK_SIZE + TAG_BYTES);
      const plain = this.decryptChunk(payload, false);
      this.push(plain);
      this.index += 1;
    }
  }

  private decryptChunk(payload: Buffer, isLast: boolean): Buffer {
    const fileKey = this.fileKey;
    const header = this.header;
    if (fileKey === null || header === null) {
      throw new ObjectCipherError('object header not read yet');
    }
    return decryptChunk(fileKey, header, payload, this.index, isLast);
  }
}

/** Encrypts an object in bounded memory. Writes a 44-byte header then 64 KiB GCM chunks. */
export function encryptStream(key: Buffer, purpose: Purpose): Transform {
  return new EncryptTransform(key, purpose);
}

/**
 * Decrypts an object in bounded memory. Yields a chunk only after its tag
 * checks. Fails with `ObjectCipherError` on a wrong magic/version/purpose/chunk
 * size, any changed byte, a missing last chunk, trailing data, or a truncated chunk. The
 * caller names the purpose it expects; an object of the other purpose is refused.
 */
export function decryptStream(key: Buffer, expected: Purpose): Transform {
  return new DecryptTransform(key, expected);
}
