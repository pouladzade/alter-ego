import { Module } from '@nestjs/common';
import { AgentModule } from '../agent/agent.module';
import { ExpertLimitsModule } from './expert-limits.module';
import { ExpertsController, RulesController } from './experts.controller';
import { ExpertFilesController } from './expert-files.controller';
import { ExpertFilesService } from './expert-files.service';
import { ExpertsService } from './experts.service';

/** The pages of the experts: limits, settings, reports, task starts and their files. */
@Module({
  imports: [AgentModule, ExpertLimitsModule],
  controllers: [ExpertFilesController, ExpertsController, RulesController],
  providers: [ExpertsService, ExpertFilesService],
  exports: [ExpertsService],
})
export class ExpertsModule {}
