import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EmbeddingRepository,
  SearchRepository,
  VaultRepository,
  VaultStore,
  allMigrations,
  openDatabase,
  runMigrations,
  runRetention,
} from '@alter-ego/storage';
import type { DatabaseConnection } from '@alter-ego/storage';
import { DocumentsService } from '../src/documents/documents.service';
import type { AuthorizationContext } from '../src/authorization/authorization-context';

const OWNER_CTX: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};
const MODEL = { embedderRef: 'test', modelVersion: '1' };
const PAST = '2000-01-01T00:00:00.000Z';
const LATER = new Date('2030-01-01T00:00:00.000Z');

let dir: string;
let db: DatabaseConnection;
let store: VaultStore;
let vault: VaultRepository;
let docs: DocumentsService;
let search: SearchRepository;
let embeddings: EmbeddingRepository;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-reupload-'));
  db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  store = new VaultStore(join(dir, 'vault'));
  vault = new VaultRepository(db);
  docs = new DocumentsService(vault, store);
  search = new SearchRepository(db);
  embeddings = new EmbeddingRepository(db);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function upload(text: string, fileName = 'notes.txt') {
  return docs.upload(OWNER_CTX, {
    fileName,
    mimeType: 'text/plain',
    content: Buffer.from(text, 'utf8'),
  });
}

function hashOf(versionId: string): string {
  return vault.getVersionById(versionId)?.contentHash ?? '';
}

function blobExists(hash: string): boolean {
  return existsSync(join(dir, 'vault', 'blobs', hash.slice(0, 2), hash));
}

/** Deletes the file and moves its deletion past the retention grace period. */
function deleteLongAgo(vaultFileId: string): void {
  docs.delete(OWNER_CTX, vaultFileId);
  db.prepare('UPDATE vault_file SET deleted_at = ? WHERE id = ?').run(PAST, vaultFileId);
}

describe('uploading to the path of a deleted document', () => {
  it('creates a new file; the deleted one stays deleted in every view', async () => {
    const first = await upload('The harbor festival starts in June.');
    docs.delete(OWNER_CTX, first.vaultFileId);

    const second = await upload('The lantern market opens in August.');
    expect(second.vaultFileId).not.toBe(first.vaultFileId);
    expect(second.versionNo).toBe(1);

    const listed = docs.listDocuments(OWNER_CTX);
    expect(listed.map((d) => d.id)).toEqual([second.id]);
    expect(listed[0]?.relativePath).toBe('notes.txt');
    expect(docs.listFiles(OWNER_CTX).map((f) => f.id)).toEqual([second.vaultFileId]);

    await expect(docs.download(OWNER_CTX, first.vaultFileId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await docs.download(OWNER_CTX, second.vaultFileId)).fileName).toBe('notes.txt');

    expect(search.search('lantern')).toHaveLength(1);
    expect(search.search('harbor')).toHaveLength(0);
    expect(embeddings.listUnembedded(MODEL, 10).map((p) => p.text)).toEqual([
      'The lantern market opens in August.',
    ]);
    expect(embeddings.counts(MODEL).passages).toBe(1);
  });

  it('still removes the old stored file when the new content differs', async () => {
    const first = await upload('Old words about the harbor.');
    const oldHash = hashOf(first.vaultFileVersionId);
    deleteLongAgo(first.vaultFileId);

    const second = await upload('New words about the lantern.');
    const newHash = hashOf(second.vaultFileVersionId);
    const result = runRetention(db, store, { now: LATER });
    expect(result.deletedBlobs).toBe(1);
    expect(blobExists(oldHash)).toBe(false);
    expect(blobExists(newHash)).toBe(true);
    expect(search.search('lantern')).toHaveLength(1);
  });

  it('keeps the stored file when the new content is identical', async () => {
    const text = 'Identical words about the orchard.';
    const first = await upload(text);
    const hash = hashOf(first.vaultFileVersionId);
    deleteLongAgo(first.vaultFileId);

    const second = await upload(text);
    expect(hashOf(second.vaultFileVersionId)).toBe(hash);
    expect(runRetention(db, store, { now: LATER }).deletedBlobs).toBe(0);
    expect(blobExists(hash)).toBe(true);
    expect(search.search('orchard')).toHaveLength(1);
    const download = await docs.download(OWNER_CTX, second.vaultFileId);
    expect(download.content.toString('utf8')).toBe(text);
  });

  it('stores the content again when retention already removed it', async () => {
    const text = 'Words that retention removed once.';
    const first = await upload(text);
    const hash = hashOf(first.vaultFileVersionId);
    deleteLongAgo(first.vaultFileId);
    expect(runRetention(db, store, { now: LATER }).deletedBlobs).toBe(1);
    expect(blobExists(hash)).toBe(false);

    const second = await upload(text);
    expect(blobExists(hash)).toBe(true);
    expect(runRetention(db, store, { now: LATER }).deletedBlobs).toBe(0);
    expect(docs.listDocuments(OWNER_CTX).map((d) => d.id)).toEqual([second.id]);
    expect(search.search('retention')).toHaveLength(1);
  });

  it('lists nothing new when the extraction of the re-upload fails', async () => {
    const first = await upload('Text that was fine.', 'scan.pdf');
    docs.delete(OWNER_CTX, first.vaultFileId);
    await expect(
      docs.upload(OWNER_CTX, {
        fileName: 'scan.pdf',
        mimeType: 'application/pdf',
        content: Buffer.from('this is not a pdf'),
      }),
    ).rejects.toBeDefined();
    expect(docs.listDocuments(OWNER_CTX)).toHaveLength(0);
    expect(search.search('fine')).toHaveLength(0);
    await expect(docs.download(OWNER_CTX, first.vaultFileId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('survives delete, upload, delete, upload', async () => {
    const one = await upload('Round one mentions the glacier.');
    docs.delete(OWNER_CTX, one.vaultFileId);
    const two = await upload('Round two mentions the meadow.');
    docs.delete(OWNER_CTX, two.vaultFileId);
    expect(search.search('glacier OR meadow')).toHaveLength(0);
    const three = await upload('Round three mentions the canyon.');
    expect(new Set([one.vaultFileId, two.vaultFileId, three.vaultFileId]).size).toBe(3);
    expect(search.search('canyon')).toHaveLength(1);
    expect(search.search('glacier OR meadow')).toHaveLength(0);
    expect(docs.listDocuments(OWNER_CTX).map((d) => d.id)).toEqual([three.id]);
    // The full-text index is consistent.
    db.prepare("INSERT INTO passage_fts(passage_fts) VALUES('integrity-check')").run();
  });

  it('keeps a plain second upload to a live path as a new version', async () => {
    await upload('Version one about the river.');
    const second = await upload('Version two about the river.');
    expect(second.versionNo).toBe(2);
    expect(search.search('river').length).toBeGreaterThan(0);
  });

  it('keeps the original name of a deleted file and refuses control characters in names', async () => {
    const first = await upload('The harbor festival starts in June.');
    docs.delete(OWNER_CTX, first.vaultFileId);
    await upload('Something else.');
    expect(vault.getVaultFileById(first.vaultFileId)?.relativePath).toBe('notes.txt');
    expect(VaultStore.sanitizeRelativePath.bind(null, '\u0001x')).toThrow(/control/);
  });
});
