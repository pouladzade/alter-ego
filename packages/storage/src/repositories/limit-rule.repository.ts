import type { LimitRule, LimitTarget, LimitValues } from '@alter-ego/shared';
import { limitValuesSchema } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';

export interface StoredLimitRule {
  rule: LimitRule;
  /** `start` is a value the app wrote itself; `owner` was set by the owner. */
  source: 'start' | 'owner';
}

interface Row {
  expert: string;
  effect: LimitTarget;
  rule: string;
  source: 'start' | 'owner';
}

function toStored(row: Row): StoredLimitRule | null {
  const values = limitValuesSchema.safeParse(JSON.parse(row.rule));
  // A row that no longer fits the contract is ignored: missing means ask.
  return values.success
    ? { rule: { expert: row.expert, effect: row.effect, ...values.data }, source: row.source }
    : null;
}

/** The owner's limit rules. An expert id, or `*` for all experts. */
export class LimitRuleRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Rules of one expert and the rules for all experts. */
  forExpert(expert: string): StoredLimitRule[] {
    const rows = this.db
      .prepare(`SELECT * FROM limit_rule WHERE expert IN (?, '*') ORDER BY expert, effect`)
      .all(expert) as Row[];
    return rows.flatMap((row) => toStored(row) ?? []);
  }

  get(expert: string, effect: LimitTarget): StoredLimitRule | null {
    const row = this.db
      .prepare('SELECT * FROM limit_rule WHERE expert = ? AND effect = ?')
      .get(expert, effect) as Row | undefined;
    return row ? toStored(row) : null;
  }

  put(
    expert: string,
    effect: LimitTarget,
    values: LimitValues,
    source: 'start' | 'owner',
    at: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO limit_rule (expert, effect, rule, source, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (expert, effect) DO UPDATE SET rule = excluded.rule, source = excluded.source,
                                                    updated_at = excluded.updated_at`,
      )
      .run(expert, effect, JSON.stringify(values), source, at);
  }

  remove(expert: string, effect: LimitTarget): boolean {
    return (
      this.db.prepare('DELETE FROM limit_rule WHERE expert = ? AND effect = ?').run(expert, effect)
        .changes === 1
    );
  }
}
