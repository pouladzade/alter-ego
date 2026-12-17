import type { DatabaseConnection } from '../database';
import { newId } from '../id';

/** What the clone does once its tasks are finished. */
export interface FollowUp {
  id: string;
  taskIds: string[];
  what: string;
  /** How many times it has gone on by itself since the owner last said something. */
  step: number;
}

interface FollowUpRow {
  id: string;
  task_ids_json: string;
  what: string;
  step: number;
}

export class FollowUpRepository {
  constructor(private readonly db: DatabaseConnection) {}

  add(input: Omit<FollowUp, 'id'>, at: string): FollowUp {
    const id = newId();
    this.db
      .prepare(
        `INSERT INTO follow_up (id, task_ids_json, what, step, created_at) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, JSON.stringify(input.taskIds), input.what, input.step, at);
    return { id, ...input };
  }

  waiting(): FollowUp[] {
    const rows = this.db
      .prepare(`SELECT * FROM follow_up WHERE state = 'waiting' ORDER BY created_at, id`)
      .all() as FollowUpRow[];
    return rows.map((row) => ({
      id: row.id,
      taskIds: JSON.parse(row.task_ids_json) as string[],
      what: row.what,
      step: row.step,
    }));
  }

  /** Ends it before anything starts, so it never happens twice. */
  end(id: string, state: 'done' | 'dropped', at: string): boolean {
    return (
      this.db
        .prepare(`UPDATE follow_up SET state = ?, ended_at = ? WHERE id = ? AND state = 'waiting'`)
        .run(state, at, id).changes === 1
    );
  }
}
