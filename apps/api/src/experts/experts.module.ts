import { Module } from '@nestjs/common';
import { AgentModule } from '../agent/agent.module';
import { ExpertLimitsModule } from './expert-limits.module';
import { ExpertsController, RulesController } from './experts.controller';
import { ExpertsService } from './experts.service';

/** The pages of the experts: limits, settings, reports and task starts. */
@Module({
  imports: [AgentModule, ExpertLimitsModule],
  controllers: [ExpertsController, RulesController],
  providers: [ExpertsService],
  exports: [ExpertsService],
})
export class ExpertsModule {}
