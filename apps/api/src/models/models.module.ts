import { Module } from '@nestjs/common';
import { ExpertLimitsModule } from '../experts/expert-limits.module';
import { ACCOUNT_READER, readAccount } from './claude-code';
import { ModelsController } from './models.controller';
import { ModelsService } from './models.service';

/** The model of the chat and of each expert, and how Claude Code is signed in. */
@Module({
  imports: [ExpertLimitsModule],
  controllers: [ModelsController],
  providers: [ModelsService, { provide: ACCOUNT_READER, useValue: readAccount }],
  exports: [ModelsService],
})
export class ModelsModule {}
