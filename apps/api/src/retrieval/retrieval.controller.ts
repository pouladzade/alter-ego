import { Controller, Get, Query, Req } from '@nestjs/common';
import type { SearchHit } from '@alter-ego/shared';
import type { VectorSearchCapability } from '@alter-ego/storage';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { RetrievalService } from './retrieval.service';

@Controller('search')
export class RetrievalController {
  constructor(private readonly retrieval: RetrievalService) {}

  @Get()
  search(@Req() req: AuthenticatedRequest, @Query('q') q: string): Promise<SearchHit[]> {
    return this.retrieval.search(ownerContextFor(req, 'owner-ui search'), q ?? '');
  }

  @Get('vector-capability')
  vectorCapability(): VectorSearchCapability {
    return this.retrieval.vectorCapability();
  }
}
