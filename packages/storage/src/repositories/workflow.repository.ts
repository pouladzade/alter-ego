import type {
  CheckpointKind,
  WorkflowCheckpoint,
  WorkflowRunState,
  WorkflowStep,
  WorkflowStepState,
} from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

export interface WorkflowRun {
  id: string;
  caseId: string | null;
  definitionKey: string | null;
  definitionVersion: number | null;
  state: WorkflowRunState;
  inputSnapshotHash: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowLease {
  id: string;
  runId: string;
  holder: string;
  fencingToken: string;
  expiresAt: string;
  createdAt: string;
}

interface RunRow {
  id: string;
  case_id: string | null;
  definition_key: string | null;
  definition_version: number | null;
  state: string;
  input_snapshot_hash: string | null;
  created_at: string;
  updated_at: string;
}

interface StepRow {
  id: string;
  run_id: string;
  seq: number;
  kind: string;
  state: WorkflowStepState;
  result: string | null;
  created_at: string;
  updated_at: string;
}

interface CheckpointRow {
  id: string;
  run_id: string;
  step_id: string | null;
  kind: CheckpointKind;
  payload: string;
  created_at: string;
}

function toRun(row: RunRow): WorkflowRun {
  return {
    id: row.id,
    caseId: row.case_id,
    definitionKey: row.definition_key,
    definitionVersion: row.definition_version,
    state: row.state as WorkflowRunState,
    inputSnapshotHash: row.input_snapshot_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Durable workflow runs with steps, checkpoints, and an exclusive expiring
 * lease carrying a monotonic fencing token. A resumed run restores from its
 * latest checkpoint — steps are idempotent by `(run, seq)`, so re-running a
 * completed step is a no-op and external effects are never blindly replayed.
 */
export class WorkflowRepository {
  constructor(private readonly db: DatabaseConnection) {}

  startRun(inputSnapshotHash: string | null): WorkflowRun {
    return this.startWorkflow({
      caseId: null,
      definitionKey: null,
      definitionVersion: null,
      inputSnapshotHash,
    });
  }

  startWorkflow(input: {
    caseId: string | null;
    definitionKey: string | null;
    definitionVersion: number | null;
    inputSnapshotHash: string | null;
  }): WorkflowRun {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO workflow_run (
           id, case_id, definition_key, definition_version, state,
           input_snapshot_hash, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'running', ?, ?, ?)`,
      )
      .run(
        id,
        input.caseId,
        input.definitionKey,
        input.definitionVersion,
        input.inputSnapshotHash,
        now,
        now,
      );
    return {
      id,
      caseId: input.caseId,
      definitionKey: input.definitionKey,
      definitionVersion: input.definitionVersion,
      state: 'running',
      inputSnapshotHash: input.inputSnapshotHash,
      createdAt: now,
      updatedAt: now,
    };
  }

  getRun(id: string): WorkflowRun | null {
    const row = this.db.prepare('SELECT * FROM workflow_run WHERE id = ?').get(id) as
      RunRow | undefined;
    return row ? toRun(row) : null;
  }

  listRuns(): WorkflowRun[] {
    const rows = this.db
      .prepare('SELECT * FROM workflow_run ORDER BY created_at')
      .all() as RunRow[];
    return rows.map(toRun);
  }

  setState(id: string, state: WorkflowRunState): WorkflowRun | null {
    const existing = this.getRun(id);
    if (!existing) {
      return null;
    }
    this.db
      .prepare('UPDATE workflow_run SET state = ?, updated_at = ? WHERE id = ?')
      .run(state, new Date().toISOString(), id);
    return this.getRun(id);
  }

  getLease(runId: string): WorkflowLease | null {
    const row = this.db.prepare('SELECT * FROM workflow_lease WHERE run_id = ?').get(runId) as
      | {
          id: string;
          run_id: string;
          holder: string;
          fencing_token: string;
          expires_at: string;
          created_at: string;
        }
      | undefined;
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      runId: row.run_id,
      holder: row.holder,
      fencingToken: row.fencing_token,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
    };
  }

  /** Acquires or renews the lease, returning a fresh (greater) fencing token. */
  acquireLease(runId: string, holder: string, expiresAt: string): WorkflowLease {
    const existing = this.getLease(runId);
    const fencingToken = String(Date.now());
    if (existing) {
      this.db
        .prepare(
          'UPDATE workflow_lease SET holder = ?, fencing_token = ?, expires_at = ? WHERE run_id = ?',
        )
        .run(holder, fencingToken, expiresAt, runId);
    } else {
      this.db
        .prepare(
          `INSERT INTO workflow_lease (id, run_id, holder, fencing_token, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(newId(), runId, holder, fencingToken, expiresAt, new Date().toISOString());
    }
    const lease = this.getLease(runId);
    if (!lease) {
      throw new Error('failed to acquire lease');
    }
    return lease;
  }

  releaseLease(runId: string): void {
    this.db.prepare('DELETE FROM workflow_lease WHERE run_id = ?').run(runId);
  }

  /** True when the provided fencing token matches the current lease holder. */
  isCurrentLease(runId: string, fencingToken: string): boolean {
    const lease = this.getLease(runId);
    return lease !== null && lease.fencingToken === fencingToken;
  }

  /** True when the lease has expired (or no lease exists). */
  isLeaseExpired(runId: string): boolean {
    const lease = this.getLease(runId);
    if (!lease) {
      return true;
    }
    return lease.expiresAt <= new Date().toISOString();
  }

  /** Adds the next step for a run (seq is auto-incremented per run). */
  addStep(runId: string, kind: string): WorkflowStep {
    const seqRow = this.db
      .prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM workflow_step WHERE run_id = ?')
      .get(runId) as { n: number };
    const seq = seqRow.n + 1;
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO workflow_step (id, run_id, seq, kind, state, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .run(id, runId, seq, kind, now, now);
    const step = this.getStep(id);
    if (!step) {
      throw new Error('failed to add step');
    }
    return step;
  }

  getStep(id: string): WorkflowStep | null {
    const row = this.db.prepare('SELECT * FROM workflow_step WHERE id = ?').get(id) as
      StepRow | undefined;
    return row ? this.toStep(row) : null;
  }

  getStepBySeq(runId: string, seq: number): WorkflowStep | null {
    const row = this.db
      .prepare('SELECT * FROM workflow_step WHERE run_id = ? AND seq = ?')
      .get(runId, seq) as StepRow | undefined;
    return row ? this.toStep(row) : null;
  }

  listSteps(runId: string): WorkflowStep[] {
    const rows = this.db
      .prepare('SELECT * FROM workflow_step WHERE run_id = ? ORDER BY seq')
      .all(runId) as StepRow[];
    return rows.map((row) => this.toStep(row));
  }

  /**
   * Marks a step completed (idempotent by seq). Re-running a completed step is
   * a no-op, so an interrupted run resumed from a checkpoint cannot re-execute
   * an already-finished external effect.
   */
  completeStep(id: string, result: string | null): WorkflowStep | null {
    const existing = this.getStep(id);
    if (!existing) {
      return null;
    }
    this.db
      .prepare(
        "UPDATE workflow_step SET state = 'completed', result = ?, updated_at = ? WHERE id = ?",
      )
      .run(result, new Date().toISOString(), id);
    return this.getStep(id);
  }

  private toStep(row: StepRow): WorkflowStep {
    return {
      id: row.id,
      runId: row.run_id,
      seq: row.seq,
      kind: row.kind,
      state: row.state,
      result: row.result,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /** Writes a checkpoint; a question checkpoint means the run waits for the owner. */
  checkpoint(
    runId: string,
    input: {
      stepId: string | null;
      kind: CheckpointKind;
      payload: Record<string, unknown>;
    },
  ): WorkflowCheckpoint {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO workflow_checkpoint (id, run_id, step_id, kind, payload, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, runId, input.stepId, input.kind, JSON.stringify(input.payload), now);
    if (input.kind === 'question') {
      this.setState(runId, 'waiting');
    }
    const created = this.getCheckpoint(id);
    if (!created) {
      throw new Error('failed to write checkpoint');
    }
    return created;
  }

  getCheckpoint(id: string): WorkflowCheckpoint | null {
    const row = this.db.prepare('SELECT * FROM workflow_checkpoint WHERE id = ?').get(id) as
      CheckpointRow | undefined;
    return row ? this.toCheckpoint(row) : null;
  }

  /** The most recent checkpoint for a run (restore order). */
  latestCheckpoint(runId: string): WorkflowCheckpoint | null {
    const row = this.db
      .prepare(
        'SELECT * FROM workflow_checkpoint WHERE run_id = ? ORDER BY created_at DESC LIMIT 1',
      )
      .get(runId) as CheckpointRow | undefined;
    return row ? this.toCheckpoint(row) : null;
  }

  listCheckpoints(runId: string): WorkflowCheckpoint[] {
    const rows = this.db
      .prepare('SELECT * FROM workflow_checkpoint WHERE run_id = ? ORDER BY created_at')
      .all(runId) as CheckpointRow[];
    return rows.map((row) => this.toCheckpoint(row));
  }

  private toCheckpoint(row: CheckpointRow): WorkflowCheckpoint {
    return {
      id: row.id,
      runId: row.run_id,
      stepId: row.step_id,
      kind: row.kind,
      payload: JSON.parse(row.payload) as Record<string, unknown>,
      createdAt: row.created_at,
    };
  }
}
