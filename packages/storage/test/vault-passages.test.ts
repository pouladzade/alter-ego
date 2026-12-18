import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  SearchRepository,
  VaultRepository,
  allMigrations,
  cutPassages,
  openDatabase,
  runMigrations,
} from '../src';

const HASH = 'x'.repeat(64);

function textHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** 351 single word tokens: just over the 350-word limit. */
function longText(): string {
  return Array.from({ length: 351 }, (_, i) => `w${i}`).join(' ');
}

/** One live file with one document, one page and one long passage. */
function ingestLong(
  vault: VaultRepository,
  fileName = 'long.txt',
): {
  documentId: string;
  passageId: string;
  vaultFileId: string;
} {
  const text = longText();
  const file = vault.createVaultFile(fileName);
  const version = vault.addVersion(file.id, {
    contentHash: HASH,
    mimeType: 'text/plain',
    sizeBytes: text.length,
    origin: 'uploaded',
  });
  const documentId = vault.createDocument(version.id, 'text/plain');
  vault.addPage(documentId, 1, HASH);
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

describe('VaultRepository long-passage backfill safety', () => {
  it('pages long passages by rowid, never loading everything at once', () => {
    const db = openDatabase(':memory:');
    runMigrations(db, allMigrations);
    const vault = new VaultRepository(db);

    // 501 long passages across 501 pages of one document.
    const file = vault.createVaultFile('many.txt');
    const version = vault.addVersion(file.id, {
      contentHash: HASH,
      mimeType: 'text/plain',
      sizeBytes: 1,
      origin: 'uploaded',
    });
    const documentId = vault.createDocument(version.id, 'text/plain');
    const text = longText();
    for (let pageNo = 1; pageNo <= 501; pageNo += 1) {
      vault.addPage(documentId, pageNo, HASH);
      vault.addPassage({
        documentId,
        vaultFileVersionId: version.id,
        pageNo,
        startOffset: 0,
        endOffset: text.length,
        text,
        textHash: textHash(text),
      });
    }

    const pages = [...vault.listLongPassages()];
    expect(pages).toHaveLength(2);
    expect(pages[0]).toHaveLength(500);
    expect(pages[1]).toHaveLength(1);

    const ids = pages.flat().map((p) => p.id);
    expect(new Set(ids).size).toBe(501);
    db.close();
  });

  it('returns false and brings nothing back when the file was deleted after the snapshot', () => {
    const db = openDatabase(':memory:');
    runMigrations(db, allMigrations);
    const vault = new VaultRepository(db);
    const search = new SearchRepository(db);

    const { documentId, passageId, vaultFileId } = ingestLong(vault);
    const [snapshot] = [...vault.listLongPassages()][0] ?? [];
    if (!snapshot) throw new Error('expected one long passage');

    vault.tombstoneFile(vaultFileId);

    const spans = cutPassages(snapshot.text).map((span) => ({
      ...span,
      textHash: textHash(span.text),
    }));
    expect(vault.replacePassage(snapshot, spans)).toBe(false);

    const live = (
      db
        .prepare(
          'SELECT COUNT(*) AS n FROM passage WHERE document_id = ? AND invalidated_at IS NULL',
        )
        .get(documentId) as { n: number }
    ).n;
    expect(live).toBe(0);
    expect(search.search('w5')).toHaveLength(0);
    // Only the original, still-invalidated row remains; no new passages.
    const total = (
      db.prepare('SELECT COUNT(*) AS n FROM passage WHERE id = ?').get(passageId) as { n: number }
    ).n;
    expect(total).toBe(1);
    db.close();
  });

  it('returns false when the passage was already invalidated', () => {
    const db = openDatabase(':memory:');
    runMigrations(db, allMigrations);
    const vault = new VaultRepository(db);

    const { passageId } = ingestLong(vault);
    const [snapshot] = [...vault.listLongPassages()][0] ?? [];
    if (!snapshot) throw new Error('expected one long passage');

    vault.invalidatePassage(passageId);
    const spans = cutPassages(snapshot.text).map((span) => ({
      ...span,
      textHash: textHash(span.text),
    }));
    expect(vault.replacePassage(snapshot, spans)).toBe(false);

    const live = (
      db
        .prepare(
          'SELECT COUNT(*) AS n FROM passage WHERE document_id = ? AND invalidated_at IS NULL',
        )
        .get(snapshot.documentId) as { n: number }
    ).n;
    expect(live).toBe(0);
    db.close();
  });

  it('counts only live passages in document summaries', () => {
    const db = openDatabase(':memory:');
    runMigrations(db, allMigrations);
    const vault = new VaultRepository(db);

    const { passageId } = ingestLong(vault);
    const snapshot = [...vault.listLongPassages()].flat()[0];
    if (!snapshot) throw new Error('expected one long passage');

    const spans = cutPassages(snapshot.text).map((span) => ({
      ...span,
      textHash: textHash(span.text),
    }));
    expect(vault.replacePassage(snapshot, spans)).toBe(true);

    const versionId = (
      db.prepare('SELECT vault_file_version_id FROM passage WHERE id = ?').get(passageId) as {
        vault_file_version_id: string;
      }
    ).vault_file_version_id;
    const summary = vault.getDocumentByVersion(versionId);
    expect(summary?.passageCount).toBe(spans.length);
    expect(vault.listDocuments()[0]?.passageCount).toBe(spans.length);
    db.close();
  });
});
