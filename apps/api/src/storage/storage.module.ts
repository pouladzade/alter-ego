import { Global, Module } from '@nestjs/common';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseConnection } from '@alter-ego/storage';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  resolveDataDir,
  VaultStore,
  EntityRepository,
  ClaimRepository,
  RelationshipRepository,
  EvidenceRepository,
  VaultRepository,
  SearchRepository,
  UnavailableVectorSearchAdapter,
} from '@alter-ego/storage';

/** DI token for the single application-owned SQLite connection. */
export const DATABASE = 'DATABASE';
export type { DatabaseConnection };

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
        mkdirSync(dir, { recursive: true });
        const db = openDatabase(join(dir, 'alter-ego.sqlite'));
        runMigrations(db, allMigrations);
        return db;
      },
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
      provide: 'VectorSearchAdapter',
      useValue: new UnavailableVectorSearchAdapter(),
    },
  ],
  exports: [
    DATABASE,
    VaultStore,
    EntityRepository,
    ClaimRepository,
    RelationshipRepository,
    EvidenceRepository,
    VaultRepository,
    SearchRepository,
    'VectorSearchAdapter',
  ],
})
export class StorageModule {}
