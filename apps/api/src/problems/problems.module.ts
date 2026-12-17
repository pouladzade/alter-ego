import { Module } from '@nestjs/common';
import { resolveDataDir } from '@alter-ego/storage';
import { SystemLog } from '../logs/system-log';
import { ProblemLog, toSystemLog } from './problem-log';
import { ProblemsController } from './problems.controller';
import { ProblemsService } from './problems.service';

/** What went wrong in the server, in the page and in the work of the experts. */
@Module({
  controllers: [ProblemsController],
  providers: [
    ProblemsService,
    {
      provide: ProblemLog,
      useFactory: (log: SystemLog): ProblemLog =>
        new ProblemLog(resolveDataDir(), undefined, toSystemLog(log)),
      inject: [SystemLog],
    },
  ],
  exports: [ProblemLog, ProblemsService],
})
export class ProblemsModule {}
