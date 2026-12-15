import { Module } from '@nestjs/common';
import { AGENT_CLOCK, AgentService } from './agent.service';
import { AgentController } from './agent.controller';

/** Browser-first agent control plane: task queue, limits, pause switch. */
@Module({
  controllers: [AgentController],
  providers: [AgentService, { provide: AGENT_CLOCK, useValue: () => new Date() }],
  exports: [AgentService],
})
export class AgentModule {}
