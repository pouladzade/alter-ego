import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Tasks of any expert, the owner's rules in words, and the roles the owner made.
 * `agent_task` no longer lists the allowed kinds, so a further expert needs no
 * migration. The table is copied, because SQLite cannot drop a check; the
 * references of the ledger are checked again before the change is kept.
 */
export const expertTasksMigration: Migration = {
  version: 16,
  name: 'expert-tasks',
  up: (db: DatabaseConnection) => {
    db.pragma('defer_foreign_keys = ON');
    db.exec(`
      CREATE TEMP TABLE agent_task_copy AS
        SELECT id, kind, status, payload, result, error, created_at, started_at, finished_at,
               approved_at
        FROM agent_task;
      DROP TABLE agent_task;
      CREATE TABLE agent_task (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
        payload TEXT NOT NULL,
        result TEXT,
        error TEXT,
        created_at TEXT NOT NULL,
        started_at TEXT,
        finished_at TEXT,
        approved_at TEXT
      );
      INSERT INTO agent_task (id, kind, status, payload, result, error, created_at, started_at,
                              finished_at, approved_at)
        SELECT id, kind, status, payload, result, error, created_at, started_at, finished_at,
               approved_at
        FROM agent_task_copy ORDER BY rowid;
      DROP TABLE agent_task_copy;
      CREATE INDEX idx_agent_task_status ON agent_task (status, created_at);
      CREATE INDEX idx_agent_task_finished ON agent_task (finished_at);

      CREATE TABLE topic_rule (
        expert TEXT NOT NULL,
        position INTEGER NOT NULL,
        text TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (expert, position)
      );
      CREATE TABLE expert_role (
        expert_id TEXT PRIMARY KEY REFERENCES expert (id),
        definition TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );
    `);
    const broken = db.pragma('foreign_key_check(effect_ledger)') as unknown[];
    if (broken.length > 0) {
      throw new Error('the ledger would lose its tasks; nothing was changed');
    }
  },
};
