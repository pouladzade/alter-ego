import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Agent event log: an append-only timeline of every step the browser agent
 * takes and every owner chat message. `id` is an autoincrement integer so the
 * board can page forward with `afterId`. The runner (implemented later) and
 * the owner chat path both record here. Forward-only migration; older tables
 * stay untouched.
 */
export const agentEventsMigration: Migration = {
  version: 11,
  name: 'agent-events',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE agent_event (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id TEXT,
        at TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('owner','assistant','tool','tool_result','status','error')),
        text TEXT NOT NULL,
        data TEXT
      );
      CREATE INDEX idx_agent_event_task ON agent_event (task_id, id);
    `);
  },
};
