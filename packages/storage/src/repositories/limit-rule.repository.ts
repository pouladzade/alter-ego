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

/** The total over everything that goes out. The Agent board edits the same numbers. */
export interface OutgoingTotal extends LimitValues {
  perDay: number;
  minSecondsBetween: number;
  breakAfter: NonNullable<LimitValues['breakAfter']>;
}

interface TotalRow {
  perDay: number;
  minSecondsBetween: number;
  count: number;
  minutes: number;
}

/**
 * The owner's limit rules. An expert id, or `*` for all experts.
 *
 * The numbers of the one total (`*` / `outgoing`) live in `agent_settings`, where
 * the Agent board keeps them. They are read from there and written there, so the
 * two screens can never disagree.
 */
export class LimitRuleRepository {
  constructor(private readonly db: DatabaseConnection) {}

  private withTotal(stored: StoredLimitRule): StoredLimitRule {
    if (stored.rule.expert !== '*' || stored.rule.effect !== 'outgoing') {
      return stored;
    }
    const row = this.db
      .prepare(
        `SELECT daily_cap AS perDay, pacing_seconds AS minSecondsBetween, break_after AS count,
                break_minutes AS minutes FROM agent_settings WHERE id = 1`,
      )
      .get() as TotalRow;
    const { perDay, minSecondsBetween, breakAfter } = stored.rule;
    const same =
      perDay === row.perDay &&
      minSecondsBetween === row.minSecondsBetween &&
      breakAfter?.count === row.count &&
      breakAfter.minutes === row.minutes;
    return {
      // Numbers changed on the Agent board were set by the owner, too.
      source: same ? stored.source : 'owner',
      rule: {
        ...stored.rule,
        perDay: row.perDay,
        minSecondsBetween: row.minSecondsBetween,
        breakAfter: { count: row.count, minutes: row.minutes },
      },
    };
  }

  /** Sets the one total over all experts. */
  putTotal(values: OutgoingTotal, source: 'start' | 'owner', at: string): void {
    this.db
      .transaction(() => {
        this.db
          .prepare(
            `UPDATE agent_settings SET daily_cap = ?, pacing_seconds = ?, break_after = ?,
               break_minutes = ?, updated_at = ? WHERE id = 1`,
          )
          .run(
            values.perDay,
            values.minSecondsBetween,
            values.breakAfter.count,
            values.breakAfter.minutes,
            at,
          );
        this.put('*', 'outgoing', values, source, at);
      })
      .immediate();
  }

  /** Rules of one expert and the rules for all experts. */
  forExpert(expert: string): StoredLimitRule[] {
    const rows = this.db
      .prepare(`SELECT * FROM limit_rule WHERE expert IN (?, '*') ORDER BY expert, effect`)
      .all(expert) as Row[];
    return rows.flatMap((row) => toStored(row) ?? []).map((stored) => this.withTotal(stored));
  }

  get(expert: string, effect: LimitTarget): StoredLimitRule | null {
    const row = this.db
      .prepare('SELECT * FROM limit_rule WHERE expert = ? AND effect = ?')
      .get(expert, effect) as Row | undefined;
    const stored = row ? toStored(row) : null;
    return stored ? this.withTotal(stored) : null;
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
