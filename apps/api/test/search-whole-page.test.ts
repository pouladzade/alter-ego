import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AppMetaRepository,
  EmbeddingRepository,
  SearchRepository,
  VaultRepository,
  VaultStore,
  allMigrations,
  cutPassages,
  openDatabase,
  runMigrations,
  wordCount,
} from '@alter-ego/storage';
import type { DatabaseConnection, PassageRecord } from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { DocumentsService } from '../src/documents/documents.service';
import { PassageBackfillService } from '../src/documents/passage-backfill.service';
import { EmbeddingService } from '../src/embeddings/embedding.service';
import type { Embedder } from '../src/embeddings/e5-embedder';
import type { EmbeddingModelStore } from '../src/embeddings/model-store';
import { RetrievalService } from '../src/retrieval/retrieval.service';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

function textHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function storeHash(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Eleven words repeated, so the page is easily cut and the count is predictable. */
function fillerSentence(n: number): string {
  return `Section ${n} statement mentions the harbour festival and ordinary paperwork.`;
}

function longPageText(): string {
  const paragraphs: string[] = [];
  for (let p = 0; p < 8; p += 1) {
    paragraphs.push(Array.from({ length: 12 }, (_, s) => fillerSentence(p * 100 + s)).join(' '));
  }
  paragraphs.push('Die Kündigungsfrist beträgt sechs Wochen.');
  return paragraphs.join('\n\n');
}

/** Two-dimensional toy meaning: "notice period" vs everything else. */
function vectorFor(text: string): Float32Array {
  const hit = /kündigungsfrist|notice period/.test(text.toLowerCase()) ? 1 : 0;
  const other = hit ? 0 : 1;
  const norm = Math.hypot(hit, other) || 1;
  return Float32Array.from([hit / norm, other / norm]);
}

const fakeEmbedder: Embedder = {
  embedPassages: (texts) => Promise.resolve(texts.map(vectorFor)),
  embedQuery: (text) => Promise.resolve(vectorFor(text)),
};

function fakeStore(ok: boolean): EmbeddingModelStore {
  return {
    directory: '/unused',
    verify: () => Promise.resolve(ok ? { ok: true } : { ok: false, reason: 'x is missing' }),
    download: () => Promise.resolve(),
  } as unknown as EmbeddingModelStore;
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !check(); i += 1)
    await new Promise((resolve) => setTimeout(resolve, 20));
  expect(check()).toBe(true);
}

describe('passage backfill', () => {
  let db: DatabaseConnection;
  let vault: VaultRepository;
  let meta: AppMetaRepository;
  let backfill: PassageBackfillService;

  beforeEach(() => {
    db = openDatabase(':memory:');
    runMigrations(db, allMigrations);
    vault = new VaultRepository(db);
    meta = new AppMetaRepository(db);
    backfill = new PassageBackfillService(vault, meta);
  });

  afterEach(() => {
    db.close();
  });

  function ingest(
    text: string,
    fileName = 'old.txt',
  ): { documentId: string; passageId: string; vaultFileId: string } {
    const file = vault.createVaultFile(fileName);
    const version = vault.addVersion(file.id, {
      contentHash: storeHash(text),
      mimeType: 'text/plain',
      sizeBytes: text.length,
      origin: 'uploaded',
    });
    const documentId = vault.createDocument(version.id, 'text/plain');
    vault.addPage(documentId, 1, storeHash(text));
    const passage = vault.addPassage({
      documentId,
      vaultFileVersionId: version.id,
      pageNo: 1,
      startOffset: 0,
      endOffset: text.length,
      text,
      textHash: textHash(text),
    });
    return { documentId, passageId: passage.id, vaultFileId: file.id };
  }

  function livePassageCount(documentId: string): number {
    return (
      db
        .prepare(
          'SELECT COUNT(*) AS n FROM passage WHERE document_id = ? AND invalidated_at IS NULL',
        )
        .get(documentId) as { n: number }
    ).n;
  }

  /** Flattens the paged generator into one list, for tests. */
  function longPassages(): PassageRecord[] {
    return [...vault.listLongPassages()].flat();
  }

  it('replaces an over-long passage once and changes nothing on a second run', async () => {
    const text = longPageText();
    const { documentId, passageId } = ingest(text);

    expect(await backfill.run()).toBe(1);
    const invalidated = db
      .prepare('SELECT invalidated_at FROM passage WHERE id = ?')
      .get(passageId) as { invalidated_at: string | null };
    expect(invalidated.invalidated_at).not.toBeNull();

    const live = db
      .prepare(
        'SELECT start_offset, end_offset, text FROM passage WHERE document_id = ? AND invalidated_at IS NULL ORDER BY start_offset',
      )
      .all(documentId) as Array<{ start_offset: number; end_offset: number; text: string }>;
    expect(live.length).toBe(cutPassages(text).length);
    for (const row of live) {
      expect(row.text).toBe(text.slice(row.start_offset, row.end_offset));
      expect(wordCount(row.text)).toBeLessThanOrEqual(350);
    }

    const hits = new SearchRepository(db).search('Kündigungsfrist');
    expect(hits).toHaveLength(1);
    expect(hits[0]?.passageId).not.toBe(passageId);
    expect(hits[0]?.text.toLowerCase()).toContain('kündigungsfrist');

    expect(await backfill.run()).toBe(0);
    expect(livePassageCount(documentId)).toBe(cutPassages(text).length);
  });

  it('swaps a passage all or nothing, with page offsets', () => {
    const text = longPageText();
    const { documentId, passageId } = ingest(text);
    const old = longPassages().find((p) => p.id === passageId);
    expect(old).toBeDefined();
    if (!old) return;
    const moved = { ...old, startOffset: 7, endOffset: 7 + old.text.length };

    db.exec(
      "CREATE TEMP TRIGGER boom BEFORE INSERT ON passage WHEN new.text = 'boom' BEGIN SELECT RAISE(ABORT, 'boom'); END",
    );
    const good = { startOffset: 0, endOffset: 4, text: text.slice(0, 4), textHash: 'a' };
    const bad = { startOffset: 4, endOffset: 8, text: 'boom', textHash: 'b' };
    expect(() => vault.replacePassage(moved, [good, bad])).toThrow(/boom/);
    expect(livePassageCount(documentId)).toBe(1);
    expect(new SearchRepository(db).search('Kündigungsfrist')[0]?.passageId).toBe(passageId);

    db.exec('DROP TRIGGER boom');
    vault.replacePassage(moved, [good]);
    const live = db
      .prepare(
        'SELECT start_offset, end_offset FROM passage WHERE document_id = ? AND invalidated_at IS NULL',
      )
      .all(documentId) as Array<{ start_offset: number; end_offset: number }>;
    expect(live).toEqual([{ start_offset: 7, end_offset: 11 }]);
  });

  it('never brings back a deleted document', async () => {
    const text = longPageText();
    const { documentId, vaultFileId, passageId } = ingest(text);
    vault.tombstoneFile(vaultFileId);

    expect(livePassageCount(documentId)).toBe(0);
    expect(await backfill.run()).toBe(0);
    expect(livePassageCount(documentId)).toBe(0);

    const invalidated = db
      .prepare('SELECT invalidated_at FROM passage WHERE id = ?')
      .get(passageId) as { invalidated_at: string | null };
    expect(invalidated.invalidated_at).not.toBeNull();
  });

  it('records completion once and skips the backfill on later runs', async () => {
    const text = longPageText();
    const first = ingest(text);

    expect(await backfill.run()).toBe(1);
    expect(meta.get('passages-backfill-v1')).not.toBeNull();

    const second = ingest(text, 'second.txt');
    expect(await backfill.run()).toBe(0);
    expect(livePassageCount(second.documentId)).toBe(1);
    expect(livePassageCount(first.documentId)).toBe(cutPassages(text).length);
  });

  it('does not record completion when a run fails, then resumes', async () => {
    ingest(longPageText());
    db.exec(
      "CREATE TEMP TRIGGER boom BEFORE INSERT ON passage BEGIN SELECT RAISE(ABORT, 'boom'); END",
    );

    await expect(backfill.run()).rejects.toThrow(/boom/);
    expect(meta.get('passages-backfill-v1')).toBeNull();

    db.exec('DROP TRIGGER boom');
    expect(await backfill.run()).toBe(1);
    expect(meta.get('passages-backfill-v1')).not.toBeNull();
  });

  it('tells the embedding indexer to start after replacing something', async () => {
    ingest(longPageText());
    const kick = vi.fn();
    const backed = new PassageBackfillService(vault, meta, { kick } as unknown as EmbeddingService);

    expect(await backed.run()).toBe(1);
    expect(kick).toHaveBeenCalledTimes(1);
  });
});
describe('search by meaning over a whole page', () => {
  it('returns a fact in the last paragraph through its own short passage', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'alter-ego-whole-page-'));
    const db = openDatabase(':memory:');
    runMigrations(db, allMigrations);
    const vault = new VaultRepository(db);
    const documents = new DocumentsService(vault, new VaultStore(join(dir, 'vault')));
    const text = longPageText();
    const summary = await documents.upload(OWNER, {
      fileName: 'contract.txt',
      mimeType: 'text/plain',
      content: Buffer.from(text, 'utf8'),
    });

    expect(summary.passageCount).toBeGreaterThan(1);

    const embeddings = new EmbeddingService(new EmbeddingRepository(db), fakeStore(true), () =>
      Promise.resolve(fakeEmbedder),
    );
    await embeddings.refreshState();
    expect(embeddings.isReady()).toBe(true);
    embeddings.kick();
    await until(() => embeddings.status(OWNER).embedded === summary.passageCount);

    const retrieval = new RetrievalService(
      new SearchRepository(db),
      undefined as never,
      undefined as never,
      embeddings,
    );
    const hits = await retrieval.search(OWNER, 'What is my notice period?');
    expect(hits.length).toBe(1);
    expect(hits[0]?.text.toLowerCase()).toContain('kündigungsfrist');
    expect(wordCount(hits[0]?.text ?? '')).toBeLessThanOrEqual(350);

    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('plain questions as keyword queries', () => {
  it('finds a passage by its meaningful words when the question as written has no hit', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db, allMigrations);
    const vault = new VaultRepository(db);
    const file = vault.createVaultFile('notice.txt');
    const text = 'The notice period is six weeks.';
    const version = vault.addVersion(file.id, {
      contentHash: storeHash(text),
      mimeType: 'text/plain',
      sizeBytes: text.length,
      origin: 'uploaded',
    });
    const documentId = vault.createDocument(version.id, 'text/plain');
    vault.addPage(documentId, 1, storeHash(text));
    vault.addPassage({
      documentId,
      vaultFileVersionId: version.id,
      pageNo: 1,
      startOffset: 0,
      endOffset: text.length,
      text,
      textHash: textHash(text),
    });

    const embeddings = new EmbeddingService(new EmbeddingRepository(db), fakeStore(false), () =>
      Promise.resolve(fakeEmbedder),
    );
    await embeddings.refreshState();
    const retrieval = new RetrievalService(
      new SearchRepository(db),
      undefined as never,
      undefined as never,
      embeddings,
    );
    const hits = await retrieval.search(OWNER, 'What is my notice period?');
    expect(hits.map((hit) => hit.relativePath)).toEqual(['notice.txt']);

    db.close();
  });
});
