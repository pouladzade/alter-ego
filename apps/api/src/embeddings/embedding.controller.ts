import { Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import type { EmbeddingStatus } from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { EmbeddingService } from './embedding.service';

/** Owner-facing control of the local embedding model. */
@Controller('embeddings')
export class EmbeddingController {
  constructor(private readonly embeddings: EmbeddingService) {}

  @Get('status')
  status(@Req() req: AuthenticatedRequest): EmbeddingStatus {
    return this.embeddings.status(ownerContextFor(req, 'embeddings.status'));
  }

  @Post('download')
  @HttpCode(202)
  download(@Req() req: AuthenticatedRequest): EmbeddingStatus {
    const ctx = ownerContextFor(req, 'embeddings.download');
    this.embeddings.startDownload(ctx);
    return this.embeddings.status(ctx);
  }

  @Post('rebuild')
  @HttpCode(202)
  rebuild(@Req() req: AuthenticatedRequest): EmbeddingStatus {
    const ctx = ownerContextFor(req, 'embeddings.rebuild');
    this.embeddings.rebuild(ctx);
    return this.embeddings.status(ctx);
  }
}
