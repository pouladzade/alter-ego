import type {
  DocumentSummary,
  VaultFile,
  VaultFileDetail,
  VaultFileVersion,
} from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';
import { PASSAGE_MAX_WORDS } from '../extraction/passages';

interface VaultFileRow {
  id: string;
  relative_path: string;
  created_at: string;
  deleted_at: string | null;
}

interface VaultFileVersionRow {
  id: string;
  vault_file_id: string;
  version_no: number;
  content_hash: string;
  mime_type: string;
  size_bytes: number;
  origin: 'uploaded' | 'downloaded' | 'generated';
  source_url: string | null;
  created_at: string;
}

/**
 * A deleted file gives its path back when the same path is uploaded again, by
 * being renamed to `RETIRED_MARK + id + RETIRED_MARK + original`. Control
 * characters are refused in every upload name (`VaultStore.sanitizeRelativePath`),
 * so no upload can ever produce, or collide with, a retired name.
 */
const RETIRED_MARK = '\u0001';

/** The name the owner knows a file by, also for a retired record. */
export function originalPath(stored: string): string {
  if (!stored.startsWith(RETIRED_MARK)) {
    return stored;
  }
  const end = stored.indexOf(RETIRED_MARK, 1);
  return end === -1 ? stored : stored.slice(end + 1);
}

function toVaultFile(row: VaultFileRow): VaultFile {
  return {
    id: row.id,
    relativePath: originalPath(row.relative_path),
    createdAt: row.created_at,
    deletedAt: row.deleted_at,
  };
}

function toVersion(row: VaultFileVersionRow): VaultFileVersion {
  return {
    id: row.id,
    vaultFileId: row.vault_file_id,
    versionNo: row.version_no,
    contentHash: row.content_hash,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    origin: row.origin,
    sourceUrl: row.source_url,
    createdAt: row.created_at,
  };
}

interface PassageRow {
  rowid: number;
  id: string;
  document_id: string;
  vault_file_version_id: string;
  page_no: number;
  start_offset: number;
  end_offset: number;
  text: string;
  text_hash: string;
}

export interface PassageRecord {
  id: string;
  documentId: string;
  vaultFileVersionId: string;
  pageNo: number;
  startOffset: number;
  endOffset: number;
  text: string;
  textHash: string;
}

function toPassageRecord(row: PassageRow): PassageRecord {
  return {
    id: row.id,
    documentId: row.document_id,
    vaultFileVersionId: row.vault_file_version_id,
    pageNo: row.page_no,
    startOffset: row.start_offset,
    endOffset: row.end_offset,
    text: row.text,
    textHash: row.text_hash,
  };
}

export interface AddVersionInput {
  contentHash: string;
  mimeType: string;
  sizeBytes: number;
  origin: 'uploaded' | 'downloaded' | 'generated';
  sourceUrl?: string | null;
}

/** Typed access to vault files, versions, documents, pages, passages, and ingestion jobs. */
export class VaultRepository {
  constructor(private readonly db: DatabaseConnection) {}

  createVaultFile(relativePath: string): VaultFile {
    const id = newId();
    this.db
      .prepare('INSERT INTO vault_file (id, relative_path, created_at) VALUES (?, ?, ?)')
      .run(id, relativePath, new Date().toISOString());
    return toVaultFile(
      this.db.prepare('SELECT * FROM vault_file WHERE id = ?').get(id) as VaultFileRow,
    );
  }

  /**
   * The live file at a path, or a new one. A deleted record at that path stays
   * deleted for good: it is renamed out of the way (so its versions, stored
   * files and passages never come back) and the new file starts at version 1.
   * Both steps happen in one transaction.
   */
  liveFileOrNew(relativePath: string): VaultFile {
    const run = this.db.transaction((): string => {
      const row = this.db
        .prepare('SELECT * FROM vault_file WHERE relative_path = ?')
        .get(relativePath) as VaultFileRow | undefined;
      if (row && row.deleted_at === null) {
        return row.id;
      }
      if (row) {
        this.db
          .prepare('UPDATE vault_file SET relative_path = ? WHERE id = ?')
          .run(`${RETIRED_MARK}${row.id}${RETIRED_MARK}${row.relative_path}`, row.id);
      }
      return this.createVaultFile(relativePath).id;
    });
    const id = run();
    const file = this.getVaultFileById(id);
    if (!file) {
      throw new Error(`vault file vanished: ${id}`);
    }
    return file;
  }

  getVaultFileByPath(relativePath: string): VaultFile | null {
    const row = this.db
      .prepare('SELECT * FROM vault_file WHERE relative_path = ?')
      .get(relativePath) as VaultFileRow | undefined;
    return row ? toVaultFile(row) : null;
  }

  getVaultFileById(id: string): VaultFile | null {
    const row = this.db.prepare('SELECT * FROM vault_file WHERE id = ?').get(id) as
      VaultFileRow | undefined;
    return row ? toVaultFile(row) : null;
  }

  listFiles(): VaultFile[] {
    const rows = this.db
      .prepare('SELECT * FROM vault_file WHERE deleted_at IS NULL ORDER BY relative_path')
      .all() as VaultFileRow[];
    return rows.map(toVaultFile);
  }

  addVersion(vaultFileId: string, input: AddVersionInput): VaultFileVersion {
    const existing = this.db
      .prepare(
        'SELECT COALESCE(MAX(version_no), 0) AS max_no FROM vault_file_version WHERE vault_file_id = ?',
      )
      .get(vaultFileId) as { max_no: number };
    const versionNo = existing.max_no + 1;
    const id = newId();
    this.db
      .prepare(
        `INSERT INTO vault_file_version (
           id, vault_file_id, version_no, content_hash, mime_type, size_bytes, origin, source_url, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        vaultFileId,
        versionNo,
        input.contentHash,
        input.mimeType,
        input.sizeBytes,
        input.origin,
        input.sourceUrl ?? null,
        new Date().toISOString(),
      );
    return toVersion(
      this.db
        .prepare('SELECT * FROM vault_file_version WHERE id = ?')
        .get(id) as VaultFileVersionRow,
    );
  }

  getVersionById(id: string): VaultFileVersion | null {
    const row = this.db.prepare('SELECT * FROM vault_file_version WHERE id = ?').get(id) as
      VaultFileVersionRow | undefined;
    return row ? toVersion(row) : null;
  }

  getVaultFileDetail(id: string): VaultFileDetail | null {
    const file = this.getVaultFileById(id);
    if (!file) {
      return null;
    }
    const versions = this.db
      .prepare('SELECT * FROM vault_file_version WHERE vault_file_id = ? ORDER BY version_no')
      .all(id) as VaultFileVersionRow[];
    return { ...file, versions: versions.map(toVersion) };
  }

  createDocument(vaultFileVersionId: string, mimeType: string): string {
    const id = newId();
    this.db
      .prepare(
        'INSERT INTO document (id, vault_file_version_id, mime_type, created_at) VALUES (?, ?, ?, ?)',
      )
      .run(id, vaultFileVersionId, mimeType, new Date().toISOString());
    return id;
  }

  addPage(documentId: string, pageNo: number, textHash: string): string {
    const id = newId();
    this.db
      .prepare(
        'INSERT INTO document_page (id, document_id, page_no, text_hash) VALUES (?, ?, ?, ?)',
      )
      .run(id, documentId, pageNo, textHash);
    return id;
  }

  addPassage(input: {
    documentId: string;
    vaultFileVersionId: string;
    pageNo: number;
    startOffset: number;
    endOffset: number;
    text: string;
    textHash: string;
  }): { id: string; rowid: number } {
    const id = newId();
    const info = this.db
      .prepare(
        `INSERT INTO passage (
           id, document_id, vault_file_version_id, page_no, start_offset, end_offset, text, text_hash
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.documentId,
        input.vaultFileVersionId,
        input.pageNo,
        input.startOffset,
        input.endOffset,
        input.text,
        input.textHash,
      );
    return { id, rowid: Number(info.lastInsertRowid) };
  }

  createIngestionJob(vaultFileVersionId: string): string {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO ingestion_job (id, vault_file_version_id, state, created_at, updated_at)
         VALUES (?, ?, 'running', ?, ?)`,
      )
      .run(id, vaultFileVersionId, now, now);
    return id;
  }

  updateIngestionJob(
    id: string,
    state: 'completed' | 'failed',
    errorMessage: string | null = null,
  ): void {
    this.db
      .prepare('UPDATE ingestion_job SET state = ?, error_message = ?, updated_at = ? WHERE id = ?')
      .run(state, errorMessage, new Date().toISOString(), id);
  }

  getDocumentByVersion(vaultFileVersionId: string): DocumentSummary | null {
    const row = this.db
      .prepare(
        `SELECT d.id, d.vault_file_version_id, vfv.vault_file_id, vf.relative_path, d.mime_type,
                vfv.version_no, d.created_at,
                (SELECT COUNT(*) FROM document_page dp WHERE dp.document_id = d.id) AS page_count,
                (SELECT COUNT(*) FROM passage p WHERE p.document_id = d.id AND p.invalidated_at IS NULL) AS passage_count
         FROM document d
         JOIN vault_file_version vfv ON vfv.id = d.vault_file_version_id
         JOIN vault_file vf ON vf.id = vfv.vault_file_id
         WHERE d.vault_file_version_id = ?`,
      )
      .get(vaultFileVersionId) as
      | {
          id: string;
          vault_file_version_id: string;
          vault_file_id: string;
          relative_path: string;
          mime_type: string;
          version_no: number;
          created_at: string;
          page_count: number;
          passage_count: number;
        }
      | undefined;
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      vaultFileVersionId: row.vault_file_version_id,
      vaultFileId: row.vault_file_id,
      relativePath: originalPath(row.relative_path),
      mimeType: row.mime_type,
      versionNo: row.version_no,
      pageCount: row.page_count,
      passageCount: row.passage_count,
      createdAt: row.created_at,
    };
  }

  listDocuments(): DocumentSummary[] {
    const rows = this.db
      .prepare(
        `SELECT d.id, d.vault_file_version_id, vfv.vault_file_id, vf.relative_path, d.mime_type,
                vfv.version_no, d.created_at,
                (SELECT COUNT(*) FROM document_page dp WHERE dp.document_id = d.id) AS page_count,
                (SELECT COUNT(*) FROM passage p WHERE p.document_id = d.id AND p.invalidated_at IS NULL) AS passage_count
         FROM document d
         JOIN vault_file_version vfv ON vfv.id = d.vault_file_version_id
         JOIN vault_file vf ON vf.id = vfv.vault_file_id
         WHERE vf.deleted_at IS NULL
         ORDER BY vf.relative_path, vfv.version_no`,
      )
      .all() as Array<{
      id: string;
      vault_file_version_id: string;
      vault_file_id: string;
      relative_path: string;
      mime_type: string;
      version_no: number;
      created_at: string;
      page_count: number;
      passage_count: number;
    }>;
    return rows.map((row) => ({
      id: row.id,
      vaultFileVersionId: row.vault_file_version_id,
      vaultFileId: row.vault_file_id,
      relativePath: originalPath(row.relative_path),
      mimeType: row.mime_type,
      versionNo: row.version_no,
      pageCount: row.page_count,
      passageCount: row.passage_count,
      createdAt: row.created_at,
    }));
  }

  getPassage(passageId: string): { id: string; text: string; textHash: string } | null {
    const row = this.db
      .prepare('SELECT id, text, text_hash FROM passage WHERE id = ?')
      .get(passageId) as { id: string; text: string; text_hash: string } | undefined;
    return row ? { id: row.id, text: row.text, textHash: row.text_hash } : null;
  }

  /** How many long passages the backfill pulls from SQL in one page. */
  private static readonly BACKFILL_PAGE_SIZE = 500;

  /**
   * Live passages that are still over the short-passage limit are yielded one
   * page at a time (ordered by their `rowid`), so a large archive is never
   * loaded into memory in one `.all()`. The SQL uses the same word-count
   * definition as passage cutting; callers may re-check with `wordCount`.
   */
  *listLongPassages(): Generator<PassageRecord[]> {
    let afterRowid = 0;
    const select = this.db.prepare(
      `SELECT p.rowid, p.id, p.document_id, p.vault_file_version_id, p.page_no,
              p.start_offset, p.end_offset, p.text, p.text_hash
       FROM passage p
       JOIN vault_file_version vfv ON vfv.id = p.vault_file_version_id
       JOIN vault_file vf ON vf.id = vfv.vault_file_id
       WHERE p.rowid > ?
         AND p.invalidated_at IS NULL
         AND vf.deleted_at IS NULL
         AND word_count(p.text) > ?
       ORDER BY p.rowid
       LIMIT ?`,
    );
    for (;;) {
      const rows = select.all(
        afterRowid,
        PASSAGE_MAX_WORDS,
        VaultRepository.BACKFILL_PAGE_SIZE,
      ) as PassageRow[];
      if (rows.length === 0) return;
      yield rows.map(toPassageRecord);
      const last = rows[rows.length - 1];
      if (!last) return;
      afterRowid = last.rowid;
    }
  }

  /**
   * Invalidates one passage exactly the way file deletion does: its FTS row is
   * removed and its embeddings are invalidated in the same transaction, while
   * the passage row itself stays for provenance.
   */
  invalidatePassage(passageId: string): void {
    const now = new Date().toISOString();
    const run = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO passage_fts (passage_fts, rowid, text)
           SELECT 'delete', rowid, text FROM passage
           WHERE id = ? AND invalidated_at IS NULL`,
        )
        .run(passageId);
      this.db
        .prepare('UPDATE passage SET invalidated_at = ? WHERE id = ? AND invalidated_at IS NULL')
        .run(now, passageId);
      this.db
        .prepare(
          'UPDATE passage_embedding SET invalidated_at = ? WHERE passage_id = ? AND invalidated_at IS NULL',
        )
        .run(now, passageId);
    });
    run();
  }

  /**
   * Replaces one passage by shorter ones in a single transaction, so a crash
   * leaves either the old passage or the new ones, never a page without any.
   * Span offsets are relative to the old passage's text and are moved to page
   * offsets here. Returns false (and changes nothing) when the passage is no
   * longer live or its file was deleted, so a file deleted while the backfill
   * runs never gets its text back into the keyword index.
   */
  replacePassage(
    passage: PassageRecord,
    spans: readonly { startOffset: number; endOffset: number; text: string; textHash: string }[],
  ): boolean {
    const now = new Date().toISOString();
    const run = this.db.transaction((): boolean => {
      const file = this.db
        .prepare(
          `SELECT vf.deleted_at
           FROM vault_file_version vfv
           JOIN vault_file vf ON vf.id = vfv.vault_file_id
           WHERE vfv.id = ?`,
        )
        .get(passage.vaultFileVersionId) as { deleted_at: string | null } | undefined;
      if (!file || file.deleted_at !== null) {
        return false;
      }

      const invalidation = this.db
        .prepare('UPDATE passage SET invalidated_at = ? WHERE id = ? AND invalidated_at IS NULL')
        .run(now, passage.id);
      if (invalidation.changes !== 1) {
        return false;
      }

      this.db
        .prepare(
          `INSERT INTO passage_fts (passage_fts, rowid, text)
           SELECT 'delete', rowid, text FROM passage WHERE id = ?`,
        )
        .run(passage.id);
      this.db
        .prepare(
          'UPDATE passage_embedding SET invalidated_at = ? WHERE passage_id = ? AND invalidated_at IS NULL',
        )
        .run(now, passage.id);

      for (const span of spans) {
        this.addPassage({
          documentId: passage.documentId,
          vaultFileVersionId: passage.vaultFileVersionId,
          pageNo: passage.pageNo,
          startOffset: passage.startOffset + span.startOffset,
          endOffset: passage.startOffset + span.endOffset,
          text: span.text,
          textHash: span.textHash,
        });
      }
      return true;
    });
    return run();
  }

  /**
   * Tombstones a vault file and invalidates its passages (so they are filtered
   * out of search immediately), removing their FTS rows in the same transaction.
   * Physical blob removal is a separate, retention-policy-governed step.
   */
  tombstoneFile(vaultFileId: string): VaultFile | null {
    const file = this.getVaultFileById(vaultFileId);
    if (!file || file.deletedAt !== null) {
      return null;
    }
    const now = new Date().toISOString();
    const run = this.db.transaction(() => {
      this.db.prepare('UPDATE vault_file SET deleted_at = ? WHERE id = ?').run(now, vaultFileId);
      this.db
        .prepare(
          `INSERT INTO passage_fts (passage_fts, rowid, text)
           SELECT 'delete', rowid, text FROM passage
           WHERE vault_file_version_id IN (SELECT id FROM vault_file_version WHERE vault_file_id = ?)
             AND invalidated_at IS NULL`,
        )
        .run(vaultFileId);
      this.db
        .prepare(
          `UPDATE passage SET invalidated_at = ?
           WHERE vault_file_version_id IN (SELECT id FROM vault_file_version WHERE vault_file_id = ?)
             AND invalidated_at IS NULL`,
        )
        .run(now, vaultFileId);
      this.db
        .prepare(
          `UPDATE passage_embedding SET invalidated_at = ?
           WHERE passage_id IN (
             SELECT id FROM passage
             WHERE vault_file_version_id IN (SELECT id FROM vault_file_version WHERE vault_file_id = ?)
           )
             AND invalidated_at IS NULL`,
        )
        .run(now, vaultFileId);
    });
    run();
    return this.getVaultFileById(vaultFileId);
  }
}
