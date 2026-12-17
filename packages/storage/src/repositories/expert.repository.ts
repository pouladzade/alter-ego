import type { DatabaseConnection } from '../database';

export interface ExpertRecord {
  id: string;
  on: boolean;
}

interface ExpertRow {
  id: string;
  enabled: number;
}

/** Which experts exist, whether they are switched on, their versions and their settings. */
export class ExpertRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /** Makes sure a row exists. A new expert starts as `startOn`; an existing one keeps its switch. */
  ensure(id: string, startOn: boolean, at: string): ExpertRecord {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO expert (id, enabled, created_at, updated_at) VALUES (?, ?, ?, ?)`,
      )
      .run(id, startOn ? 1 : 0, at, at);
    return this.require(id);
  }

  get(id: string): ExpertRecord | null {
    const row = this.db.prepare('SELECT id, enabled FROM expert WHERE id = ?').get(id) as
      ExpertRow | undefined;
    return row ? { id: row.id, on: row.enabled === 1 } : null;
  }

  private require(id: string): ExpertRecord {
    const record = this.get(id);
    if (!record) {
      throw new Error(`expert ${id} not found`);
    }
    return record;
  }

  setOn(id: string, on: boolean, at: string): void {
    this.db
      .prepare('UPDATE expert SET enabled = ?, updated_at = ? WHERE id = ?')
      .run(on ? 1 : 0, at, id);
  }

  /** Remembers a version by the hash of its files. A changed file is a new version. */
  recordVersion(id: string, version: string, contentHash: string, at: string): boolean {
    const info = this.db
      .prepare(
        `INSERT OR IGNORE INTO expert_version (expert_id, version, content_hash, first_seen_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(id, version, contentHash, at);
    return info.changes === 1;
  }

  versions(id: string): { version: string; contentHash: string; firstSeenAt: string }[] {
    const rows = this.db
      .prepare(
        `SELECT version, content_hash, first_seen_at FROM expert_version
         WHERE expert_id = ? ORDER BY first_seen_at, rowid`,
      )
      .all(id) as { version: string; content_hash: string; first_seen_at: string }[];
    return rows.map((r) => ({
      version: r.version,
      contentHash: r.content_hash,
      firstSeenAt: r.first_seen_at,
    }));
  }

  getSettings(id: string): Record<string, unknown> | null {
    const row = this.db
      .prepare('SELECT values_json FROM expert_setting WHERE expert_id = ?')
      .get(id) as { values_json: string } | undefined;
    return row ? (JSON.parse(row.values_json) as Record<string, unknown>) : null;
  }

  saveSettings(id: string, values: Record<string, unknown>, at: string): void {
    this.db
      .prepare(
        `INSERT INTO expert_setting (expert_id, values_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (expert_id) DO UPDATE SET values_json = excluded.values_json,
                                               updated_at = excluded.updated_at`,
      )
      .run(id, JSON.stringify(values), at);
  }
}
