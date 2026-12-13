import { Controller, Get, Query } from '@nestjs/common';
import type { SearchHit } from '@alter-ego/shared';
import type { VectorSearchCapability } from '@alter-ego/storage';
import { ownerContext } from '../authorization/authorization-context';
import { RetrievalService } from './retrieval.service';

@Controller('search')
export class RetrievalController {
  constructor(private readonly retrieval: RetrievalService) {}

  @Get()
  search(@Query('q') q: string): SearchHit[] {
    return this.retrieval.search(ownerContext('owner-ui search'), q ?? '');
  }

  @Get('vector-capability')
  vectorCapability(): VectorSearchCapability {
    return this.retrieval.vectorCapability();
  }
}
