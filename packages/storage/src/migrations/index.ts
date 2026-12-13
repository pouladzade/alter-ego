import { initialMigration } from './001-initial';
import { memoryCoreMigration } from './002-memory-core';
import { authorityMigration } from './003-authority';
import type { Migration } from '../migrate';

/** All migrations in the order they must apply. */
export const allMigrations: Migration[] = [
  initialMigration,
  memoryCoreMigration,
  authorityMigration,
];
