import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Stage 4A "Provider" schema: persisted provider run status and usage, plus
 * candidate memory claims proposed by the provider (which require owner
 * acceptance before they become real claims).
 *
 * `provider_run` records one bounded app-server turn (chat or draft) with its
 * terminal state, blocked reason, and error — so the UI can show honest
 * provider progress rather than a fabricated answer.
 *
 * `provider_usage` records audited token/model usage per run for usage
 * accounting, matching the `usageReporting` capability in docs/15.
 *
 * `candidate_claim` holds claims the provider proposed from task-authorized
 * context. They have no authority until the owner accepts them; acceptance
 * materializes a real `claim` row (sourceKind `inferred`) via the claim
 * repository — provider output never grants authority.
 */
export const providerMigration: Migration = {
  version: 6,
  name: 'provider',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE provider_run (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('chat','draft')),
        state TEXT NOT NULL CHECK (state IN ('queued','running','completed','failed','cancelled')),
        case_id TEXT REFERENCES "case"(id),
        conversation_id TEXT REFERENCES conversation(id),
        prompt TEXT NOT NULL,
        result TEXT,
        blocked_reason TEXT,
        error TEXT,
        usage_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX provider_run_case ON provider_run (case_id, created_at);

      CREATE TABLE provider_usage (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES provider_run(id),
        model TEXT NOT NULL,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        started_at TEXT NOT NULL,
        finished_at TEXT
      );
      CREATE INDEX provider_usage_run ON provider_usage (run_id);

      CREATE TABLE candidate_claim (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES provider_run(id),
        subject_entity_id TEXT NOT NULL REFERENCES entity(id),
        field TEXT NOT NULL,
        value_type TEXT NOT NULL,
        value TEXT NOT NULL,
        source_kind TEXT NOT NULL,
        source_ref TEXT,
        proposal TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('pending','accepted','rejected')),
        created_at TEXT NOT NULL,
        decided_at TEXT
      );
      CREATE INDEX candidate_claim_run ON candidate_claim (run_id);
    `);
  },
};
