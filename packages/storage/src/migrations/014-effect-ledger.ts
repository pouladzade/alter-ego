import type { AgentTaskKind } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { effectTarget } from '../effect-target';
import { newId } from '../id';
import type { Migration } from '../migrate';

interface PastTask {
  id: string;
  kind: AgentTaskKind;
  status: 'succeeded' | 'failed';
  payload: string;
  at: string;
  clicked_final: number;
}

/**
 * One row per outgoing action, written before it happens. Earlier tasks are
 * carried over: a success is `confirmed`; a failed task that had already
 * clicked a submit or send button is `unknown`, because it may have gone out.
 * Other failed tasks never got that far and leave no row.
 */
export const effectLedgerMigration: Migration = {
  version: 14,
  name: 'effect-ledger',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE effect_ledger (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES agent_task (id),
        target TEXT NOT NULL,
        site TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('reserved','confirmed','unknown','failed')),
        attempts INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        settled_at TEXT,
        note TEXT
      );
      CREATE INDEX effect_ledger_target ON effect_ledger (target, state);
      CREATE INDEX effect_ledger_created ON effect_ledger (created_at);
      CREATE INDEX effect_ledger_task ON effect_ledger (task_id);
    `);

    const past = db
      .prepare(
        `SELECT t.id, t.kind, t.status, t.payload,
                COALESCE(t.finished_at, t.started_at, t.created_at) AS at,
                EXISTS (
                  SELECT 1 FROM agent_event e
                  WHERE e.task_id = t.id AND e.type = 'tool' AND e.text LIKE '%browser_click'
                    AND (e.data LIKE '%submit%' OR e.data LIKE '%send%'
                         OR e.data LIKE '%absenden%' OR e.data LIKE '%einreichen%')
                ) AS clicked_final
         FROM agent_task t
         WHERE t.kind IN ('linkedin_apply','gmail_send') AND t.status IN ('succeeded','failed')`,
      )
      .all() as PastTask[];
    const insert = db.prepare(
      `INSERT INTO effect_ledger
         (id, task_id, target, site, content_hash, state, created_at, settled_at, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'carried over from before the ledger')`,
    );
    for (const task of past) {
      if (task.status === 'failed' && task.clicked_final === 0) {
        continue;
      }
      const target = effectTarget(task.kind, JSON.parse(task.payload) as Record<string, unknown>);
      if (target) {
        const state = task.status === 'succeeded' ? 'confirmed' : 'unknown';
        insert.run(
          newId(),
          task.id,
          target.key,
          target.site,
          target.contentHash,
          state,
          task.at,
          task.at,
        );
      }
    }
  },
};
