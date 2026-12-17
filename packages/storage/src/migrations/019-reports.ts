import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Whether the owner has heard how a task went, and what the clone still has to
 * do when its tasks are finished. `schedule.told` is not used any more.
 */
export const reportsMigration: Migration = {
  version: 19,
  name: 'reports',
  up: (db: DatabaseConnection) => {
    db.exec(`
      ALTER TABLE agent_task ADD COLUMN told INTEGER NOT NULL DEFAULT 0 CHECK (told IN (0, 1));
      UPDATE agent_task SET told = 1 WHERE status NOT IN ('queued', 'running');
      CREATE TABLE follow_up (
        id TEXT PRIMARY KEY,
        task_ids_json TEXT NOT NULL,
        what TEXT NOT NULL,
        step INTEGER NOT NULL CHECK (step > 0),
        state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'done', 'dropped')),
        created_at TEXT NOT NULL,
        ended_at TEXT
      );
      CREATE INDEX idx_follow_up_state ON follow_up (state, created_at);
    `);
  },
};
