import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { HealthModule } from './health/health.module';
import { StorageModule } from './storage/storage.module';
import { KnowledgeModule } from './knowledge/knowledge.module';
import { DocumentsModule } from './documents/documents.module';
import { RetrievalModule } from './retrieval/retrieval.module';
import { AuthModule } from './auth/auth.module';
import { AuthorityModule } from './authority/authority.module';
import { DomainsModule } from './domains/domains.module';
import { ConversationsModule } from './conversations/conversations.module';
import { AgentModule } from './agent/agent.module';
import { AssistantModule } from './agent/assistant.module';
import { ExpertsModule } from './experts/experts.module';
import { SchedulesModule } from './schedules/schedules.module';
import { ProviderModule } from './provider/provider.module';
import { EmbeddingsModule } from './embeddings/embeddings.module';
import { SecretsModule } from './secrets/secrets.module';
import { VoiceModule } from './voice/voice.module';
import { OwnerSessionGuard } from './auth/owner-session.guard';
import { CsrfGuard } from './auth/csrf.guard';
import { BootstrapGuard } from './auth/bootstrap.guard';
import { ModelsModule } from './models/models.module';
import { ReportsModule } from './reports/reports.module';
import { NewsModule } from './news/news.module';
import { ProblemsModule } from './problems/problems.module';
import { LogsModule } from './logs/logs.module';
import { SystemModule } from './system/system.module';
import { ServerProblemFilter } from './problems/server-problems';
import { MulterExceptionFilter } from './filters/multer-exception.filter';

@Module({
  imports: [
    StorageModule,
    LogsModule,
    HealthModule,
    AuthModule,
    AuthorityModule,
    DomainsModule,
    ConversationsModule,
    AgentModule,
    ExpertsModule,
    SchedulesModule,
    AssistantModule,
    ReportsModule,
    ModelsModule,
    ProviderModule,
    NewsModule,
    VoiceModule,
    EmbeddingsModule,
    SecretsModule,
    KnowledgeModule,
    DocumentsModule,
    RetrievalModule,
    ProblemsModule,
    SystemModule,
  ],
  providers: [
    // The last one is asked first, so the special filter comes after the general one.
    { provide: APP_FILTER, useClass: ServerProblemFilter },
    { provide: APP_FILTER, useClass: MulterExceptionFilter },
    // Authentication runs first, then CSRF/origin checks on unsafe methods,
    // then first-launch bootstrap protection on public unsafe methods.
    { provide: APP_GUARD, useClass: OwnerSessionGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: BootstrapGuard },
  ],
})
export class AppModule {}
