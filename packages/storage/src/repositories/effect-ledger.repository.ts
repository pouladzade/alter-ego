import type { EffectState } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import type { EffectTarget } from '../effect-target';
import { newId } from '../id';

export interface LedgerRow {
  id: string;
  taskId: string;
  target: string;
  state: EffectState;
  attempts: number;
  createdAt: string;
  note: string | null;
}

interface Row {
  id: string;
  task_id: string;
  target: string;
  state: EffectState;
  attempts: number;
  created_at: string;
  note: string | null;
}

function toRow(row: Row): LedgerRow {
  return {
    id: row.id,
    taskId: row.task_id,
    target: row.target,
    state: row.state,
    attempts: row.attempts,
    createdAt: row.created_at,
    note: row.note,
  };
}

/** Outgoing actions: reserved before they happen, settled afterwards. */
export class EffectLedgerRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Runs checks and the reservation as one step, so two tasks cannot share a free place. */
  atomically<T>(work: () => T): T {
    return this.db.transaction(work).immediate();
  }

  insert(
    taskId: string,
    target: EffectTarget,
    state: EffectState,
    at: string,
    note: string | null = null,
  ): LedgerRow {
    const id = newId();
    this.db
      .prepare(
        `INSERT INTO effect_ledger
           (id, task_id, target, site, content_hash, state, created_at, settled_at, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        taskId,
        target.key,
        target.site,
        target.contentHash,
        state,
        at,
        state === 'reserved' ? null : at,
        note,
      );
    return { id, taskId, target: target.key, state, attempts: 1, createdAt: at, note };
  }

  /** The action that stands in the way of doing `target` again, if any. */
  blocking(target: string): LedgerRow | null {
    const row = this.db
      .prepare(
        `SELECT * FROM effect_ledger WHERE target = ? AND state <> 'failed'
         ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      )
      .get(target) as Row | undefined;
    return row ? toRow(row) : null;
  }

  /** The latest action of a task. */
  forTask(taskId: string): LedgerRow | null {
    const row = this.db
      .prepare(
        'SELECT * FROM effect_ledger WHERE task_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
      )
      .get(taskId) as Row | undefined;
    return row ? toRow(row) : null;
  }

  /** Every action of a task, oldest first. A task of an expert may hold several. */
  rowsOf(taskId: string): LedgerRow[] {
    const rows = this.db
      .prepare('SELECT * FROM effect_ledger WHERE task_id = ? ORDER BY created_at, rowid')
      .all(taskId) as Row[];
    return rows.map(toRow);
  }

  countAttempt(id: string): void {
    this.db.prepare('UPDATE effect_ledger SET attempts = attempts + 1 WHERE id = ?').run(id);
  }

  settle(id: string, state: Exclude<EffectState, 'reserved'>, at: string, note: string): void {
    this.db
      .prepare('UPDATE effect_ledger SET state = ?, settled_at = ?, note = ? WHERE id = ?')
      .run(state, at, note.slice(0, 500), id);
  }

  /** Times of all attempts since `sinceIso`, newest first. Failed and unclear ones count too. */
  timesSince(sinceIso: string): string[] {
    const rows = this.db
      .prepare(
        'SELECT created_at AS at FROM effect_ledger WHERE created_at >= ? ORDER BY created_at DESC',
      )
      .all(sinceIso) as { at: string }[];
    return rows.map((r) => r.at);
  }
}
