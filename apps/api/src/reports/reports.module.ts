import { Module } from '@nestjs/common';
import type { DatabaseConnection } from '@alter-ego/storage';
import { ScheduleRepository } from '@alter-ego/storage';
import { AgentModule } from '../agent/agent.module';
import { AGENT_CLOCK } from '../agent/agent.service';
import { AssistantModule } from '../agent/assistant.module';
import { DATABASE } from '../storage/storage.module';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

/** How the owner hears that work has ended, and how the clone goes on afterwards. */
@Module({
  imports: [AgentModule, AssistantModule],
  controllers: [ReportsController],
  providers: [
    ReportsService,
    { provide: AGENT_CLOCK, useValue: () => new Date() },
    {
      provide: ScheduleRepository,
      useFactory: (db: DatabaseConnection): ScheduleRepository => new ScheduleRepository(db),
      inject: [DATABASE],
    },
  ],
})
export class ReportsModule {}
