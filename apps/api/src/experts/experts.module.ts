import { Module } from '@nestjs/common';
import type { DatabaseConnection } from '@alter-ego/storage';
import {
  ExpertActivityRepository,
  ExpertRepository,
  LimitRuleRepository,
} from '@alter-ego/storage';
import { AgentModule } from '../agent/agent.module';
import { DATABASE } from '../storage/storage.module';
import { ExpertsController } from './experts.controller';
import { ExpertsService } from './experts.service';
import {
  EXPERT_CLOCK,
  EXPERT_SOURCES,
  ExpertRegistry,
  defaultExpertSources,
} from './expert-registry';

/** Experts that load from files: their pages, limits, settings, reports and task starts. */
@Module({
  imports: [AgentModule],
  controllers: [ExpertsController],
  providers: [
    ExpertRegistry,
    ExpertsService,
    { provide: EXPERT_SOURCES, useFactory: () => defaultExpertSources() },
    { provide: EXPERT_CLOCK, useValue: () => new Date() },
    {
      provide: ExpertRepository,
      useFactory: (db: DatabaseConnection): ExpertRepository => new ExpertRepository(db),
      inject: [DATABASE],
    },
    {
      provide: LimitRuleRepository,
      useFactory: (db: DatabaseConnection): LimitRuleRepository => new LimitRuleRepository(db),
      inject: [DATABASE],
    },
    {
      provide: ExpertActivityRepository,
      useFactory: (db: DatabaseConnection): ExpertActivityRepository =>
        new ExpertActivityRepository(db),
      inject: [DATABASE],
    },
  ],
  exports: [ExpertRegistry, ExpertsService],
})
export class ExpertsModule {}
