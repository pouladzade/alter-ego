import type {
  CandidateClaim,
  CandidateClaimState,
  ProviderRun,
  ProviderRunKind,
  ProviderRunState,
  ProviderUsage,
  SourceKind,
  ValueType,
} from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface ProviderRunRow {
  id: string;
  kind: ProviderRunKind;
  state: ProviderRunState;
  case_id: string | null;
  conversation_id: string | null;
  prompt: string;
  result: string | null;
  blocked_reason: string | null;
  error: string | null;
  usage_id: string | null;
  created_at: string;
  updated_at: string;
}

interface ProviderUsageRow {
  id: string;
  run_id: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  started_at: string;
  finished_at: string | null;
}

interface CandidateClaimRow {
  id: string;
  run_id: string;
  subject_entity_id: string;
  field: string;
  value_type: ValueType;
  value: string;
  source_kind: SourceKind;
  source_ref: string | null;
  proposal: string;
  state: CandidateClaimState;
  created_at: string;
  decided_at: string | null;
}

function toRun(row: ProviderRunRow): ProviderRun {
  return {
    id: row.id,
    kind: row.kind,
    state: row.state,
    caseId: row.case_id,
    conversationId: row.conversation_id,
    prompt: row.prompt,
    result: row.result,
    blockedReason: row.blocked_reason,
    error: row.error,
    usageId: row.usage_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toUsage(row: ProviderUsageRow): ProviderUsage {
  return {
    id: row.id,
    runId: row.run_id,
    model: row.model,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

function toCandidate(row: CandidateClaimRow): CandidateClaim {
  return {
    id: row.id,
    runId: row.run_id,
    subjectEntityId: row.subject_entity_id,
    field: row.field,
    valueType: row.value_type,
    value: row.value,
    sourceKind: row.source_kind,
    sourceRef: row.source_ref,
    proposal: row.proposal,
    state: row.state,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  };
}

/**
 * Typed access to provider runs, usage, and candidate claims. Provider output
 * is never trusted as authority: candidate claims require owner acceptance.
 */
export class ProviderRepository {
  constructor(private readonly db: DatabaseConnection) {}

  createRun(input: {
    kind: ProviderRunKind;
    caseId: string | null;
    conversationId: string | null;
    prompt: string;
  }): ProviderRun {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO provider_run (
           id, kind, state, case_id, conversation_id, prompt, created_at, updated_at
         ) VALUES (?, ?, 'queued', ?, ?, ?, ?, ?)`,
      )
      .run(id, input.kind, input.caseId, input.conversationId, input.prompt, now, now);
    const created = this.getRun(id);
    if (!created) {
      throw new Error('failed to create provider run');
    }
    return created;
  }

  getRun(id: string): ProviderRun | null {
    const row = this.db.prepare('SELECT * FROM provider_run WHERE id = ?').get(id) as
      ProviderRunRow | undefined;
    return row ? toRun(row) : null;
  }

  listRuns(limit = 200): ProviderRun[] {
    const rows = this.db
      .prepare('SELECT * FROM provider_run ORDER BY created_at DESC LIMIT ?')
      .all(limit) as ProviderRunRow[];
    return rows.map(toRun);
  }

  setState(id: string, state: ProviderRunState): ProviderRun {
    this.db
      .prepare('UPDATE provider_run SET state = ?, updated_at = ? WHERE id = ?')
      .run(state, new Date().toISOString(), id);
    const updated = this.getRun(id);
    if (!updated) {
      throw new Error(`provider run not found: ${id}`);
    }
    return updated;
  }

  finish(
    id: string,
    state: 'completed' | 'failed' | 'cancelled',
    fields: { result?: string | null; error?: string | null; blockedReason?: string | null },
  ): ProviderRun {
    this.db
      .prepare(
        `UPDATE provider_run
         SET state = ?, result = ?, error = ?, blocked_reason = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        state,
        fields.result ?? null,
        fields.error ?? null,
        fields.blockedReason ?? null,
        new Date().toISOString(),
        id,
      );
    const updated = this.getRun(id);
    if (!updated) {
      throw new Error(`provider run not found: ${id}`);
    }
    return updated;
  }

  recordUsage(input: {
    runId: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    startedAt: string;
    finishedAt: string | null;
  }): ProviderUsage {
    const id = newId();
    this.db
      .prepare(
        `INSERT INTO provider_usage (
           id, run_id, model, input_tokens, output_tokens, started_at, finished_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.runId,
        input.model,
        input.inputTokens,
        input.outputTokens,
        input.startedAt,
        input.finishedAt,
      );
    this.db.prepare('UPDATE provider_run SET usage_id = ? WHERE id = ?').run(id, input.runId);
    const created = this.db.prepare('SELECT * FROM provider_usage WHERE id = ?').get(id) as
      ProviderUsageRow | undefined;
    if (!created) {
      throw new Error('failed to record provider usage');
    }
    return toUsage(created);
  }

  listUsage(runId?: string): ProviderUsage[] {
    const rows = (
      runId
        ? this.db
            .prepare('SELECT * FROM provider_usage WHERE run_id = ? ORDER BY started_at DESC')
            .all(runId)
        : this.db.prepare('SELECT * FROM provider_usage ORDER BY started_at DESC').all()
    ) as ProviderUsageRow[];
    return rows.map(toUsage);
  }

  createCandidateClaim(input: {
    runId: string;
    subjectEntityId: string;
    field: string;
    valueType: ValueType;
    value: string;
    sourceKind: SourceKind;
    sourceRef: string | null;
    proposal: string;
  }): CandidateClaim {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO candidate_claim (
           id, run_id, subject_entity_id, field, value_type, value, source_kind,
           source_ref, proposal, state, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      )
      .run(
        id,
        input.runId,
        input.subjectEntityId,
        input.field,
        input.valueType,
        input.value,
        input.sourceKind,
        input.sourceRef,
        input.proposal,
        now,
      );
    const created = this.db.prepare('SELECT * FROM candidate_claim WHERE id = ?').get(id) as
      CandidateClaimRow | undefined;
    if (!created) {
      throw new Error('failed to create candidate claim');
    }
    return toCandidate(created);
  }

  getCandidateClaim(id: string): CandidateClaim | null {
    const row = this.db.prepare('SELECT * FROM candidate_claim WHERE id = ?').get(id) as
      CandidateClaimRow | undefined;
    return row ? toCandidate(row) : null;
  }

  listCandidateClaims(state?: CandidateClaimState): CandidateClaim[] {
    const rows = (
      state
        ? this.db
            .prepare('SELECT * FROM candidate_claim WHERE state = ? ORDER BY created_at DESC')
            .all(state)
        : this.db.prepare('SELECT * FROM candidate_claim ORDER BY created_at DESC').all()
    ) as CandidateClaimRow[];
    return rows.map(toCandidate);
  }

  decideCandidateClaim(id: string, decision: 'accepted' | 'rejected'): CandidateClaim {
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE candidate_claim SET state = ?, decided_at = ? WHERE id = ?')
      .run(decision, now, id);
    const updated = this.getCandidateClaim(id);
    if (!updated) {
      throw new Error(`candidate claim not found: ${id}`);
    }
    return updated;
  }
}
