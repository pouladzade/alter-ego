import { Injectable, Inject } from '@nestjs/common';
import type { ClaimEvidence, SearchHit } from '@alter-ego/shared';
import { SearchRepository, EvidenceRepository, ClaimRepository } from '@alter-ego/storage';
import type { VectorSearchAdapter, VectorSearchCapability } from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { notFound } from '../errors';

/**
 * Retrieval over indexed passages and evidence. Search results carry source
 * citations and are filtered by the authorization layer. Vector semantic search
 * is reported as unavailable until a pinned local embedder is adopted (Stage
 * gate); no fake vectors are produced.
 */
@Injectable()
export class RetrievalService {
  constructor(
    @Inject(SearchRepository) private readonly searchRepo: SearchRepository,
    @Inject(EvidenceRepository) private readonly evidence: EvidenceRepository,
    @Inject(ClaimRepository) private readonly claims: ClaimRepository,
    @Inject('VectorSearchAdapter') private readonly vectors: VectorSearchAdapter,
  ) {}

  search(ctx: AuthorizationContext, query: string): SearchHit[] {
    requireOwner(ctx);
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      return [];
    }
    return this.searchRepo.search(trimmed);
  }

  getEvidence(ctx: AuthorizationContext, claimId: string): ClaimEvidence[] {
    requireOwner(ctx);
    if (!this.claims.getById(claimId)) {
      throw notFound('claim', claimId);
    }
    return this.evidence.listForClaim(claimId);
  }

  vectorCapability(): VectorSearchCapability {
    return this.vectors.capability();
  }
}
