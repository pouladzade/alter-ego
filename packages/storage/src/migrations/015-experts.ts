import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

interface StoredLimits {
  daily_cap: number;
  pacing_seconds: number;
  break_after: number;
  break_minutes: number;
}

/**
 * Experts and their limits. The one rule `*` / `outgoing` starts from the
 * numbers stored today (daily cap, pause, break), so nothing changes for the
 * owner. The ledger also learns to hold an amount, for experts that spend money,
 * and a task the owner's OK for this one time.
 */
export const expertsMigration: Migration = {
  version: 15,
  name: 'experts',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE expert (
        id TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE expert_version (
        expert_id TEXT NOT NULL REFERENCES expert (id),
        version TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        PRIMARY KEY (expert_id, content_hash)
      );
      CREATE TABLE expert_setting (
        expert_id TEXT PRIMARY KEY REFERENCES expert (id),
        values_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE limit_rule (
        expert TEXT NOT NULL,
        effect TEXT NOT NULL,
        rule TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('start', 'owner')),
        updated_at TEXT NOT NULL,
        PRIMARY KEY (expert, effect)
      );
      ALTER TABLE effect_ledger ADD COLUMN amount_minor INTEGER;
      ALTER TABLE effect_ledger ADD COLUMN currency TEXT;
      ALTER TABLE agent_task ADD COLUMN approved_at TEXT;
    `);

    const stored = db
      .prepare(
        'SELECT daily_cap, pacing_seconds, break_after, break_minutes FROM agent_settings WHERE id = 1',
      )
      .get() as StoredLimits | undefined;
    if (stored) {
      const rule: Record<string, unknown> = {
        mode: 'alone',
        perDay: stored.daily_cap,
        minSecondsBetween: stored.pacing_seconds,
      };
      if (stored.break_after >= 1) {
        rule['breakAfter'] = { count: stored.break_after, minutes: stored.break_minutes };
      }
      db.prepare(
        `INSERT INTO limit_rule (expert, effect, rule, source, updated_at)
         VALUES ('*', 'outgoing', ?, 'start', ?)`,
      ).run(JSON.stringify(rule), new Date().toISOString());
    }
  },
};
