import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/** What experts do by themselves at set times. The times in `when_json` are local times. */
export const schedulesMigration: Migration = {
  version: 18,
  name: 'schedules',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE schedule (
        id TEXT PRIMARY KEY,
        expert_id TEXT NOT NULL REFERENCES expert (id),
        task TEXT NOT NULL,
        input_json TEXT NOT NULL,
        when_json TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        counted_from TEXT NOT NULL,
        next_at TEXT,
        last_at TEXT,
        last_note TEXT,
        last_task_id TEXT,
        told INTEGER NOT NULL DEFAULT 1 CHECK (told IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_schedule_next ON schedule (enabled, next_at);
    `);
  },
};
