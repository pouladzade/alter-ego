import { Module } from '@nestjs/common';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { PassageBackfillService } from './passage-backfill.service';

@Module({
  controllers: [DocumentsController],
  providers: [DocumentsService, PassageBackfillService],
  exports: [DocumentsService],
})
export class DocumentsModule {}
