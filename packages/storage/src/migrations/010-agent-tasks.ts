import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Browser-first agent control plane: a task queue the browser agent pulls
 * from, and one settings row holding the autopilot limits and pause switch.
 * Replaces the OAuth/API approach for Gmail and LinkedIn; the older mail
 * connector tables stay untouched (forward-only migrations).
 */
export const agentTasksMigration: Migration = {
  version: 10,
  name: 'agent-tasks',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE agent_task (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('linkedin_search','linkedin_apply','gmail_read','gmail_send')),
        status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
        payload TEXT NOT NULL,
        result TEXT,
        error TEXT,
        created_at TEXT NOT NULL,
        started_at TEXT,
        finished_at TEXT
      );
      CREATE INDEX idx_agent_task_status ON agent_task (status, created_at);
      CREATE INDEX idx_agent_task_finished ON agent_task (finished_at);

      CREATE TABLE agent_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        paused INTEGER NOT NULL DEFAULT 0,
        paused_reason TEXT,
        daily_cap INTEGER NOT NULL DEFAULT 20,
        pacing_seconds INTEGER NOT NULL DEFAULT 60,
        break_after INTEGER NOT NULL DEFAULT 10,
        break_minutes INTEGER NOT NULL DEFAULT 15,
        updated_at TEXT NOT NULL
      );
      INSERT INTO agent_settings (id, updated_at) VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
    `);
  },
};
