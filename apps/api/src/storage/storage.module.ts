import { Global, Module } from '@nestjs/common';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseConnection } from '@alter-ego/storage';
import {
  openMigratedDatabase,
  resolveDataDir,
  ensureDataDirPermissions,
  VaultStore,
  EntityRepository,
  ClaimRepository,
  RelationshipRepository,
  EvidenceRepository,
  VaultRepository,
  SearchRepository,
  EmbeddingRepository,
  OwnerCredentialRepository,
  OwnerSessionRepository,
  GrantRepository,
  ApprovalRepository,
  AuditRepository,
  ActionRepository,
  WorkflowRepository,
  GoalRepository,
  CaseRepository,
  ConversationRepository,
  DraftRepository,
  AppMetaRepository,
  MailConnectionRepository,
  SecretRepository,
  MailImportRepository,
  MailDispatchRepository,
  AgentTaskRepository,
  AgentEventRepository,
  FollowUpRepository,
  EffectLedgerRepository,
  JobSourceRepository,
  ProviderRepository,
  ChecksRepository,
  DocumentRecordRepository,
} from '@alter-ego/storage';

/** DI token for the single application-owned SQLite connection. */
export const DATABASE = 'DATABASE';
export type { DatabaseConnection };

/** DI token for the resolved owner-only data directory. */
export const DATA_DIR = 'DATA_DIR';

/** DI token for the private vault root directory. */
export const VAULT_ROOT = 'VAULT_ROOT';

/**
 * Global module owning the one application database (opened with the invariant
 * pragmas and migrated on startup) and the typed repositories over it. The
 * application is the single writer; helper processes never open this file.
 */
@Global()
@Module({
  providers: [
    {
      provide: DATABASE,
      useFactory: (): DatabaseConnection => {
        const dir = resolveDataDir();
        ensureDataDirPermissions(dir);
        const dbPath = join(dir, 'alter-ego.sqlite');
        const db = openMigratedDatabase(dir);
        // Owner-only permissions on the database file itself.
        chmodSync(dbPath, 0o600);
        return db;
      },
    },
    {
      provide: DATA_DIR,
      useFactory: (): string => resolveDataDir(),
    },
    {
      provide: VAULT_ROOT,
      useFactory: (): string => join(resolveDataDir(), 'vault'),
    },
    {
      provide: VaultStore,
      useFactory: (root: string): VaultStore => new VaultStore(root),
      inject: [VAULT_ROOT],
    },
    {
      provide: EntityRepository,
      useFactory: (db: DatabaseConnection): EntityRepository => new EntityRepository(db),
      inject: [DATABASE],
    },
    {
      provide: ClaimRepository,
      useFactory: (db: DatabaseConnection): ClaimRepository => new ClaimRepository(db),
      inject: [DATABASE],
    },
    {
      provide: RelationshipRepository,
      useFactory: (db: DatabaseConnection): RelationshipRepository =>
        new RelationshipRepository(db),
      inject: [DATABASE],
    },
    {
      provide: EvidenceRepository,
      useFactory: (db: DatabaseConnection): EvidenceRepository => new EvidenceRepository(db),
      inject: [DATABASE],
    },
    {
      provide: VaultRepository,
      useFactory: (db: DatabaseConnection): VaultRepository => new VaultRepository(db),
      inject: [DATABASE],
    },
    {
      provide: SearchRepository,
      useFactory: (db: DatabaseConnection): SearchRepository => new SearchRepository(db),
      inject: [DATABASE],
    },
    {
      provide: OwnerCredentialRepository,
      useFactory: (db: DatabaseConnection): OwnerCredentialRepository =>
        new OwnerCredentialRepository(db),
      inject: [DATABASE],
    },
    {
      provide: OwnerSessionRepository,
      useFactory: (db: DatabaseConnection): OwnerSessionRepository =>
        new OwnerSessionRepository(db),
      inject: [DATABASE],
    },
    {
      provide: GrantRepository,
      useFactory: (db: DatabaseConnection): GrantRepository => new GrantRepository(db),
      inject: [DATABASE],
    },
    {
      provide: ApprovalRepository,
      useFactory: (db: DatabaseConnection): ApprovalRepository => new ApprovalRepository(db),
      inject: [DATABASE],
    },
    {
      provide: AuditRepository,
      useFactory: (db: DatabaseConnection): AuditRepository => new AuditRepository(db),
      inject: [DATABASE],
    },
    {
      provide: ActionRepository,
      useFactory: (db: DatabaseConnection): ActionRepository => new ActionRepository(db),
      inject: [DATABASE],
    },
    {
      provide: WorkflowRepository,
      useFactory: (db: DatabaseConnection): WorkflowRepository => new WorkflowRepository(db),
      inject: [DATABASE],
    },
    {
      provide: GoalRepository,
      useFactory: (db: DatabaseConnection): GoalRepository => new GoalRepository(db),
      inject: [DATABASE],
    },
    {
      provide: CaseRepository,
      useFactory: (db: DatabaseConnection): CaseRepository => new CaseRepository(db),
      inject: [DATABASE],
    },
    {
      provide: ConversationRepository,
      useFactory: (db: DatabaseConnection): ConversationRepository =>
        new ConversationRepository(db),
      inject: [DATABASE],
    },
    {
      provide: DraftRepository,
      useFactory: (db: DatabaseConnection): DraftRepository => new DraftRepository(db),
      inject: [DATABASE],
    },
    {
      provide: AppMetaRepository,
      useFactory: (db: DatabaseConnection): AppMetaRepository => new AppMetaRepository(db),
      inject: [DATABASE],
    },
    {
      provide: MailConnectionRepository,
      useFactory: (db: DatabaseConnection): MailConnectionRepository =>
        new MailConnectionRepository(db),
      inject: [DATABASE],
    },
    {
      provide: SecretRepository,
      useFactory: (db: DatabaseConnection): SecretRepository => new SecretRepository(db),
      inject: [DATABASE],
    },
    {
      provide: MailImportRepository,
      useFactory: (db: DatabaseConnection): MailImportRepository => new MailImportRepository(db),
      inject: [DATABASE],
    },
    {
      provide: MailDispatchRepository,
      useFactory: (db: DatabaseConnection): MailDispatchRepository =>
        new MailDispatchRepository(db),
      inject: [DATABASE],
    },
    {
      provide: AgentTaskRepository,
      useFactory: (db: DatabaseConnection): AgentTaskRepository => new AgentTaskRepository(db),
      inject: [DATABASE],
    },
    {
      provide: FollowUpRepository,
      useFactory: (db: DatabaseConnection): FollowUpRepository => new FollowUpRepository(db),
      inject: [DATABASE],
    },
    {
      provide: AgentEventRepository,
      useFactory: (db: DatabaseConnection): AgentEventRepository => new AgentEventRepository(db),
      inject: [DATABASE],
    },
    {
      provide: EffectLedgerRepository,
      useFactory: (db: DatabaseConnection): EffectLedgerRepository =>
        new EffectLedgerRepository(db),
      inject: [DATABASE],
    },
    {
      provide: JobSourceRepository,
      useFactory: (db: DatabaseConnection): JobSourceRepository => new JobSourceRepository(db),
      inject: [DATABASE],
    },
    {
      provide: ProviderRepository,
      useFactory: (db: DatabaseConnection): ProviderRepository => new ProviderRepository(db),
      inject: [DATABASE],
    },
    {
      provide: EmbeddingRepository,
      useFactory: (db: DatabaseConnection): EmbeddingRepository => new EmbeddingRepository(db),
      inject: [DATABASE],
    },
    {
      provide: ChecksRepository,
      useFactory: (db: DatabaseConnection): ChecksRepository => new ChecksRepository(db),
      inject: [DATABASE],
    },
    {
      provide: DocumentRecordRepository,
      useFactory: (db: DatabaseConnection): DocumentRecordRepository =>
        new DocumentRecordRepository(db),
      inject: [DATABASE],
    },
  ],
  exports: [
    DATABASE,
    DATA_DIR,
    VaultStore,
    EntityRepository,
    ClaimRepository,
    RelationshipRepository,
    EvidenceRepository,
    VaultRepository,
    SearchRepository,
    EmbeddingRepository,
    OwnerCredentialRepository,
    OwnerSessionRepository,
    GrantRepository,
    ApprovalRepository,
    AuditRepository,
    ActionRepository,
    WorkflowRepository,
    GoalRepository,
    CaseRepository,
    ConversationRepository,
    DraftRepository,
    AppMetaRepository,
    MailConnectionRepository,
    SecretRepository,
    MailImportRepository,
    MailDispatchRepository,
    AgentTaskRepository,
    AgentEventRepository,
    FollowUpRepository,
    EffectLedgerRepository,
    JobSourceRepository,
    ProviderRepository,
    ChecksRepository,
    DocumentRecordRepository,
  ],
})
export class StorageModule {}
