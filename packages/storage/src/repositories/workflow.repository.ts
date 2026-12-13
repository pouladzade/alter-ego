import type { DatabaseConnection } from '../database';
import { newId } from '../id';

export interface WorkflowRun {
  id: string;
  state: string;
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

/**
 * Minimal durable run/lease records for Stage 2. A lease carries a monotonic
 * fencing token; a worker whose token is older than the current holder is
 * rejected, so a resumed run cannot re-send work it no longer owns.
 */
export class WorkflowRepository {
  constructor(private readonly db: DatabaseConnection) {}

  startRun(inputSnapshotHash: string | null): WorkflowRun {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO workflow_run (id, state, input_snapshot_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(id, 'running', inputSnapshotHash, now, now);
    return {
      id,
      state: 'running',
      inputSnapshotHash,
      createdAt: now,
      updatedAt: now,
    };
  }

  getRun(id: string): WorkflowRun | null {
    const row = this.db.prepare('SELECT * FROM workflow_run WHERE id = ?').get(id) as
      | {
          id: string;
          state: string;
          input_snapshot_hash: string | null;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      state: row.state,
      inputSnapshotHash: row.input_snapshot_hash,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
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

  /** True when the provided fencing token matches the current lease holder. */
  isCurrentLease(runId: string, fencingToken: string): boolean {
    const lease = this.getLease(runId);
    return lease !== null && lease.fencingToken === fencingToken;
  }
}
