import type { AgentTaskKind, EffectState } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';

export interface ActivityLedgerRow {
  id: string;
  taskId: string;
  kind: AgentTaskKind;
  target: string;
  state: EffectState;
  createdAt: string;
  amountMinor: number | null;
  currency: string | null;
}

export interface ActivityResult {
  taskId: string;
  kind: AgentTaskKind;
  finishedAt: string;
  result: Record<string, unknown>;
}

export interface ActivityCounts {
  running: number;
  waiting: number;
  unclear: number;
  lastActivityAt: string | null;
}

function placeholders(kinds: readonly string[]): string {
  return kinds.map(() => '?').join(', ');
}

/** Read-only views over tasks and the ledger, for the pages and reports of experts. */
export class ExpertActivityRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Ledger rows created in `[from, to)`, with the kind of their task, oldest first. */
  ledgerRows(fromIso: string, toIso: string): ActivityLedgerRow[] {
    const rows = this.db
      .prepare(
        `SELECT l.id, l.task_id, t.kind, l.target, l.state, l.created_at, l.amount_minor, l.currency
         FROM effect_ledger l JOIN agent_task t ON t.id = l.task_id
         WHERE l.created_at >= ? AND l.created_at < ?
         ORDER BY l.created_at, l.rowid`,
      )
      .all(fromIso, toIso) as {
      id: string;
      task_id: string;
      kind: AgentTaskKind;
      target: string;
      state: EffectState;
      created_at: string;
      amount_minor: number | null;
      currency: string | null;
    }[];
    return rows.map((r) => ({
      id: r.id,
      taskId: r.task_id,
      kind: r.kind,
      target: r.target,
      state: r.state,
      createdAt: r.created_at,
      amountMinor: r.amount_minor,
      currency: r.currency,
    }));
  }

  /** Results of tasks of these kinds that succeeded in `[from, to)`, oldest first. */
  results(kinds: readonly AgentTaskKind[], fromIso: string, toIso: string): ActivityResult[] {
    if (kinds.length === 0) {
      return [];
    }
    const rows = this.db
      .prepare(
        `SELECT id, kind, finished_at, result FROM agent_task
         WHERE status = 'succeeded' AND result IS NOT NULL AND kind IN (${placeholders(kinds)})
           AND finished_at >= ? AND finished_at < ?
         ORDER BY finished_at, id`,
      )
      .all(...kinds, fromIso, toIso) as {
      id: string;
      kind: AgentTaskKind;
      finished_at: string;
      result: string;
    }[];
    return rows.map((r) => ({
      taskId: r.id,
      kind: r.kind,
      finishedAt: r.finished_at,
      result: JSON.parse(r.result) as Record<string, unknown>,
    }));
  }

  counts(kinds: readonly AgentTaskKind[]): ActivityCounts {
    if (kinds.length === 0) {
      return { running: 0, waiting: 0, unclear: 0, lastActivityAt: null };
    }
    const task = this.db
      .prepare(
        `SELECT SUM(status = 'running') AS running, SUM(status = 'queued') AS waiting,
                MAX(COALESCE(finished_at, started_at, created_at)) AS last
         FROM agent_task WHERE kind IN (${placeholders(kinds)})`,
      )
      .get(...kinds) as { running: number | null; waiting: number | null; last: string | null };
    const unclear = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM effect_ledger l JOIN agent_task t ON t.id = l.task_id
         WHERE l.state = 'unknown' AND t.kind IN (${placeholders(kinds)})`,
      )
      .get(...kinds) as { n: number };
    return {
      running: task.running ?? 0,
      waiting: task.waiting ?? 0,
      unclear: unclear.n,
      lastActivityAt: task.last,
    };
  }
}
