import type {
  AgentSettings,
  AgentTask,
  AgentTaskKind,
  AgentTaskStatus,
  UpdateAgentSettingsInput,
} from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface TaskRow {
  id: string;
  kind: AgentTaskKind;
  status: AgentTaskStatus;
  payload: string;
  result: string | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  approved_at: string | null;
}

interface SettingsRow {
  paused: number;
  paused_reason: string | null;
  daily_cap: number;
  pacing_seconds: number;
  break_after: number;
  break_minutes: number;
  profile: string;
  character: string;
  updated_at: string;
}

function toTask(row: TaskRow): AgentTask {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
    result: row.result === null ? null : (JSON.parse(row.result) as Record<string, unknown>),
    error: row.error,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    ...(row.approved_at === null ? {} : { approvedAt: row.approved_at }),
  };
}

function toSettings(row: SettingsRow): AgentSettings {
  return {
    paused: row.paused === 1,
    pausedReason: row.paused_reason,
    dailyCap: row.daily_cap,
    pacingSeconds: row.pacing_seconds,
    breakAfter: row.break_after,
    breakMinutes: row.break_minutes,
    profile: row.profile,
    character: row.character,
    updatedAt: row.updated_at,
  };
}

/** Task queue and autopilot settings for the browser agent. */
export class AgentTaskRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(kind: AgentTaskKind, payload: Record<string, unknown>): AgentTask {
    const id = newId();
    this.db
      .prepare(
        `INSERT INTO agent_task (id, kind, status, payload, created_at) VALUES (?, ?, 'queued', ?, ?)`,
      )
      .run(id, kind, JSON.stringify(payload), new Date().toISOString());
    return this.require(id);
  }

  get(id: string): AgentTask | null {
    const row = this.db.prepare('SELECT * FROM agent_task WHERE id = ?').get(id) as
      TaskRow | undefined;
    return row ? toTask(row) : null;
  }

  private require(id: string): AgentTask {
    const task = this.get(id);
    if (!task) {
      throw new Error(`agent task ${id} not found`);
    }
    return task;
  }

  list(limit = 100): AgentTask[] {
    const rows = this.db
      .prepare('SELECT * FROM agent_task ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(limit) as TaskRow[];
    return rows.map(toTask);
  }

  /** Queued tasks, oldest first. */
  queued(limit = 50): AgentTask[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM agent_task WHERE status = 'queued' ORDER BY created_at ASC, id ASC LIMIT ?`,
      )
      .all(limit) as TaskRow[];
    return rows.map(toTask);
  }

  running(): AgentTask[] {
    const rows = this.db
      .prepare(`SELECT * FROM agent_task WHERE status = 'running'`)
      .all() as TaskRow[];
    return rows.map(toTask);
  }

  hasRunning(): boolean {
    return (
      this.db.prepare(`SELECT 1 FROM agent_task WHERE status = 'running' LIMIT 1`).get() !==
      undefined
    );
  }

  /** Atomically moves a queued task to running; false if it was no longer queued. */
  markRunning(id: string): boolean {
    const info = this.db
      .prepare(
        `UPDATE agent_task SET status = 'running', started_at = ? WHERE id = ? AND status = 'queued'`,
      )
      .run(new Date().toISOString(), id);
    return info.changes === 1;
  }

  /** Puts a running task back in the queue, at its old place; false if it was not running. */
  requeue(id: string): boolean {
    const info = this.db
      .prepare(
        `UPDATE agent_task SET status = 'queued', started_at = NULL WHERE id = ? AND status = 'running'`,
      )
      .run(id);
    return info.changes === 1;
  }

  /** Finishes a running task; false if it was not running. */
  finish(
    id: string,
    status: 'succeeded' | 'failed',
    result: Record<string, unknown> | null,
    error: string | null,
  ): boolean {
    const info = this.db
      .prepare(
        `UPDATE agent_task SET status = ?, result = ?, error = ?, finished_at = ?
         WHERE id = ? AND status = 'running'`,
      )
      .run(
        status,
        result === null ? null : JSON.stringify(result),
        error,
        new Date().toISOString(),
        id,
      );
    return info.changes === 1;
  }

  /** Tasks that ended and that the owner has not heard about, oldest first. */
  untold(): AgentTask[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM agent_task WHERE told = 0 AND status IN ('succeeded', 'failed')
         ORDER BY finished_at, id`,
      )
      .all() as TaskRow[];
    return rows.map(toTask);
  }

  markTold(ids: readonly string[]): void {
    const tell = this.db.prepare('UPDATE agent_task SET told = 1 WHERE id = ?');
    this.db.transaction(() => ids.forEach((id) => tell.run(id)))();
  }

  /** Cancels a task that has not started; false if already running or done. */
  cancel(id: string): boolean {
    const info = this.db
      .prepare(
        `UPDATE agent_task SET status = 'cancelled', finished_at = ? WHERE id = ? AND status = 'queued'`,
      )
      .run(new Date().toISOString(), id);
    return info.changes === 1;
  }

  /** The owner's OK for this one task; false if it is not waiting any more. */
  approve(id: string, at: string): boolean {
    return (
      this.db
        .prepare(`UPDATE agent_task SET approved_at = ? WHERE id = ? AND status = 'queued'`)
        .run(at, id).changes === 1
    );
  }

  /** Tasks of one kind that are waiting or running. */
  open(kind: AgentTaskKind): AgentTask[] {
    const rows = this.db
      .prepare(`SELECT * FROM agent_task WHERE kind = ? AND status IN ('queued','running')`)
      .all(kind) as TaskRow[];
    return rows.map(toTask);
  }

  getSettings(): AgentSettings {
    const row = this.db.prepare('SELECT * FROM agent_settings WHERE id = 1').get() as SettingsRow;
    return toSettings(row);
  }

  updateSettings(input: UpdateAgentSettingsInput): AgentSettings {
    const current = this.getSettings();
    const next = { ...current, ...input };
    this.db
      .prepare(
        `UPDATE agent_settings SET paused = ?, paused_reason = ?, daily_cap = ?, pacing_seconds = ?,
           break_after = ?, break_minutes = ?, profile = ?, character = ?, updated_at = ? WHERE id = 1`,
      )
      .run(
        next.paused ? 1 : 0,
        next.paused ? (current.paused ? current.pausedReason : 'paused by owner') : null,
        next.dailyCap,
        next.pacingSeconds,
        next.breakAfter,
        next.breakMinutes,
        next.profile,
        next.character,
        new Date().toISOString(),
      );
    return this.getSettings();
  }

  /** Pauses the agent with a reason (used for site warnings). */
  pause(reason: string): AgentSettings {
    this.db
      .prepare(
        `UPDATE agent_settings SET paused = 1, paused_reason = ?, updated_at = ? WHERE id = 1`,
      )
      .run(reason, new Date().toISOString());
    return this.getSettings();
  }
}
