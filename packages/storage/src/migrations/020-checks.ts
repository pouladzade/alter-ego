import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Checks that remember: one run of a task that only looks remembers what it saw
 * (`check_seen`) and turns what is new into a `news_item`. Both are removed with
 * their schedule.
 */
export const checksMigration: Migration = {
  version: 20,
  name: 'checks',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE check_seen (
        schedule_id TEXT NOT NULL REFERENCES schedule (id) ON DELETE CASCADE,
        key_hash TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        PRIMARY KEY (schedule_id, key_hash)
      );
      CREATE TABLE news_item (
        id TEXT PRIMARY KEY,
        schedule_id TEXT NOT NULL REFERENCES schedule (id) ON DELETE CASCADE,
        expert_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        title TEXT NOT NULL,
        line TEXT NOT NULL,
        address TEXT NOT NULL,
        found_at TEXT NOT NULL,
        show_from TEXT NOT NULL,
        dismissed_at TEXT NULL
      );
      CREATE INDEX idx_news_item_show_from ON news_item (show_from);
    `);
  },
};
