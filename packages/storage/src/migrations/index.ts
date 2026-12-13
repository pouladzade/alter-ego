import { initialMigration } from './001-initial';
import { memoryCoreMigration } from './002-memory-core';
import { authorityMigration } from './003-authority';
import { conversationsMigration } from './004-conversations-domains';
import { operationsMigration } from './005-operations';
import { mailConnectorMigration } from './006-mail-connector';
import { mailConnectorHardeningMigration } from './007-mail-connector-hardening';
import type { Migration } from '../migrate';

/** All migrations in the order they must apply. */
export const allMigrations: Migration[] = [
  initialMigration,
  memoryCoreMigration,
  authorityMigration,
  conversationsMigration,
  operationsMigration,
  mailConnectorMigration,
  mailConnectorHardeningMigration,
];
