import { Module } from '@nestjs/common';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import {
  findDocumentSetsDir,
  findDocumentTypesDir,
  loadDocumentCatalog,
} from '../document-records/document-catalog';
import { DocumentRecordsController } from '../document-records/document-records.controller';
import {
  DOCUMENT_CATALOG,
  DOCUMENT_CLOCK,
  DocumentRecordsService,
} from '../document-records/document-records.service';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { PassageBackfillService } from './passage-backfill.service';

@Module({
  imports: [EmbeddingsModule],
  controllers: [DocumentsController, DocumentRecordsController],
  providers: [
    DocumentsService,
    PassageBackfillService,
    DocumentRecordsService,
    // An invalid type or set file stops the start, with the file named.
    {
      provide: DOCUMENT_CATALOG,
      useFactory: () => loadDocumentCatalog(findDocumentTypesDir(), findDocumentSetsDir()),
    },
    { provide: DOCUMENT_CLOCK, useValue: () => new Date() },
  ],
  exports: [DocumentsService, DocumentRecordsService],
})
export class DocumentsModule {}
