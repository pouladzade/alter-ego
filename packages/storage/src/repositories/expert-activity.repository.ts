import type { AgentTaskKind, EffectState } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';

export interface ActivityLedgerRow {
  id: string;
  taskId: string;
  kind: AgentTaskKind;
  /** The expert and task, for tasks that name them (`expert_task`). */
  expert: string | null;
  task: string | null;
  target: string;
  state: EffectState;
  createdAt: string;
  amountMinor: number | null;
  currency: string | null;
}

export interface ActivityResult {
  taskId: string;
  kind: AgentTaskKind;
  expert: string | null;
  task: string | null;
  finishedAt: string;
  result: Record<string, unknown>;
}

export interface ActivityCounts {
  running: number;
  unclear: number;
  lastActivityAt: string | null;
}

/** Which tasks belong to an expert: the fixed kinds it took over, and every task that names it. */
export interface TaskScope {
  expert: string;
  kinds: readonly AgentTaskKind[];
}

const NAMED = `CASE WHEN t.kind = 'expert_task' THEN json_extract(t.payload, '$.expert') END AS expert,
                CASE WHEN t.kind = 'expert_task' THEN json_extract(t.payload, '$.task') END AS task`;

function within(scope: TaskScope): { sql: string; values: string[] } {
  return {
    sql: `(t.kind IN (${scope.kinds.map(() => '?').join(', ')})
           OR (t.kind = 'expert_task' AND json_extract(t.payload, '$.expert') = ?))`,
    values: [...scope.kinds, scope.expert],
  };
}

/** Read-only views over tasks and the ledger, for the pages and reports of experts. */
export class ExpertActivityRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Ledger rows created in `[from, to)`, with the kind of their task, oldest first. */
  ledgerRows(fromIso: string, toIso: string): ActivityLedgerRow[] {
    const rows = this.db
      .prepare(
        `SELECT l.id, l.task_id, t.kind, ${NAMED}, l.target, l.state, l.created_at,
                l.amount_minor, l.currency
         FROM effect_ledger l JOIN agent_task t ON t.id = l.task_id
         WHERE l.created_at >= ? AND l.created_at < ?
         ORDER BY l.created_at, l.rowid`,
      )
      .all(fromIso, toIso) as {
      id: string;
      task_id: string;
      kind: AgentTaskKind;
      expert: string | null;
      task: string | null;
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
      expert: r.expert,
      task: r.task,
      target: r.target,
      state: r.state,
      createdAt: r.created_at,
      amountMinor: r.amount_minor,
      currency: r.currency,
    }));
  }

  /** Results of an expert's tasks that succeeded in `[from, to)`, oldest first. */
  results(scope: TaskScope, fromIso: string, toIso: string): ActivityResult[] {
    const { sql, values } = within(scope);
    const rows = this.db
      .prepare(
        `SELECT t.id, t.kind, ${NAMED}, t.finished_at, t.result FROM agent_task t
         WHERE t.status = 'succeeded' AND t.result IS NOT NULL AND ${sql}
           AND t.finished_at >= ? AND t.finished_at < ?
         ORDER BY t.finished_at, t.id`,
      )
      .all(...values, fromIso, toIso) as {
      id: string;
      kind: AgentTaskKind;
      expert: string | null;
      task: string | null;
      finished_at: string;
      result: string;
    }[];
    return rows.map((r) => ({
      taskId: r.id,
      kind: r.kind,
      expert: r.expert,
      task: r.task,
      finishedAt: r.finished_at,
      result: JSON.parse(r.result) as Record<string, unknown>,
    }));
  }

  counts(scope: TaskScope): ActivityCounts {
    const { sql, values } = within(scope);
    const task = this.db
      .prepare(
        `SELECT SUM(t.status = 'running') AS running,
                MAX(COALESCE(t.finished_at, t.started_at, t.created_at)) AS last
         FROM agent_task t WHERE ${sql}`,
      )
      .get(...values) as { running: number | null; last: string | null };
    const unclear = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM effect_ledger l JOIN agent_task t ON t.id = l.task_id
         WHERE l.state = 'unknown' AND ${sql}`,
      )
      .get(...values) as { n: number };
    return {
      running: task.running ?? 0,
      unclear: unclear.n,
      lastActivityAt: task.last,
    };
  }
}
