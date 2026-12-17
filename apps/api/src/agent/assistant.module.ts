import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module';
import { DomainsModule } from '../domains/domains.module';
import { ExpertsModule } from '../experts/experts.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { ProblemsModule } from '../problems/problems.module';
import { RetrievalModule } from '../retrieval/retrieval.module';
import { SchedulesModule } from '../schedules/schedules.module';
import { AgentModule, DEFAULT_MODEL, resolveClaudePath } from './agent.module';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';
import { TURN_RUNNER, createSdkTurnRunner } from './assistant-turn';
import type { TurnRunner } from './assistant-turn';

const turnRunner: TurnRunner = (input) => {
  const claudePath = resolveClaudePath();
  if (!claudePath) {
    throw new Error('Claude Code was not found. Install it, or set ALTER_EGO_CLAUDE_PATH.');
  }
  return createSdkTurnRunner({
    claudePath,
    model: process.env['ALTER_EGO_AGENT_MODEL'] ?? DEFAULT_MODEL,
    cwd: process.cwd(),
  })(input);
};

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
  ],
  controllers: [AssistantController],
  providers: [AssistantService, { provide: TURN_RUNNER, useValue: turnRunner }],
  exports: [AssistantService],
})
export class AssistantModule {}
