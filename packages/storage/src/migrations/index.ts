import { initialMigration } from './001-initial';
import type { Migration } from '../migrate';

/** All migrations in the order they must apply. */
export const allMigrations: Migration[] = [initialMigration];
