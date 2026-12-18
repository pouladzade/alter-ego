import { initialMigration } from './001-initial';
import { memoryCoreMigration } from './002-memory-core';
import { authorityMigration } from './003-authority';
import { conversationsMigration } from './004-conversations-domains';
import { operationsMigration } from './005-operations';
import { providerMigration } from './006-provider';
import { mailConnectorMigration } from './007-mail-connector';
import { mailConnectorHardeningMigration } from './008-mail-connector-hardening';
import { jobsApplicationAssistMigration } from './009-jobs-application-assist';
import { agentTasksMigration } from './010-agent-tasks';
import { agentEventsMigration } from './011-agent-events';
import { agentProfileMigration } from './012-agent-profile';
import { embeddingVectorsMigration } from './013-embedding-vectors';
import { effectLedgerMigration } from './014-effect-ledger';
import { expertsMigration } from './015-experts';
import { expertTasksMigration } from './016-expert-tasks';
import { expertPackagesMigration } from './017-expert-packages';
import { schedulesMigration } from './018-schedules';
import { reportsMigration } from './019-reports';
import { checksMigration } from './020-checks';
import { secretsMigration } from './021-secrets';
import { characterMigration } from './022-character';
import { documentRecordsMigration } from './023-document-records';
import type { Migration } from '../migrate';

/** All migrations in the order they must apply. */
export const allMigrations: Migration[] = [
  initialMigration,
  memoryCoreMigration,
  authorityMigration,
  conversationsMigration,
  operationsMigration,
  providerMigration,
  mailConnectorMigration,
  mailConnectorHardeningMigration,
  jobsApplicationAssistMigration,
  agentTasksMigration,
  agentEventsMigration,
  agentProfileMigration,
  embeddingVectorsMigration,
  effectLedgerMigration,
  expertsMigration,
  expertTasksMigration,
  expertPackagesMigration,
  schedulesMigration,
  reportsMigration,
  checksMigration,
  secretsMigration,
  characterMigration,
  documentRecordsMigration,
];
