import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { ObjectStore, ObjectStoreError, createKeyring } from '../src';

const SMALL = { n: 1024, r: 8, p: 1 };

let dir: string;
let store: ObjectStore;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-objects-'));
  const { keys } = createKeyring('a passphrase', SMALL);
  store = new ObjectStore(dir, keys);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function collect(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', resolve);
    stream.on('error', reject);
  });
  return Buffer.concat(chunks);
}

function countFiles(root: string): number {
  const names = readdirSync(root, { withFileTypes: true });
  let total = 0;
  for (const entry of names) {
    const p = join(root, entry.name);
    if (entry.isDirectory()) {
      total += countFiles(p);
    } else {
      total += 1;
    }
  }
  return total;
}

describe('object-store', () => {
  it('stores identical content once under the same id', async () => {
    const a = await store.put(Readable.from([Buffer.from('same content')]), 'documents');
    const b = await store.put(Readable.from([Buffer.from('same content')]), 'documents');

    expect(a.id).toBe(b.id);
    expect(a.sha256).toBe(b.sha256);
    expect(a.size).toBe(12);
    expect(countFiles(join(dir, 'objects'))).toBe(1);
    expect(existsSync(join(dir, 'objects', a.id.slice(0, 2), a.id))).toBe(true);
  });

  it('gives the same content different ids for documents and the vault', async () => {
    const doc = await store.put(Readable.from([Buffer.from('same content')]), 'documents');
    const vault = await store.put(Readable.from([Buffer.from('same content')]), 'vault');

    expect(doc.sha256).toBe(vault.sha256);
    expect(doc.id).not.toBe(vault.id);
    expect(countFiles(join(dir, 'objects'))).toBe(2);
  });

  it('opens an object back to its plaintext', async () => {
    const plain = Buffer.from('round trip');
    const stored = await store.put(Readable.from([plain]), 'documents');
    expect((await collect(store.open(stored.id, 'documents'))).equals(plain)).toBe(true);
  });

  it('verifies an object and rejects corrupted or missing objects', async () => {
    const stored = await store.put(Readable.from([Buffer.from('verify me')]), 'documents');
    expect(await store.verify(stored.id, 'documents')).toBe(true);

    const filePath = join(dir, 'objects', stored.id.slice(0, 2), stored.id);
    const data = readFileSync(filePath);
    data[data.length - 1] = (data[data.length - 1] ?? 0) ^ 0xff;
    writeFileSync(filePath, data);
    expect(await store.verify(stored.id, 'documents')).toBe(false);
    expect(await store.verify('f'.repeat(64), 'documents')).toBe(false);
  });

  it('refuses an object opened under the wrong purpose', async () => {
    const stored = await store.put(Readable.from([Buffer.from('vault only')]), 'vault');
    await expect(collect(store.open(stored.id, 'documents'))).rejects.toThrow();
  });

  it('removes an object and validates ids before any path is built', async () => {
    const stored = await store.put(Readable.from([Buffer.from('delete me')]), 'documents');
    store.remove(stored.id);
    expect(existsSync(join(dir, 'objects', stored.id.slice(0, 2), stored.id))).toBe(false);

    expect(() => store.open('../../etc/passwd', 'documents')).toThrow(ObjectStoreError);
    expect(() => store.remove('not-an-id')).toThrow(ObjectStoreError);
  });

  it('uses owner-only permissions for object files', async () => {
    const stored = await store.put(Readable.from([Buffer.from('permissions')]), 'documents');
    const filePath = join(dir, 'objects', stored.id.slice(0, 2), stored.id);
    expect(statSync(filePath).mode & 0o777).toBe(0o600);
  });

  it('streams 200 MiB through put and open without holding it in memory', async () => {
    const size = 200 * 1024 * 1024;
    const chunk = Buffer.alloc(1024 * 1024, 0x41);
    function* source() {
      let remaining = size;
      while (remaining > 0) {
        const n = Math.min(chunk.length, remaining);
        yield n === chunk.length ? chunk : chunk.subarray(0, n);
        remaining -= n;
      }
    }

    if (typeof global.gc === 'function') {
      global.gc();
    }
    const before = process.memoryUsage().heapUsed;

    const stored = await store.put(Readable.from(source()), 'documents');
    const opened = store.open(stored.id, 'documents');
    let total = 0;
    await new Promise<void>((resolve, reject) => {
      opened.on('data', (part: Buffer) => {
        total += part.length;
      });
      opened.on('end', resolve);
      opened.on('error', reject);
    });

    expect(total).toBe(size);
    expect(stored.size).toBe(size);

    if (typeof global.gc === 'function') {
      global.gc();
    }
    const after = process.memoryUsage().heapUsed;
    expect(after - before).toBeLessThan(64 * 1024 * 1024);
  });
});

describe('object store edges', () => {
  it('says the vault is locked when its key is absent', async () => {
    const { keys } = createKeyring('a passphrase', SMALL);
    const documentsOnly = new ObjectStore(dir, { documents: keys.documents });
    await expect(documentsOnly.put(Readable.from([Buffer.from('x')]), 'vault')).rejects.toThrow(
      /vault is locked/,
    );
    const stored = await documentsOnly.put(Readable.from([Buffer.from('x')]), 'documents');
    expect((await collect(documentsOnly.open(stored.id, 'documents'))).toString()).toBe('x');
  });

  it('passes a read error of the file on as an error, never as a clean end', async () => {
    const stored = await store.put(Readable.from([Buffer.from('some text')]), 'documents');
    const stream = store.open(stored.id, 'documents');
    // The file opens lazily, so removing it now makes the read itself fail.
    store.remove(stored.id);
    await expect(collect(stream)).rejects.toThrow();
  });
});
