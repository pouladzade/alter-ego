import type { Goal, GoalKind, GoalState, CreateGoalInput } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface GoalRow {
  id: string;
  kind: GoalKind;
  state: GoalState;
  title: string;
  criteria: string;
  created_at: string;
  updated_at: string;
}

function toGoal(row: GoalRow): Goal {
  return {
    id: row.id,
    kind: row.kind,
    state: row.state,
    title: row.title,
    criteria: JSON.parse(row.criteria) as Record<string, unknown>,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const GOAL_TRANSITIONS: Record<GoalState, readonly GoalState[]> = {
  active: ['paused', 'completed', 'abandoned'],
  paused: ['active', 'completed', 'abandoned'],
  completed: [],
  abandoned: [],
};

/**
 * Owner objectives (a job search, an email campaign). State transitions are
 * explicit and restricted: a paused goal keeps its state and stops scheduling;
 * completed/abandoned are terminal.
 */
export class GoalRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(input: CreateGoalInput): Goal {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO goal (id, kind, state, title, criteria, created_at, updated_at)
         VALUES (?, ?, 'active', ?, ?, ?, ?)`,
      )
      .run(id, input.kind, input.title, JSON.stringify(input.criteria ?? {}), now, now);
    const goal = this.getById(id);
    if (!goal) {
      throw new Error('failed to create goal');
    }
    return goal;
  }

  getById(id: string): Goal | null {
    const row = this.db.prepare('SELECT * FROM goal WHERE id = ?').get(id) as GoalRow | undefined;
    return row ? toGoal(row) : null;
  }

  list(): Goal[] {
    const rows = this.db.prepare('SELECT * FROM goal ORDER BY created_at').all() as GoalRow[];
    return rows.map(toGoal);
  }

  /** Sets a goal state if the transition is valid; returns null on invalid. */
  setState(id: string, state: GoalState): Goal | null {
    const existing = this.getById(id);
    if (!existing) {
      return null;
    }
    if (!GOAL_TRANSITIONS[existing.state].includes(state)) {
      return null;
    }
    this.db
      .prepare('UPDATE goal SET state = ?, updated_at = ? WHERE id = ?')
      .run(state, new Date().toISOString(), id);
    return this.getById(id);
  }
}
