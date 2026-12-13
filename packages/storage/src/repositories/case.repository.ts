import type { Case, CaseEvent, CaseEventType, CaseState, DomainKind } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface CaseRow {
  id: string;
  goal_id: string | null;
  domain: DomainKind;
  schema_version: number;
  state: CaseState;
  payload: string;
  created_at: string;
  updated_at: string;
}

interface CaseEventRow {
  id: string;
  case_id: string;
  type: CaseEventType;
  payload: string;
  occurred_at: string;
}

function toCase(row: CaseRow): Case {
  return {
    id: row.id,
    goalId: row.goal_id,
    domain: row.domain,
    schemaVersion: row.schema_version,
    state: row.state,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toEvent(row: CaseEventRow): CaseEvent {
  return {
    id: row.id,
    caseId: row.case_id,
    type: row.type,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
    occurredAt: row.occurred_at,
  };
}

/** Valid case state transitions (a domain work item's lifecycle). */
const CASE_TRANSITIONS: Record<CaseState, readonly CaseState[]> = {
  opened: ['drafting', 'closed', 'cancelled'],
  drafting: ['awaiting_approval', 'closed', 'cancelled'],
  awaiting_approval: ['drafting', 'approved', 'closed', 'cancelled'],
  approved: ['closed', 'cancelled', 'drafting'],
  closed: [],
  cancelled: [],
};

/**
 * A domain work item bound to a goal. The `payload` is JSON validated against
 * the pinned `schemaVersion` by the domains service; transitions are explicit
 * and every change is recorded as an append-only `case_event`.
 */
export class CaseRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(input: {
    goalId: string | null;
    domain: DomainKind;
    schemaVersion: number;
    payload: Record<string, unknown>;
  }): Case {
    const id = newId();
    const now = new Date().toISOString();
    const run = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO "case" (id, goal_id, domain, schema_version, state, payload, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'opened', ?, ?, ?)`,
        )
        .run(
          id,
          input.goalId,
          input.domain,
          input.schemaVersion,
          JSON.stringify(input.payload),
          now,
          now,
        );
      this.appendEvent(id, 'CaseOpened', { domain: input.domain });
    });
    run();
    const created = this.getById(id);
    if (!created) {
      throw new Error('failed to create case');
    }
    return created;
  }

  getById(id: string): Case | null {
    const row = this.db.prepare('SELECT * FROM "case" WHERE id = ?').get(id) as CaseRow | undefined;
    return row ? toCase(row) : null;
  }

  list(): Case[] {
    const rows = this.db.prepare('SELECT * FROM "case" ORDER BY created_at').all() as CaseRow[];
    return rows.map(toCase);
  }

  listByGoal(goalId: string): Case[] {
    const rows = this.db
      .prepare('SELECT * FROM "case" WHERE goal_id = ? ORDER BY created_at')
      .all(goalId) as CaseRow[];
    return rows.map(toCase);
  }

  /** Applies a valid transition; returns null when the transition is invalid. */
  transition(id: string, to: CaseState): Case | null {
    const existing = this.getById(id);
    if (!existing) {
      return null;
    }
    if (!CASE_TRANSITIONS[existing.state].includes(to)) {
      return null;
    }
    this.db
      .prepare('UPDATE "case" SET state = ?, updated_at = ? WHERE id = ?')
      .run(to, new Date().toISOString(), id);
    this.appendEvent(id, 'CaseTransitioned', { from: existing.state, to });
    return this.getById(id);
  }

  events(id: string): CaseEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM case_event WHERE case_id = ? ORDER BY occurred_at')
      .all(id) as CaseEventRow[];
    return rows.map(toEvent);
  }

  /** All case events across cases (for the activity timeline), newest first. */
  listAllEvents(limit = 200): CaseEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM case_event ORDER BY occurred_at DESC, id DESC LIMIT ?')
      .all(limit) as CaseEventRow[];
    return rows.map(toEvent);
  }

  /** Records a domain event (append-only). */
  appendEvent(caseId: string, type: CaseEventType, payload: Record<string, unknown>): void {
    this.db
      .prepare(
        `INSERT INTO case_event (id, case_id, type, payload, occurred_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(newId(), caseId, type, JSON.stringify(payload), new Date().toISOString());
  }
}
