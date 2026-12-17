import { Module } from '@nestjs/common';
import { resolveDataDir } from '@alter-ego/storage';
import { ProblemLog } from './problem-log';
import { ProblemsController } from './problems.controller';
import { ProblemsService } from './problems.service';

/** What went wrong in the server, in the page and in the work of the experts. */
@Module({
  controllers: [ProblemsController],
  providers: [
    ProblemsService,
    { provide: ProblemLog, useFactory: (): ProblemLog => new ProblemLog(resolveDataDir()) },
  ],
  exports: [ProblemLog, ProblemsService],
})
export class ProblemsModule {}
