import type { SearchHit } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';

interface SearchRow {
  passage_id: string;
  text: string;
  document_id: string;
  vault_file_version_id: string;
  vault_file_id: string;
  relative_path: string;
  version_no: number;
  page_no: number;
  start_offset: number;
  end_offset: number;
}

function toHit(row: SearchRow): SearchHit {
  return {
    passageId: row.passage_id,
    text: row.text,
    documentId: row.document_id,
    vaultFileVersionId: row.vault_file_version_id,
    vaultFileId: row.vault_file_id,
    relativePath: row.relative_path,
    versionNo: row.version_no,
    pageNo: row.page_no,
    startOffset: row.start_offset,
    endOffset: row.end_offset,
  };
}

/**
 * FTS5 keyword search over passages. The query is passed as a bound parameter
 * (never interpolated into SQL); it is interpreted with FTS5 query syntax so
 * the owner can use terms and boolean operators. Results always carry the
 * source citation (file, version, page, span).
 */
export class SearchRepository {
  constructor(private readonly db: DatabaseConnection) {}

  search(query: string, limit = 50): SearchHit[] {
    const rows = this.db
      .prepare(
        `SELECT p.id AS passage_id, p.text, p.document_id, p.vault_file_version_id,
                vfv.vault_file_id, vf.relative_path, vfv.version_no, p.page_no,
                p.start_offset, p.end_offset
         FROM passage_fts f
         JOIN passage p ON p.rowid = f.rowid
         JOIN vault_file_version vfv ON vfv.id = p.vault_file_version_id
         JOIN vault_file vf ON vf.id = vfv.vault_file_id
         WHERE passage_fts MATCH ? AND p.invalidated_at IS NULL AND vf.deleted_at IS NULL
         ORDER BY rank
         LIMIT ?`,
      )
      .all(query, limit) as SearchRow[];

    return rows.map(toHit);
  }

  /** Passages of live files whose name contains one of the words. */
  searchFileNames(words: readonly string[], limit = 50): SearchHit[] {
    if (words.length === 0) return [];
    const match = words.map(() => 'instr(lower(vf.relative_path), ?) > 0').join(' OR ');
    const rows = this.db
      .prepare(
        `SELECT p.id AS passage_id, p.text, p.document_id, p.vault_file_version_id,
                vfv.vault_file_id, vf.relative_path, vfv.version_no, p.page_no,
                p.start_offset, p.end_offset
         FROM passage p
         JOIN vault_file_version vfv ON vfv.id = p.vault_file_version_id
         JOIN vault_file vf ON vf.id = vfv.vault_file_id
         WHERE p.invalidated_at IS NULL AND vf.deleted_at IS NULL AND (${match})
         ORDER BY vf.relative_path, vfv.version_no DESC, p.page_no
         LIMIT ?`,
      )
      .all(...words.map((word) => word.toLowerCase()), limit) as SearchRow[];
    return rows.map(toHit);
  }

  /**
   * Resolves passage ids to citable hits, in the order given. Passages that are
   * invalidated or whose file was deleted are dropped, exactly as in `search`.
   */
  hitsForPassages(passageIds: string[]): SearchHit[] {
    if (passageIds.length === 0) return [];
    const marks = passageIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT p.id AS passage_id, p.text, p.document_id, p.vault_file_version_id,
                vfv.vault_file_id, vf.relative_path, vfv.version_no, p.page_no,
                p.start_offset, p.end_offset
         FROM passage p
         JOIN vault_file_version vfv ON vfv.id = p.vault_file_version_id
         JOIN vault_file vf ON vf.id = vfv.vault_file_id
         WHERE p.id IN (${marks}) AND p.invalidated_at IS NULL AND vf.deleted_at IS NULL`,
      )
      .all(...passageIds) as SearchRow[];
    const byId = new Map(rows.map((row) => [row.passage_id, toHit(row)]));
    return passageIds.flatMap((id) => {
      const hit = byId.get(id);
      return hit ? [hit] : [];
    });
  }
}
