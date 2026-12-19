import type { AgentEvent, AgentEventType } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';

interface EventRow {
  id: number;
  task_id: string | null;
  at: string;
  type: AgentEventType;
  text: string;
  data: string | null;
}

/** Events longer than this are truncated on append (see `capText`). */
const MAX_TEXT_CHARS = 2000;
/** What the owner and the clone say to each other is kept whole, up to this. */
const MAX_TALK_CHARS = 20_000;
/** Serialized `data` larger than this is replaced with `{"truncated":true}`. */
const MAX_DATA_BYTES = 16 * 1024;

function toEvent(row: EventRow): AgentEvent {
  return {
    id: row.id,
    taskId: row.task_id,
    at: row.at,
    type: row.type,
    text: row.text,
    data: row.data === null ? null : (JSON.parse(row.data) as Record<string, unknown>),
  };
}

/** Caps `text` at `max` characters, truncating and appending an ellipsis. */
function capText(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max - 1)}…`;
}

/** Serializes event data, replacing oversized payloads with a truncation marker. */
function serializeData(data: Record<string, unknown> | null | undefined): string | null {
  if (data === null || data === undefined) {
    return null;
  }
  const json = JSON.stringify(data);
  if (Buffer.byteLength(json, 'utf8') > MAX_DATA_BYTES) {
    return JSON.stringify({ truncated: true });
  }
  return json;
}

/** Append-only timeline of agent steps and owner chat messages. */
export class AgentEventRepository {
  constructor(private readonly db: DatabaseConnection) {}

  append(input: {
    taskId: string | null;
    type: AgentEventType;
    text: string;
    data?: Record<string, unknown> | null;
    at: string;
  }): AgentEvent {
    const talk = input.taskId === null && (input.type === 'owner' || input.type === 'assistant');
    const text = capText(input.text, talk ? MAX_TALK_CHARS : MAX_TEXT_CHARS);
    const info = this.db
      .prepare('INSERT INTO agent_event (task_id, at, type, text, data) VALUES (?, ?, ?, ?, ?)')
      .run(input.taskId, input.at, input.type, text, serializeData(input.data));
    const row = this.db
      .prepare('SELECT * FROM agent_event WHERE id = ?')
      .get(info.lastInsertRowid) as EventRow;
    return toEvent(row);
  }

  /** Events ordered by id ascending; `limit` defaults to 200 and caps at 1000. */
  list(options: { afterId?: number; taskId?: string; limit?: number } = {}): AgentEvent[] {
    const requested = options.limit ?? 200;
    const limit = Math.min(Math.max(Math.trunc(requested), 0), 1000);

    const clauses: string[] = [];
    const params: unknown[] = [];
    if (options.afterId !== undefined) {
      clauses.push('id > ?');
      params.push(options.afterId);
    }
    if (options.taskId !== undefined) {
      clauses.push('task_id = ?');
      params.push(options.taskId);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

    const rows = this.db
      .prepare(`SELECT * FROM agent_event ${where} ORDER BY id ASC LIMIT ?`)
      .all(...params, limit) as EventRow[];
    return rows.map(toEvent);
  }

  /** The newest messages between the owner and the clone before `beforeId`, oldest first. */
  talkBefore(beforeId: number, limit: number): AgentEvent[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM agent_event
         WHERE id < ? AND task_id IS NULL AND type IN ('owner', 'assistant')
         ORDER BY id DESC LIMIT ?`,
      )
      .all(beforeId, limit) as EventRow[];
    return rows
      .reverse()
      .map(toEvent)
      .filter((event) => event.data?.['relay'] !== true);
  }

  /** Errors from `iso` on, oldest first; with too many, the newest ones. */
  errorsSince(iso: string, limit: number): AgentEvent[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM agent_event WHERE type = 'error' AND at >= ? ORDER BY id DESC LIMIT ?`,
      )
      .all(iso, limit) as EventRow[];
    return rows.reverse().map(toEvent);
  }

  /** Where the owner last started a new conversation with the clone; 0 when never. */
  latestFreshStart(): number {
    const row = this.db
      .prepare(
        `SELECT MAX(id) AS id FROM agent_event
         WHERE type = 'status' AND task_id IS NULL AND json_extract(data, '$.fresh') = 1`,
      )
      .get() as { id: number | null } | undefined;
    return row?.id ?? 0;
  }

  /** Highest event id recorded so far; 0 when the log is empty. */
  latestId(): number {
    const row = this.db.prepare('SELECT MAX(id) AS id FROM agent_event').get() as
      { id: number | null } | undefined;
    return row?.id ?? 0;
  }

  /** Deletes events older than `iso` (exclusive) and returns the count removed. */
  pruneOlderThan(iso: string): number {
    const info = this.db.prepare('DELETE FROM agent_event WHERE at < ?').run(iso);
    return info.changes;
  }
}
