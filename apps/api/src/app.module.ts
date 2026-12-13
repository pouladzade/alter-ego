import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { HealthModule } from './health/health.module';
import { StorageModule } from './storage/storage.module';
import { KnowledgeModule } from './knowledge/knowledge.module';
import { DocumentsModule } from './documents/documents.module';
import { RetrievalModule } from './retrieval/retrieval.module';
import { MulterExceptionFilter } from './filters/multer-exception.filter';

@Module({
  imports: [StorageModule, HealthModule, KnowledgeModule, DocumentsModule, RetrievalModule],
  providers: [{ provide: APP_FILTER, useClass: MulterExceptionFilter }],
})
export class AppModule {}
