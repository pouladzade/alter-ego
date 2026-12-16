import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  VaultRepository,
  SearchRepository,
  EmbeddingRepository,
} from '../src';
import type { DatabaseConnection } from '../src';

const MODEL = { embedderRef: 'test-model', modelVersion: 'v1' };

let db: DatabaseConnection;
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-embedding-'));
  db = openDatabase(join(dir, 'test.sqlite'));
  runMigrations(db, allMigrations);
});

afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function ingest(path: string, text: string): { passageId: string; vaultFileId: string } {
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
  const passage = vault.addPassage({
    documentId,
    vaultFileVersionId: version.id,
    pageNo: 1,
    startOffset: 0,
    endOffset: text.length,
    text,
    textHash: hash,
  });
  return { passageId: passage.id, vaultFileId: file.id };
}

function unit(values: number[]): Float32Array {
  const norm = Math.hypot(...values);
  return Float32Array.from(values.map((v) => v / norm));
}

describe('EmbeddingRepository', () => {
  it('lists unembedded passages, stores vectors and ranks by similarity', () => {
    const repo = new EmbeddingRepository(db);
    const a = ingest('e/a.txt', 'about cats');
    const b = ingest('e/b.txt', 'about taxes');

    expect(repo.listUnembedded(MODEL, 10).map((p) => p.id)).toEqual(
      expect.arrayContaining([a.passageId, b.passageId]),
    );
    expect(repo.counts(MODEL).embedded).toBe(0);

    repo.save(MODEL, a.passageId, unit([1, 0, 0]));
    repo.save(MODEL, b.passageId, unit([0, 1, 0]));

    expect(repo.listUnembedded(MODEL, 10)).toHaveLength(0);
    expect(repo.counts(MODEL)).toEqual({ passages: 2, embedded: 2 });

    const nearest = repo.nearest(MODEL, unit([0.9, 0.1, 0]), 5);
    expect(nearest[0]?.passageId).toBe(a.passageId);
    expect(nearest[0]?.score).toBeGreaterThan(nearest[1]?.score ?? 1);

    const hits = new SearchRepository(db).hitsForPassages(nearest.map((n) => n.passageId));
    expect(hits.map((h) => h.relativePath)).toEqual(['e/a.txt', 'e/b.txt']);
  });

  it('keeps vectors of different models apart and saving twice is idempotent', () => {
    const repo = new EmbeddingRepository(db);
    const { passageId } = ingest('e/c.txt', 'about boats');
    const other = { embedderRef: 'test-model', modelVersion: 'v2' };

    repo.save(MODEL, passageId, unit([0, 0, 1]));
    repo.save(MODEL, passageId, unit([0, 0, 1]));
    expect(repo.nearest(other, unit([0, 0, 1]), 5)).toHaveLength(0);
    expect(repo.listUnembedded(other, 100).map((p) => p.id)).toContain(passageId);
  });

  it('drops deleted files from nearest-neighbour results', () => {
    const repo = new EmbeddingRepository(db);
    const { passageId, vaultFileId } = ingest('e/d.txt', 'about volcanoes');
    repo.save(MODEL, passageId, unit([0, 5, 5]));
    expect(repo.nearest(MODEL, unit([0, 1, 1]), 1)[0]?.passageId).toBe(passageId);

    new VaultRepository(db).tombstoneFile(vaultFileId);
    expect(repo.nearest(MODEL, unit([0, 1, 1]), 50).map((n) => n.passageId)).not.toContain(
      passageId,
    );
  });

  it('clear forgets every vector', () => {
    const repo = new EmbeddingRepository(db);
    expect(repo.clear()).toBeGreaterThan(0);
    expect(repo.counts(MODEL).embedded).toBe(0);
  });
});
