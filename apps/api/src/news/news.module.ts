import { Module } from '@nestjs/common';
import type { DatabaseConnection } from '@alter-ego/storage';
import { ScheduleRepository } from '@alter-ego/storage';
import { ExpertLimitsModule } from '../experts/expert-limits.module';
import { DATABASE } from '../storage/storage.module';
import { NewsController } from './news.controller';
import { NewsService } from './news.service';

/** Checks that remember and the news they found, shown on Home. */
@Module({
  imports: [ExpertLimitsModule],
  controllers: [NewsController],
  providers: [
    NewsService,
    {
      provide: ScheduleRepository,
      useFactory: (db: DatabaseConnection): ScheduleRepository => new ScheduleRepository(db),
      inject: [DATABASE],
    },
  ],
  exports: [NewsService],
})
export class NewsModule {}
