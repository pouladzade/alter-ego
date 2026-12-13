import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Stage 2 "Authority" schema: owner authentication and sessions, scoped grants,
 * exact-payload approvals with immutable snapshots, the append-only audit log,
 * and durable action/draft state with idempotency and claim/passage lineage.
 *
 * No destructive changes to Stage 1 tables; this migration only adds tables and
 * indexes, so an existing installation upgrades in place.
 */
export const authorityMigration: Migration = {
  version: 3,
  name: 'authority',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE owner_credential (
        id TEXT PRIMARY KEY,
        credential_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE owner_session (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL,
        csrf_token_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT
      );
      CREATE UNIQUE INDEX owner_session_token_hash ON owner_session (token_hash);

      CREATE TABLE grant (
        id TEXT PRIMARY KEY,
        grantee_kind TEXT NOT NULL CHECK (grantee_kind IN ('run','agent','case','owner')),
        grantee_id TEXT NOT NULL,
        perm TEXT NOT NULL CHECK (perm IN ('read','process','disclose','act')),
        resource_kind TEXT NOT NULL,
        resource_id TEXT NOT NULL,
        purpose TEXT NOT NULL,
        case_id TEXT,
        valid_from TEXT NOT NULL,
        valid_until TEXT,
        revoked_at TEXT,
        revoked_reason TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX grant_lookup ON grant (grantee_kind, grantee_id, perm, resource_kind, resource_id);
      CREATE INDEX grant_revoked ON grant (revoked_at);

      CREATE TABLE approval (
        id TEXT PRIMARY KEY,
        case_id TEXT,
        action_id TEXT,
        run_id TEXT,
        decision TEXT NOT NULL CHECK (decision IN ('pending','approved','rejected')),
        valid_until TEXT,
        decided_at TEXT,
        decided_reason TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE approval_snapshot (
        id TEXT PRIMARY KEY,
        approval_id TEXT NOT NULL REFERENCES approval(id),
        payload_hash TEXT NOT NULL,
        recipient TEXT NOT NULL,
        target TEXT NOT NULL,
        version TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (approval_id, payload_hash)
      );

      CREATE TABLE audit_log (
        id TEXT PRIMARY KEY,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        decision TEXT NOT NULL CHECK (decision IN ('allow','deny')),
        target_type TEXT,
        target_id TEXT,
        reason TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX audit_actor ON audit_log (actor, action);
      CREATE INDEX audit_target ON audit_log (target_type, target_id);

      CREATE TABLE action (
        id TEXT PRIMARY KEY,
        case_id TEXT,
        run_id TEXT,
        approval_id TEXT REFERENCES approval(id),
        idempotency_key TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL CHECK (state IN (
          'Draft','PendingApproval','Approved','Rejected','Queued','Dispatching',
          'ConfirmedSuccess','ConfirmedFailure','OutcomeUnknown','Reconciling',
          'NeedsOwner','Cancelled'
        )),
        payload_hash TEXT NOT NULL,
        recipient TEXT NOT NULL,
        target TEXT NOT NULL,
        version TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE action_attempt (
        id TEXT PRIMARY KEY,
        action_id TEXT NOT NULL REFERENCES action(id),
        attempt_no INTEGER NOT NULL,
        request_fingerprint TEXT NOT NULL,
        result TEXT,
        detail TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (action_id, attempt_no)
      );

      CREATE TABLE disclosure_record (
        id TEXT PRIMARY KEY,
        approval_id TEXT REFERENCES approval(id),
        recipient TEXT NOT NULL,
        purpose TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE draft_dependency (
        id TEXT PRIMARY KEY,
        action_id TEXT NOT NULL REFERENCES action(id),
        claim_id TEXT REFERENCES claim(id),
        passage_id TEXT REFERENCES passage(id),
        invalidated_at TEXT,
        UNIQUE (action_id, claim_id, passage_id),
        CHECK (claim_id IS NOT NULL OR passage_id IS NOT NULL)
      );
      CREATE INDEX draft_dependency_claim ON draft_dependency (claim_id);
      CREATE INDEX draft_dependency_passage ON draft_dependency (passage_id);

      CREATE TABLE workflow_run (
        id TEXT PRIMARY KEY,
        state TEXT NOT NULL,
        input_snapshot_hash TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE workflow_lease (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL UNIQUE REFERENCES workflow_run(id),
        holder TEXT NOT NULL,
        fencing_token TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  },
};
