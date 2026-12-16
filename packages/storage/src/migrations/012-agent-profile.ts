import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * The owner's standing answers for forms (work permit, start date, languages,
 * salary, and so on), stored once and reused by every application.
 */
export const agentProfileMigration: Migration = {
  version: 12,
  name: 'agent-profile',
  up: (db: DatabaseConnection) => {
    db.exec(`ALTER TABLE agent_settings ADD COLUMN profile TEXT NOT NULL DEFAULT '';`);
  },
};
