import type { RoleDefinition } from '@alter-ego/shared';
import { roleDefinitionSchema } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';

/** Saved states kept for each expert, the one in use included. */
const KEPT_PACKAGES = 10;

/** A role the owner made. Its expert files are built from this. */
export interface StoredRole {
  id: string;
  definition: RoleDefinition;
  /** Goes up with each change, so the expert gets a new version. */
  revision: number;
}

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

  /* ------------------------------ rules in words ----------------------------- */

  /** The owner's rules for an expert, or for everyone with `*`, in the owner's order. */
  rulesOf(expert: string): string[] {
    const rows = this.db
      .prepare('SELECT text FROM topic_rule WHERE expert = ? ORDER BY position')
      .all(expert) as { text: string }[];
    return rows.map((r) => r.text);
  }

  /** Replaces the whole list. */
  saveRules(expert: string, rules: readonly string[], at: string): void {
    this.db
      .transaction(() => {
        this.db.prepare('DELETE FROM topic_rule WHERE expert = ?').run(expert);
        const insert = this.db.prepare(
          'INSERT INTO topic_rule (expert, position, text, updated_at) VALUES (?, ?, ?, ?)',
        );
        rules.forEach((text, position) => insert.run(expert, position, text, at));
      })
      .immediate();
  }

  /* ---------------------------------- roles ---------------------------------- */

  roles(): StoredRole[] {
    const rows = this.db
      .prepare('SELECT expert_id, definition, revision FROM expert_role ORDER BY expert_id')
      .all() as { expert_id: string; definition: string; revision: number }[];
    return rows.flatMap((row) => {
      const parsed = roleDefinitionSchema.safeParse(JSON.parse(row.definition));
      return parsed.success
        ? [{ id: row.expert_id, definition: parsed.data, revision: row.revision }]
        : [];
    });
  }

  role(id: string): StoredRole | null {
    return this.roles().find((r) => r.id === id) ?? null;
  }

  saveRole(id: string, definition: RoleDefinition, at: string): void {
    this.db
      .prepare(
        `INSERT INTO expert_role (expert_id, definition, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (expert_id) DO UPDATE SET definition = excluded.definition,
                                               revision = revision + 1,
                                               updated_at = excluded.updated_at`,
      )
      .run(id, JSON.stringify(definition), at);
  }

  /** Its tasks, ledger and rules stay; the role itself and its schedules go. */
  removeRole(id: string): boolean {
    this.db.prepare('DELETE FROM schedule WHERE expert_id = ?').run(id);
    return this.db.prepare('DELETE FROM expert_role WHERE expert_id = ?').run(id).changes === 1;
  }

  /* ------------------------- experts the owner brought in ------------------------ */

  /** The `.expert` file in use of each expert the owner installed or wrote. */
  packages(): { id: string; archive: Buffer }[] {
    return this.db
      .prepare(
        `SELECT expert_id AS id, archive FROM expert_package
         WHERE id IN (SELECT MAX(id) FROM expert_package GROUP BY expert_id)
         ORDER BY expert_id`,
      )
      .all() as { id: string; archive: Buffer }[];
  }

  /** How many saved states there are; more than one means there is a way back. */
  packageCount(id: string): number {
    return (
      this.db.prepare('SELECT COUNT(*) AS n FROM expert_package WHERE expert_id = ?').get(id) as {
        n: number;
      }
    ).n;
  }

  savePackage(id: string, archive: Buffer, at: string): void {
    this.db
      .transaction(() => {
        this.db
          .prepare('INSERT INTO expert_package (expert_id, archive, saved_at) VALUES (?, ?, ?)')
          .run(id, archive, at);
        this.db
          .prepare(
            `DELETE FROM expert_package WHERE expert_id = ? AND id NOT IN (
               SELECT id FROM expert_package WHERE expert_id = ? ORDER BY id DESC LIMIT ?)`,
          )
          .run(id, id, KEPT_PACKAGES);
      })
      .immediate();
  }

  /** Forgets the newest state, so the one before is used again. */
  dropNewestPackage(id: string): void {
    this.db
      .prepare(
        `DELETE FROM expert_package
         WHERE id = (SELECT MAX(id) FROM expert_package WHERE expert_id = ?)`,
      )
      .run(id);
  }

  /** Its tasks, ledger and rules stay; the files and its schedules go. */
  removePackages(id: string): void {
    this.db.prepare('DELETE FROM schedule WHERE expert_id = ?').run(id);
    this.db.prepare('DELETE FROM expert_package WHERE expert_id = ?').run(id);
  }
}
