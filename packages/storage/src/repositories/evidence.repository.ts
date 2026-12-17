import type { ClaimEvidence, EvidenceItem, EvidenceRole } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';
import { originalPath } from './vault.repository';

interface EvidenceItemRow {
  id: string;
  kind: EvidenceItem['kind'];
  content_hash: string;
  passage_id: string | null;
  recorded_at: string;
}

function toEvidenceItem(row: EvidenceItemRow): EvidenceItem {
  return {
    id: row.id,
    kind: row.kind,
    contentHash: row.content_hash,
    passageId: row.passage_id,
    recordedAt: row.recorded_at,
  };
}

interface EvidenceCitationRow {
  evidence_item_id: string;
  role: EvidenceRole;
  passage_id: string | null;
  text: string | null;
  relative_path: string | null;
  page_no: number | null;
  version_no: number | null;
  document_id: string | null;
}

/** Typed access to `evidence_item` and the `claim_evidence` join table. */
export class EvidenceRepository {
  constructor(private readonly db: DatabaseConnection) {}

  createItem(
    kind: EvidenceItem['kind'],
    contentHash: string,
    passageId: string | null = null,
  ): EvidenceItem {
    const id = newId();
    this.db
      .prepare(
        `INSERT INTO evidence_item (id, kind, content_hash, passage_id, recorded_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, kind, contentHash, passageId, new Date().toISOString());
    return toEvidenceItem(
      this.db.prepare('SELECT * FROM evidence_item WHERE id = ?').get(id) as EvidenceItemRow,
    );
  }

  getById(id: string): EvidenceItem | null {
    const row = this.db.prepare('SELECT * FROM evidence_item WHERE id = ?').get(id) as
      EvidenceItemRow | undefined;
    return row ? toEvidenceItem(row) : null;
  }

  linkClaimEvidence(claimId: string, evidenceItemId: string, role: EvidenceRole): void {
    this.db
      .prepare(
        `INSERT INTO claim_evidence (id, claim_id, evidence_item_id, role)
         VALUES (?, ?, ?, ?)`,
      )
      .run(newId(), claimId, evidenceItemId, role);
  }

  /**
   * Lists the evidence for a claim, including the source citation (document,
   * version, page, and span) when the evidence is a stored passage.
   */
  listForClaim(claimId: string): ClaimEvidence[] {
    const rows = this.db
      .prepare(
        `SELECT ce.evidence_item_id, ce.role,
                p.id AS passage_id, p.text, vf.relative_path,
                p.page_no, vfv.version_no, p.document_id
         FROM claim_evidence ce
         JOIN evidence_item ei ON ei.id = ce.evidence_item_id
         LEFT JOIN passage p ON p.id = ei.passage_id
         LEFT JOIN vault_file_version vfv ON vfv.id = p.vault_file_version_id
         LEFT JOIN vault_file vf ON vf.id = vfv.vault_file_id
         WHERE ce.claim_id = ?
         ORDER BY ce.role, vfv.version_no`,
      )
      .all(claimId) as EvidenceCitationRow[];

    return rows.map((row) => ({
      evidenceItemId: row.evidence_item_id,
      role: row.role,
      passage: row.passage_id
        ? {
            passageId: row.passage_id,
            text: row.text ?? '',
            relativePath: row.relative_path === null ? null : originalPath(row.relative_path),
            pageNo: row.page_no,
            versionNo: row.version_no,
            documentId: row.document_id,
          }
        : null,
    }));
  }
}
