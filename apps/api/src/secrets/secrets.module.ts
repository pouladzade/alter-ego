import { Module } from '@nestjs/common';
import { AuditRepository, OwnerCredentialRepository } from '@alter-ego/storage';
import type { DatabaseConnection } from '@alter-ego/storage';
import { DATABASE, DATA_DIR } from '../storage/storage.module';
import { SecretsController } from './secrets.controller';
import { SecretsService } from './secrets.service';

@Module({
  controllers: [SecretsController],
  providers: [
    {
      provide: SecretsService,
      useFactory: (
        db: DatabaseConnection,
        dataDir: string,
        credentials: OwnerCredentialRepository,
        audit: AuditRepository,
      ) => new SecretsService(db, dataDir, credentials, audit),
      inject: [DATABASE, DATA_DIR, OwnerCredentialRepository, AuditRepository],
    },
  ],
  exports: [SecretsService],
})
export class SecretsModule {}
