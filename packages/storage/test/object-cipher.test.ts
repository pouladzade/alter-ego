import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { CHUNK_SIZE, HEADER_LENGTH, decryptStream, encryptStream, type Purpose } from '../src';

const key = randomBytes(32);
const otherKey = randomBytes(32);

async function encrypt(
  plain: Buffer,
  purpose: Purpose = 'documents',
  k: Buffer = key,
): Promise<Buffer> {
  const enc = encryptStream(k, purpose);
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    enc.on('data', (chunk: Buffer) => chunks.push(chunk));
    enc.on('end', resolve);
    enc.on('error', reject);
    enc.end(plain);
  });
  return Buffer.concat(chunks);
}

async function decrypt(
  data: Buffer,
  k: Buffer = key,
  purpose: Purpose = 'documents',
): Promise<Buffer> {
  const dec = decryptStream(k, purpose);
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    dec.on('data', (chunk: Buffer) => chunks.push(chunk));
    dec.on('end', resolve);
    dec.on('error', reject);
    dec.end(data);
  });
  return Buffer.concat(chunks);
}

async function expectFailure(
  data: Buffer,
  k: Buffer = key,
  purpose: Purpose = 'documents',
): Promise<void> {
  const dec = decryptStream(k, purpose);
  await new Promise<void>((resolve, reject) => {
    dec.on('error', () => resolve());
    dec.on('end', () => reject(new Error('expected decryption to fail')));
    dec.resume();
    dec.end(data);
  });
}

function patterned(size: number): Buffer {
  const buf = Buffer.allocUnsafe(size);
  for (let i = 0; i < buf.length; i += 1) {
    buf[i] = i % 251;
  }
  return buf;
}

describe('object-cipher', () => {
  const sizes = [0, 1, CHUNK_SIZE, CHUNK_SIZE + 1, 3 * 1024 * 1024];
  for (const size of sizes) {
    it(`round-trips ${size} bytes`, async () => {
      const plain = patterned(size);
      const encrypted = await encrypt(plain);
      expect(encrypted.length).toBe(
        HEADER_LENGTH + plain.length + Math.ceil((plain.length || 1) / CHUNK_SIZE) * 16,
      );
      expect((await decrypt(encrypted)).equals(plain)).toBe(true);
    });
  }

  it('associates the header with magic, version and chunk size', async () => {
    const encrypted = await encrypt(Buffer.from('hello'));
    expect(encrypted.subarray(0, 4).toString('latin1')).toBe('AEO1');
    expect(encrypted[4]).toBe(0x01);
    expect(encrypted.readUInt32BE(40)).toBe(CHUNK_SIZE);
  });

  it('refuses an invalid header byte', async () => {
    const blob = await encrypt(patterned(CHUNK_SIZE + 10));
    const badMagic = Buffer.from(blob);
    badMagic[0] = 0x58;
    await expectFailure(badMagic);

    const badSalt = Buffer.from(blob);
    badSalt[10] = (badSalt[10] ?? 0) ^ 0xff;
    await expectFailure(badSalt);

    const badPurpose = Buffer.from(blob);
    badPurpose[5] = 0x03;
    await expectFailure(badPurpose);
  });

  it('refuses a changed byte in a middle chunk, a tag, or the last chunk', async () => {
    const size = CHUNK_SIZE * 2 + 100;
    const blob = await encrypt(patterned(size));

    const middle = Buffer.from(blob);
    middle[HEADER_LENGTH + 100] = (middle[HEADER_LENGTH + 100] ?? 0) ^ 0xff;
    await expectFailure(middle);

    // chunk 0's tag starts right after its 64 KiB ciphertext.
    const tag = Buffer.from(blob);
    tag[HEADER_LENGTH + CHUNK_SIZE] = (tag[HEADER_LENGTH + CHUNK_SIZE] ?? 0) ^ 0xff;
    await expectFailure(tag);

    // last chunk begins after header + two full chunks (ciphertext + tag each).
    const lastChunkOffset = HEADER_LENGTH + (CHUNK_SIZE + 16) * 2;
    const last = Buffer.from(blob);
    last[lastChunkOffset] = (last[lastChunkOffset] ?? 0) ^ 0xff;
    await expectFailure(last);
  });

  it('refuses two swapped chunks', async () => {
    const size = CHUNK_SIZE * 2;
    const blob = await encrypt(patterned(size));
    const full = CHUNK_SIZE + 16;
    const header = blob.subarray(0, HEADER_LENGTH);
    const c0 = blob.subarray(HEADER_LENGTH, HEADER_LENGTH + full);
    const c1 = blob.subarray(HEADER_LENGTH + full, HEADER_LENGTH + full * 2);
    await expectFailure(Buffer.concat([header, c1, c0]));
  });

  it('refuses a missing last chunk and a chunk shorter than its tag', async () => {
    const blob = await encrypt(patterned(CHUNK_SIZE + 10));

    // Header only: nothing after the header means the last chunk is missing.
    await expectFailure(blob.subarray(0, HEADER_LENGTH));

    // A few stray bytes after the header are shorter than a GCM tag.
    await expectFailure(blob.subarray(0, HEADER_LENGTH + 5));
  });

  it('refuses trailing data after the last chunk', async () => {
    const blob = await encrypt(patterned(10));
    await expectFailure(Buffer.concat([blob, Buffer.from([0x01])]));
  });

  it('keeps documents and vault apart', async () => {
    const plain = Buffer.from('secret');
    const byDocuments = await encrypt(plain, 'documents', key);
    const byVault = await encrypt(plain, 'vault', otherKey);

    expect((await decrypt(byVault, otherKey, 'vault')).equals(plain)).toBe(true);
    await expectFailure(byDocuments, otherKey);
    await expectFailure(byVault, key);
  });

  it('refuses an object of the other purpose even with the right key', async () => {
    const blob = await encrypt(Buffer.from('secret'), 'vault', key);
    await expectFailure(blob, key, 'documents');
    expect((await decrypt(blob, key, 'vault')).toString()).toBe('secret');
  });
});
