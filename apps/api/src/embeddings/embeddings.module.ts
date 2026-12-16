import { Module } from '@nestjs/common';
import { resolveDataDir } from '@alter-ego/storage';
import { EmbeddingController } from './embedding.controller';
import { EMBEDDING_STORE, EmbeddingService } from './embedding.service';
import { EmbeddingModelStore } from './model-store';

@Module({
  controllers: [EmbeddingController],
  providers: [
    EmbeddingService,
    { provide: EMBEDDING_STORE, useFactory: () => new EmbeddingModelStore(resolveDataDir()) },
  ],
  exports: [EmbeddingService],
})
export class EmbeddingsModule {}
