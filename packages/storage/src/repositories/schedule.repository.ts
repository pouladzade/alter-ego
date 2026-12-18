import type { ScheduleWhen } from '@alter-ego/shared';
import { scheduleWhenSchema } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

export interface StoredSchedule {
  id: string;
  expert: string;
  task: string;
  input: Record<string, unknown>;
  when: ScheduleWhen;
  on: boolean;
  /** "Every N hours" counts from here. */
  countedFrom: string;
  nextAt: string | null;
  lastAt: string | null;
  lastNote: string | null;
  lastTaskId: string | null;
}

interface ScheduleRow {
  id: string;
  expert_id: string;
  task: string;
  input_json: string;
  when_json: string;
  enabled: number;
  counted_from: string;
  next_at: string | null;
  last_at: string | null;
  last_note: string | null;
  last_task_id: string | null;
}

function toSchedule(row: ScheduleRow): StoredSchedule {
  return {
    id: row.id,
    expert: row.expert_id,
    task: row.task,
    input: JSON.parse(row.input_json) as Record<string, unknown>,
    when: scheduleWhenSchema.parse(JSON.parse(row.when_json)),
    on: row.enabled === 1,
    countedFrom: row.counted_from,
    nextAt: row.next_at,
    lastAt: row.last_at,
    lastNote: row.last_note,
    lastTaskId: row.last_task_id,
  };
}

/** The owner's standing orders: which task, with what, and when. */
export class ScheduleRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(
    input: Pick<StoredSchedule, 'expert' | 'task' | 'input' | 'when' | 'nextAt'>,
    at: string,
  ): StoredSchedule {
    const id = newId();
    this.db
      .prepare(
        `INSERT INTO schedule (id, expert_id, task, input_json, when_json, counted_from, next_at,
                               created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.expert,
        input.task,
        JSON.stringify(input.input),
        JSON.stringify(input.when),
        at,
        input.nextAt,
        at,
        at,
      );
    return this.get(id) as StoredSchedule;
  }

  get(id: string): StoredSchedule | null {
    const row = this.db.prepare('SELECT * FROM schedule WHERE id = ?').get(id) as
      ScheduleRow | undefined;
    return row ? toSchedule(row) : null;
  }

  /** What comes next first; what is off or over last. */
  list(): StoredSchedule[] {
    const rows = this.db
      .prepare('SELECT * FROM schedule ORDER BY next_at IS NULL, next_at, id')
      .all() as ScheduleRow[];
    return rows.map(toSchedule);
  }

  due(now: string): StoredSchedule[] {
    const rows = this.db
      .prepare('SELECT * FROM schedule WHERE enabled = 1 AND next_at <= ? ORDER BY next_at, id')
      .all(now) as ScheduleRow[];
    return rows.map(toSchedule);
  }

  /** Saves what the owner changed. Its times are counted anew from now. */
  change(
    id: string,
    next: Pick<StoredSchedule, 'input' | 'when' | 'on' | 'nextAt' | 'countedFrom'>,
    at: string,
  ): void {
    this.db
      .prepare(
        `UPDATE schedule SET input_json = ?, when_json = ?, enabled = ?, next_at = ?,
                             counted_from = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        JSON.stringify(next.input),
        JSON.stringify(next.when),
        next.on ? 1 : 0,
        next.nextAt,
        next.countedFrom,
        at,
        id,
      );
  }

  /** Writes the next time before anything starts, so one time never runs twice. */
  advance(id: string, nextAt: string | null, at: string): void {
    this.db
      .prepare(
        `UPDATE schedule SET next_at = ?, last_at = ?, last_note = NULL,
                             enabled = CASE WHEN ? IS NULL THEN 0 ELSE enabled END
         WHERE id = ?`,
      )
      .run(nextAt, at, nextAt, id);
  }

  noteSkipped(id: string, note: string): void {
    this.db.prepare('UPDATE schedule SET last_note = ? WHERE id = ?').run(note, id);
  }

  noteStarted(id: string, taskId: string): void {
    this.db.prepare('UPDATE schedule SET last_task_id = ? WHERE id = ?').run(taskId, id);
  }

  /** Whether a schedule started this task. */
  isPlanned(taskId: string): boolean {
    return (
      this.db.prepare('SELECT 1 FROM schedule WHERE last_task_id = ? LIMIT 1').get(taskId) !==
      undefined
    );
  }

  /** The schedule that started this task, if any. */
  forTask(taskId: string): StoredSchedule | null {
    const row = this.db
      .prepare('SELECT * FROM schedule WHERE last_task_id = ? ORDER BY updated_at DESC, id LIMIT 1')
      .get(taskId) as ScheduleRow | undefined;
    return row ? toSchedule(row) : null;
  }

  remove(id: string): boolean {
    return this.db.prepare('DELETE FROM schedule WHERE id = ?').run(id).changes === 1;
  }
}
