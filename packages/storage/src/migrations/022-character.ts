import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Who the clone is, in its own words: the owner's edit of the character text.
 * Empty means the built-in default (packages/shared/src/character.ts).
 */
export const characterMigration: Migration = {
  version: 22,
  name: 'character',
  up: (db: DatabaseConnection) => {
    db.exec(`ALTER TABLE agent_settings ADD COLUMN character TEXT NOT NULL DEFAULT '';`);
  },
};
