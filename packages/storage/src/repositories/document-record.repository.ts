import type { DatabaseConnection } from '../database';
import { newId } from '../id';

/** One record of one document: what it is, its dates and its fields. Not encrypted. */
export interface DocumentRecordRow {
  id: string;
  documentId: string;
  docType: string;
  groupName: string;
  title: string | null;
  issuer: string | null;
  issued: string | null;
  validUntil: string | null;
  period: string | null;
  fields: Record<string, string>;
  review: 'proposed' | 'confirmed';
  createdAt: string;
  updatedAt: string;
}

/** What is written; the id and times are kept or made by the repository. */
export type DocumentRecordWrite = Omit<DocumentRecordRow, 'id' | 'createdAt' | 'updatedAt'>;

interface Row {
  id: string;
  document_id: string;
  doc_type: string;
  group_name: string;
  title: string | null;
  issuer: string | null;
  issued: string | null;
  valid_until: string | null;
  period: string | null;
  fields: string;
  review: 'proposed' | 'confirmed';
  created_at: string;
  updated_at: string;
}

function parseFields(text: string): Record<string, string> {
  try {
    const value = JSON.parse(text) as unknown;
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  } catch {
    return {};
  }
}

function toRecord(row: Row): DocumentRecordRow {
  return {
    id: row.id,
    documentId: row.document_id,
    docType: row.doc_type,
    groupName: row.group_name,
    title: row.title,
    issuer: row.issuer,
    issued: row.issued,
    validUntil: row.valid_until,
    period: row.period,
    fields: parseFields(row.fields),
    review: row.review,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Records of documents whose file is not deleted. One record per document. */
export class DocumentRecordRepository {
  constructor(private readonly db: DatabaseConnection) {}

  list(): DocumentRecordRow[] {
    const rows = this.db
      .prepare(
        `SELECT r.* FROM document_record r
         JOIN document d ON d.id = r.document_id
         JOIN vault_file_version vfv ON vfv.id = d.vault_file_version_id
         JOIN vault_file vf ON vf.id = vfv.vault_file_id
         WHERE vf.deleted_at IS NULL
         ORDER BY r.created_at, r.id`,
      )
      .all() as Row[];
    return rows.map(toRecord);
  }

  forDocument(documentId: string): DocumentRecordRow | null {
    const row = this.db
      .prepare('SELECT * FROM document_record WHERE document_id = ?')
      .get(documentId) as Row | undefined;
    return row ? toRecord(row) : null;
  }

  /** Creates the record of a document, or replaces it and keeps its id and first time. */
  save(input: DocumentRecordWrite, now: string): DocumentRecordRow {
    const existing = this.forDocument(input.documentId);
    const id = existing?.id ?? newId();
    this.db
      .prepare(
        `INSERT INTO document_record
           (id, document_id, doc_type, group_name, title, issuer, issued, valid_until, period,
            fields, review, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (document_id) DO UPDATE SET
           doc_type = excluded.doc_type, group_name = excluded.group_name,
           title = excluded.title, issuer = excluded.issuer, issued = excluded.issued,
           valid_until = excluded.valid_until, period = excluded.period,
           fields = excluded.fields, review = excluded.review, updated_at = excluded.updated_at`,
      )
      .run(
        id,
        input.documentId,
        input.docType,
        input.groupName,
        input.title,
        input.issuer,
        input.issued,
        input.validUntil,
        input.period,
        JSON.stringify(input.fields),
        input.review,
        existing?.createdAt ?? now,
        now,
      );
    return this.forDocument(input.documentId) as DocumentRecordRow;
  }

  deleteForDocument(documentId: string): boolean {
    return (
      this.db.prepare('DELETE FROM document_record WHERE document_id = ?').run(documentId).changes >
      0
    );
  }

  /** Every version of a deleted file loses its record. */
  deleteForVaultFile(vaultFileId: string): number {
    return this.db
      .prepare(
        `DELETE FROM document_record WHERE document_id IN (
           SELECT d.id FROM document d
           JOIN vault_file_version vfv ON vfv.id = d.vault_file_version_id
           WHERE vfv.vault_file_id = ?)`,
      )
      .run(vaultFileId).changes;
  }
}
