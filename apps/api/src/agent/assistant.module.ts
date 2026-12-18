import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module';
import { DomainsModule } from '../domains/domains.module';
import { ExpertsModule } from '../experts/experts.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { requireClaudePath } from '../models/claude-code';
import { ModelsModule } from '../models/models.module';
import { ModelsService } from '../models/models.service';
import { ProblemsModule } from '../problems/problems.module';
import { NewsModule } from '../news/news.module';
import { RetrievalModule } from '../retrieval/retrieval.module';
import { SchedulesModule } from '../schedules/schedules.module';
import { SystemModule } from '../system/system.module';
import { AgentModule } from './agent.module';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';
import { TURN_RUNNER, createSdkTurnRunner } from './assistant-turn';
import type { TurnRunner } from './assistant-turn';

const turnRunner =
  (models: ModelsService): TurnRunner =>
  (input) =>
    createSdkTurnRunner({
      claudePath: requireClaudePath(),
      model: models.forChat(),
      cwd: process.cwd(),
    })(input);

/** The chat. It sits above the agent and the experts, because it uses both. */
@Module({
  imports: [
    AgentModule,
    ExpertsModule,
    SchedulesModule,
    KnowledgeModule,
    RetrievalModule,
    DocumentsModule,
    DomainsModule,
    ProblemsModule,
    NewsModule,
    ModelsModule,
    SystemModule,
  ],
  controllers: [AssistantController],
  providers: [
    AssistantService,
    { provide: TURN_RUNNER, useFactory: turnRunner, inject: [ModelsService] },
  ],
  exports: [AssistantService],
})
export class AssistantModule {}
