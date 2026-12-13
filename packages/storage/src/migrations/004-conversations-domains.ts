import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Stage 3 "Conversations and first domain" schema: goals, typed domain cases
 * with an append-only event log, chat conversations/messages/questions, durable
 * drafts with revisions and stale-assumption flags, and durable workflow
 * steps/checkpoints.
 *
 * Non-destructive: Stage 2 tables are only extended with nullable columns, so
 * an existing installation upgrades in place.
 */
export const conversationsMigration: Migration = {
  version: 4,
  name: 'conversations-domains',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE goal (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('job_search','email')),
        state TEXT NOT NULL CHECK (state IN ('active','paused','completed','abandoned')),
        title TEXT NOT NULL,
        criteria TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE "case" (
        id TEXT PRIMARY KEY,
        goal_id TEXT REFERENCES goal(id),
        domain TEXT NOT NULL CHECK (domain IN ('jobs','email')),
        schema_version INTEGER NOT NULL,
        state TEXT NOT NULL CHECK (state IN (
          'opened','drafting','awaiting_approval','approved','closed','cancelled'
        )),
        payload TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX case_goal ON "case" (goal_id);

      CREATE TABLE case_event (
        id TEXT PRIMARY KEY,
        case_id TEXT NOT NULL REFERENCES "case"(id),
        type TEXT NOT NULL,
        payload TEXT NOT NULL DEFAULT '{}',
        occurred_at TEXT NOT NULL
      );
      CREATE INDEX case_event_case ON case_event (case_id, occurred_at);

      CREATE TABLE conversation (
        id TEXT PRIMARY KEY,
        case_id TEXT REFERENCES "case"(id),
        title TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE message (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversation(id),
        author TEXT NOT NULL CHECK (author IN ('owner','coordinator','system')),
        body TEXT NOT NULL,
        run_id TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX message_conversation ON message (conversation_id, created_at);

      CREATE TABLE question (
        id TEXT PRIMARY KEY,
        case_id TEXT NOT NULL REFERENCES "case"(id),
        run_id TEXT,
        state TEXT NOT NULL CHECK (state IN ('open','answered','expired','withdrawn')),
        prompt TEXT NOT NULL,
        answer TEXT,
        created_at TEXT NOT NULL,
        answered_at TEXT
      );

      CREATE TABLE draft (
        id TEXT PRIMARY KEY,
        case_id TEXT NOT NULL REFERENCES "case"(id),
        domain TEXT NOT NULL CHECK (domain IN ('jobs','email')),
        schema_version INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('job_application','email_reply')),
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        recipient TEXT NOT NULL,
        target TEXT NOT NULL,
        revision INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'editing','awaiting_approval','approved','rejected','expired','revoked','superseded'
        )),
        stale INTEGER NOT NULL DEFAULT 0,
        action_id TEXT,
        approval_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX draft_case ON draft (case_id, revision);

      CREATE TABLE draft_assumption (
        id TEXT PRIMARY KEY,
        draft_id TEXT NOT NULL REFERENCES draft(id),
        claim_id TEXT NOT NULL REFERENCES claim(id),
        invalidated_at TEXT
      );
      CREATE INDEX draft_assumption_claim ON draft_assumption (claim_id);

      CREATE TABLE workflow_step (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES workflow_run(id),
        seq INTEGER NOT NULL,
        kind TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('pending','running','completed','failed','skipped')),
        result TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (run_id, seq)
      );

      CREATE TABLE workflow_checkpoint (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES workflow_run(id),
        step_id TEXT,
        kind TEXT NOT NULL CHECK (kind IN ('input','plan','question','progress')),
        payload TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX workflow_checkpoint_run ON workflow_checkpoint (run_id, created_at);

      ALTER TABLE workflow_run ADD COLUMN case_id TEXT;
      ALTER TABLE workflow_run ADD COLUMN definition_key TEXT;
      ALTER TABLE workflow_run ADD COLUMN definition_version INTEGER;
      ALTER TABLE workflow_run ADD COLUMN started_at TEXT;
      ALTER TABLE workflow_run ADD COLUMN finished_at TEXT;

      ALTER TABLE action ADD COLUMN draft_id TEXT;
      ALTER TABLE approval ADD COLUMN revoked_at TEXT;
      ALTER TABLE approval ADD COLUMN revoked_reason TEXT;
    `);
  },
};
