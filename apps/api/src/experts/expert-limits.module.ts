import { Module } from '@nestjs/common';
import type { DatabaseConnection } from '@alter-ego/storage';
import {
  ExpertActivityRepository,
  ExpertRepository,
  LimitRuleRepository,
} from '@alter-ego/storage';
import { DATABASE } from '../storage/storage.module';
import { ExpertBriefs } from './expert-briefs';
import { ExpertLimits } from './expert-limits';
import {
  EXPERT_CLOCK,
  EXPERT_SOURCES,
  ExpertRegistry,
  defaultExpertSources,
} from './expert-registry';

/** The loaded experts, the owner's limits and the task briefs: what the agent needs to act. */
@Module({
  providers: [
    ExpertRegistry,
    ExpertLimits,
    ExpertBriefs,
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
  exports: [
    ExpertRegistry,
    ExpertLimits,
    ExpertBriefs,
    EXPERT_CLOCK,
    ExpertRepository,
    LimitRuleRepository,
    ExpertActivityRepository,
  ],
})
export class ExpertLimitsModule {}
