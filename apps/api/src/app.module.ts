import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { HealthModule } from './health/health.module';
import { StorageModule } from './storage/storage.module';
import { KnowledgeModule } from './knowledge/knowledge.module';
import { DocumentsModule } from './documents/documents.module';
import { RetrievalModule } from './retrieval/retrieval.module';
import { AuthModule } from './auth/auth.module';
import { AuthorityModule } from './authority/authority.module';
import { OwnerSessionGuard } from './auth/owner-session.guard';
import { CsrfGuard } from './auth/csrf.guard';
import { MulterExceptionFilter } from './filters/multer-exception.filter';

@Module({
  imports: [
    StorageModule,
    HealthModule,
    AuthModule,
    AuthorityModule,
    KnowledgeModule,
    DocumentsModule,
    RetrievalModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: MulterExceptionFilter },
    // Authentication runs first, then CSRF/origin checks on unsafe methods.
    { provide: APP_GUARD, useClass: OwnerSessionGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
  ],
})
export class AppModule {}
