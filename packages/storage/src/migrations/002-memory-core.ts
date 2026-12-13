import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Stage 1 "Memory core" schema: the owner identity, typed temporal entities,
 * claims with provenance and review/supersession, evidence and relationships,
 * and the document vault with versioned files, passages, and an FTS5 index.
 *
 * Tables intentionally deferred to later stages (documented in
 * docs/12-roadmap-validation.md): typed identity/financial records, goals/cases,
 * conversations, authority (grants/approvals/audit), workflows/actions, accounts,
 * and derived summaries/draft lineage.
 */
export const memoryCoreMigration: Migration = {
  version: 2,
  name: 'memory-core',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE entity (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('person','organisation','place','event','document','goal','case')),
        is_owner INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0,1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );
      CREATE UNIQUE INDEX entity_single_owner ON entity (is_owner) WHERE is_owner = 1;
      CREATE INDEX entity_kind ON entity (kind);

      CREATE TABLE claim (
        id TEXT PRIMARY KEY,
        subject_entity_id TEXT NOT NULL REFERENCES entity(id),
        field TEXT NOT NULL,
        value_type TEXT NOT NULL CHECK (value_type IN ('text','integer','decimal','date','boolean','money','reference')),
        value TEXT NOT NULL,
        source_kind TEXT NOT NULL CHECK (source_kind IN ('owner_stated','extracted','inferred','system')),
        source_ref TEXT,
        source_span TEXT,
        review_state TEXT NOT NULL CHECK (review_state IN ('proposed','accepted','disputed','superseded','withdrawn')),
        valid_from TEXT,
        valid_to TEXT,
        supersedes_claim_id TEXT REFERENCES claim(id),
        superseded_at TEXT,
        sensitivity TEXT NOT NULL DEFAULT 'private',
        processing_scope TEXT NOT NULL DEFAULT 'owner',
        recorded_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_from <= valid_to),
        CHECK (supersedes_claim_id IS NULL OR supersedes_claim_id <> id),
        CHECK (superseded_at IS NULL OR review_state = 'superseded')
      );
      CREATE INDEX claim_subject_field ON claim (subject_entity_id, field);
      CREATE INDEX claim_review_state ON claim (review_state);
      CREATE INDEX claim_supersedes ON claim (supersedes_claim_id);

      CREATE TABLE entity_alias (
        id TEXT PRIMARY KEY,
        entity_id TEXT NOT NULL REFERENCES entity(id),
        kind TEXT NOT NULL,
        value TEXT NOT NULL,
        claim_id TEXT REFERENCES claim(id),
        created_at TEXT NOT NULL,
        UNIQUE (entity_id, kind, value)
      );

      CREATE TABLE relationship (
        id TEXT PRIMARY KEY,
        subject_entity_id TEXT NOT NULL REFERENCES entity(id),
        object_entity_id TEXT NOT NULL REFERENCES entity(id),
        rel_type TEXT NOT NULL,
        claim_id TEXT NOT NULL REFERENCES claim(id),
        created_at TEXT NOT NULL,
        UNIQUE (subject_entity_id, object_entity_id, rel_type, claim_id),
        CHECK (subject_entity_id <> object_entity_id)
      );
      CREATE INDEX relationship_subject ON relationship (subject_entity_id);
      CREATE INDEX relationship_object ON relationship (object_entity_id);
    `);

    db.exec(`
      CREATE TABLE vault_file (
        id TEXT PRIMARY KEY,
        relative_path TEXT NOT NULL,
        created_at TEXT NOT NULL,
        deleted_at TEXT,
        UNIQUE (relative_path)
      );

      CREATE TABLE vault_file_version (
        id TEXT PRIMARY KEY,
        vault_file_id TEXT NOT NULL REFERENCES vault_file(id),
        version_no INTEGER NOT NULL,
        content_hash TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
        origin TEXT NOT NULL CHECK (origin IN ('uploaded','downloaded','generated')),
        source_url TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (vault_file_id, version_no)
      );
      CREATE INDEX vault_file_version_hash ON vault_file_version (content_hash);

      CREATE TABLE document (
        id TEXT PRIMARY KEY,
        vault_file_version_id TEXT NOT NULL REFERENCES vault_file_version(id),
        mime_type TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (vault_file_version_id)
      );

      CREATE TABLE document_page (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL REFERENCES document(id),
        page_no INTEGER NOT NULL CHECK (page_no >= 1),
        text_hash TEXT NOT NULL,
        UNIQUE (document_id, page_no)
      );

      CREATE TABLE passage (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL REFERENCES document(id),
        vault_file_version_id TEXT NOT NULL REFERENCES vault_file_version(id),
        page_no INTEGER NOT NULL DEFAULT 1 CHECK (page_no >= 1),
        start_offset INTEGER NOT NULL CHECK (start_offset >= 0),
        end_offset INTEGER NOT NULL CHECK (end_offset >= start_offset),
        text TEXT NOT NULL,
        text_hash TEXT NOT NULL,
        invalidated_at TEXT,
        UNIQUE (document_id, vault_file_version_id, page_no, start_offset, end_offset)
      );
      CREATE INDEX passage_version ON passage (vault_file_version_id);
      CREATE INDEX passage_invalidated ON passage (invalidated_at);

      CREATE VIRTUAL TABLE passage_fts USING fts5(
        text,
        content='passage',
        content_rowid='rowid'
      );
      CREATE TRIGGER passage_fts_ai AFTER INSERT ON passage BEGIN
        INSERT INTO passage_fts (rowid, text) VALUES (new.rowid, new.text);
      END;
      CREATE TRIGGER passage_fts_ad AFTER DELETE ON passage BEGIN
        INSERT INTO passage_fts (passage_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
      END;
      CREATE TRIGGER passage_fts_au AFTER UPDATE OF text ON passage BEGIN
        INSERT INTO passage_fts (passage_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
        INSERT INTO passage_fts (rowid, text) VALUES (new.rowid, new.text);
      END;

      CREATE TABLE passage_embedding (
        id TEXT PRIMARY KEY,
        passage_id TEXT NOT NULL REFERENCES passage(id),
        embedder_ref TEXT NOT NULL,
        model_version TEXT NOT NULL,
        invalidated_at TEXT,
        UNIQUE (passage_id, embedder_ref, model_version)
      );

      CREATE TABLE evidence_item (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('passage','owner_statement')),
        content_hash TEXT NOT NULL,
        passage_id TEXT REFERENCES passage(id),
        recorded_at TEXT NOT NULL
      );
      CREATE INDEX evidence_item_passage ON evidence_item (passage_id);

      CREATE TABLE claim_evidence (
        id TEXT PRIMARY KEY,
        claim_id TEXT NOT NULL REFERENCES claim(id),
        evidence_item_id TEXT NOT NULL REFERENCES evidence_item(id),
        role TEXT NOT NULL CHECK (role IN ('supports','contradicts')),
        UNIQUE (claim_id, evidence_item_id, role)
      );
      CREATE INDEX claim_evidence_claim ON claim_evidence (claim_id);

      CREATE TABLE memory_update (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('created','corrected','superseded','merged','deleted')),
        actor TEXT NOT NULL,
        description TEXT NOT NULL,
        entity_id TEXT REFERENCES entity(id),
        claim_id TEXT REFERENCES claim(id),
        reversed_by TEXT REFERENCES memory_update(id),
        created_at TEXT NOT NULL
      );
      CREATE INDEX memory_update_claim ON memory_update (claim_id);

      CREATE TABLE ingestion_job (
        id TEXT PRIMARY KEY,
        vault_file_version_id TEXT NOT NULL REFERENCES vault_file_version(id),
        state TEXT NOT NULL CHECK (state IN ('pending','running','completed','failed')),
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX ingestion_job_version ON ingestion_job (vault_file_version_id);
    `);
  },
};
