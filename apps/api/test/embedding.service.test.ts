import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  allMigrations,
  EmbeddingRepository,
  openDatabase,
  runMigrations,
  SearchRepository,
  VaultRepository,
} from '@alter-ego/storage';
import type { DatabaseConnection } from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { EmbeddingService } from '../src/embeddings/embedding.service';
import type { Embedder } from '../src/embeddings/e5-embedder';
import type { EmbeddingModelStore } from '../src/embeddings/model-store';
import { RetrievalService } from '../src/retrieval/retrieval.service';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

/** Two-dimensional toy "meaning": cats vs taxes, padded to the tests' needs. */
function vectorFor(text: string): Float32Array {
  const t = text.toLowerCase();
  const cat = /cat|katze|feline/.test(t) ? 1 : 0;
  const tax = /tax|steuer/.test(t) ? 1 : 0;
  const norm = Math.hypot(cat, tax) || 1;
  return Float32Array.from([cat / norm, tax / norm]);
}

const fakeEmbedder: Embedder = {
  embedPassages: (texts) => Promise.resolve(texts.map(vectorFor)),
  embedQuery: (text) => Promise.resolve(vectorFor(text)),
};

function fakeStore(initiallyOk: boolean): EmbeddingModelStore {
  let ok = initiallyOk;
  return {
    directory: '/unused',
    verify: () => Promise.resolve(ok ? { ok: true } : { ok: false, reason: 'x is missing' }),
    download: (onProgress: (r: number, t: number) => void) => {
      onProgress(5, 10);
      ok = true;
      return Promise.resolve();
    },
  } as unknown as EmbeddingModelStore;
}

let db: DatabaseConnection;
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-embedsvc-'));
  db = openDatabase(join(dir, 'test.sqlite'));
  runMigrations(db, allMigrations);
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function ingest(path: string, text: string): void {
  const vault = new VaultRepository(db);
  const file = vault.createVaultFile(path);
  const hash = createHash('sha256').update(text).digest('hex');
  const version = vault.addVersion(file.id, {
    contentHash: hash,
    mimeType: 'text/plain',
    sizeBytes: text.length,
    origin: 'uploaded',
  });
  const documentId = vault.createDocument(version.id, 'text/plain');
  vault.addPage(documentId, 1, hash);
  vault.addPassage({
    documentId,
    vaultFileVersionId: version.id,
    pageNo: 1,
    startOffset: 0,
    endOffset: text.length,
    text,
    textHash: hash,
  });
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !check(); i += 1) await new Promise((r) => setTimeout(r, 20));
  expect(check()).toBe(true);
}

describe('EmbeddingService', () => {
  it('stays missing without a model and keeps keyword search working', async () => {
    ingest('a.txt', 'Die Katze schläft auf dem Sofa');
    const repo = new EmbeddingRepository(db);
    const service = new EmbeddingService(repo, fakeStore(false), () =>
      Promise.resolve(fakeEmbedder),
    );
    await service.refreshState();
    expect(service.status(OWNER).state).toBe('missing');
    expect(service.capability().available).toBe(false);

    const retrieval = new RetrievalService(
      new SearchRepository(db),
      undefined as never,
      undefined as never,
      service,
    );
    const hits = await retrieval.search(OWNER, 'Katze');
    expect(hits.map((h) => h.relativePath)).toEqual(['a.txt']);
    expect(retrieval.vectorCapability().available).toBe(false);
  });

  it('downloads, indexes in the background and finds passages by meaning across languages', async () => {
    ingest('cats.txt', 'Die Katze schläft auf dem Sofa');
    ingest('tax.txt', 'Die Steuererklärung ist fällig');
    const repo = new EmbeddingRepository(db);
    const service = new EmbeddingService(repo, fakeStore(false), () =>
      Promise.resolve(fakeEmbedder),
    );
    await service.refreshState();

    service.startDownload(OWNER);
    expect(service.status(OWNER).state).toBe('downloading');
    await until(() => service.status(OWNER).state === 'ready');
    await until(() => service.status(OWNER).embedded === 2 && !service.status(OWNER).indexing);

    const retrieval = new RetrievalService(
      new SearchRepository(db),
      undefined as never,
      undefined as never,
      service,
    );
    // "feline" shares no word with the German passage: only the vector finds it.
    const hits = await retrieval.search(OWNER, 'feline');
    expect(hits[0]?.relativePath).toBe('cats.txt');
    expect(retrieval.vectorCapability().available).toBe(true);
  });

  it('offers no meaning matches below the similarity cut-off', async () => {
    ingest('tax.txt', 'Die Steuererklärung ist fällig');
    const repo = new EmbeddingRepository(db);
    const service = new EmbeddingService(repo, fakeStore(true), () =>
      Promise.resolve(fakeEmbedder),
    );
    await service.refreshState();
    service.kick();
    await until(() => service.status(OWNER).embedded === 1);
    const retrieval = new RetrievalService(
      new SearchRepository(db),
      undefined as never,
      undefined as never,
      service,
    );
    // "feline" points at cats, orthogonal to the only (tax) passage: score 0.
    expect(await retrieval.search(OWNER, 'feline')).toEqual([]);
  });

  it('indexes passages added later and rebuilds on request', async () => {
    const repo = new EmbeddingRepository(db);
    const service = new EmbeddingService(repo, fakeStore(true), () =>
      Promise.resolve(fakeEmbedder),
    );
    await service.refreshState();
    expect(service.isReady()).toBe(true);

    ingest('late.txt', 'tax return');
    service.kick();
    await until(() => service.status(OWNER).embedded === 1);

    service.rebuild(OWNER);
    await until(() => service.status(OWNER).embedded === 1 && !service.status(OWNER).indexing);
  });

  it('reports an error state and falls back when the model cannot load', async () => {
    ingest('a.txt', 'cat');
    const repo = new EmbeddingRepository(db);
    const service = new EmbeddingService(repo, fakeStore(true), () =>
      Promise.reject(new Error('boom')),
    );
    await service.refreshState();
    service.kick();
    await until(() => service.status(OWNER).state === 'error');
    expect(service.status(OWNER).reason).toMatch(/boom/);
    expect(await service.embedQuery('cat')).toBeNull();
  });

  it('refuses non-owner callers', () => {
    const service = new EmbeddingService(new EmbeddingRepository(db), fakeStore(false), () =>
      Promise.resolve(fakeEmbedder),
    );
    expect(() => service.status({ ...OWNER, principal: 'worker' })).toThrow();
  });
});
