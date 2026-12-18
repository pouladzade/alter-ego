import type { DatabaseConnection } from '../database';
import { newId } from '../id';

/** What one check remembered about one address it saw. */
export interface StoredNewsItem {
  id: string;
  scheduleId: string;
  expertId: string;
  taskId: string;
  title: string;
  line: string;
  address: string;
  foundAt: string;
  showFrom: string;
  dismissedAt: string | null;
}

/** A new item to remember, already keyed and cut. */
export interface NewNewsItem {
  scheduleId: string;
  expertId: string;
  taskId: string;
  title: string;
  line: string;
  address: string;
  foundAt: string;
  showFrom: string;
  key: string;
}

interface NewsRow {
  id: string;
  schedule_id: string;
  expert_id: string;
  task_id: string;
  title: string;
  line: string;
  address: string;
  found_at: string;
  show_from: string;
  dismissed_at: string | null;
}

function toNews(row: NewsRow): StoredNewsItem {
  return {
    id: row.id,
    scheduleId: row.schedule_id,
    expertId: row.expert_id,
    taskId: row.task_id,
    title: row.title,
    line: row.line,
    address: row.address,
    foundAt: row.found_at,
    showFrom: row.show_from,
    dismissedAt: row.dismissed_at,
  };
}

/** Memory of a check (`check_seen`) and the news it found (`news_item`). */
export class ChecksRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** The keys one schedule has seen already, by their SHA-256 hash. */
  seenKeys(scheduleId: string): Set<string> {
    const rows = this.db
      .prepare('SELECT key_hash FROM check_seen WHERE schedule_id = ?')
      .all(scheduleId) as Array<{ key_hash: string }>;
    return new Set(rows.map((r) => r.key_hash));
  }

  /** Remembers the new keys and their news items in one transaction. */
  record(items: readonly NewNewsItem[], at: string): void {
    const seen = this.db.prepare(
      'INSERT INTO check_seen (schedule_id, key_hash, first_seen_at) VALUES (?, ?, ?)',
    );
    const news = this.db.prepare(
      `INSERT INTO news_item
         (id, schedule_id, expert_id, task_id, title, line, address, found_at, show_from, dismissed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    );
    this.db.transaction(() => {
      for (const item of items) {
        seen.run(item.scheduleId, item.key, at);
        news.run(
          newId(),
          item.scheduleId,
          item.expertId,
          item.taskId,
          item.title,
          item.line,
          item.address,
          item.foundAt,
          item.showFrom,
        );
      }
    })();
  }

  /** News that is not dismissed and due now, newest first. */
  listVisible(now: string, limit: number): StoredNewsItem[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM news_item
         WHERE dismissed_at IS NULL AND show_from <= ?
         ORDER BY found_at DESC, id DESC LIMIT ?`,
      )
      .all(now, limit) as NewsRow[];
    return rows.map(toNews);
  }

  get(id: string): StoredNewsItem | null {
    const row = this.db.prepare('SELECT * FROM news_item WHERE id = ?').get(id) as
      NewsRow | undefined;
    return row ? toNews(row) : null;
  }

  /** Dismisses one visible item; false when it is gone or already dismissed. */
  dismiss(id: string, at: string): boolean {
    return (
      this.db
        .prepare('UPDATE news_item SET dismissed_at = ? WHERE id = ? AND dismissed_at IS NULL')
        .run(at, id).changes === 1
    );
  }

  /** Dismisses only the given visible items; the rest, including what the owner never saw, stay. */
  dismissMany(ids: readonly string[], at: string): void {
    const dismiss = this.db.prepare(
      'UPDATE news_item SET dismissed_at = ? WHERE id = ? AND dismissed_at IS NULL',
    );
    this.db.transaction(() => {
      for (const id of ids) dismiss.run(at, id);
    })();
  }
}
