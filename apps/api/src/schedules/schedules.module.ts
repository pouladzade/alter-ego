import { Module } from '@nestjs/common';
import type { DatabaseConnection } from '@alter-ego/storage';
import { ScheduleRepository } from '@alter-ego/storage';
import { AgentModule } from '../agent/agent.module';
import { AGENT_CLOCK } from '../agent/agent.service';
import { ExpertsModule } from '../experts/experts.module';
import { DATABASE } from '../storage/storage.module';
import { SchedulesController } from './schedules.controller';
import { SchedulesService } from './schedules.service';

/** What experts do at set times: the orders of the owner and the clock that starts them. */
@Module({
  imports: [AgentModule, ExpertsModule],
  controllers: [SchedulesController],
  providers: [
    SchedulesService,
    { provide: AGENT_CLOCK, useValue: () => new Date() },
    {
      provide: ScheduleRepository,
      useFactory: (db: DatabaseConnection): ScheduleRepository => new ScheduleRepository(db),
      inject: [DATABASE],
    },
  ],
  exports: [SchedulesService],
})
export class SchedulesModule {}
