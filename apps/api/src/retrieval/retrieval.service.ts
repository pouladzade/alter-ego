import { Injectable, Inject } from '@nestjs/common';
import type { ClaimEvidence, SearchHit } from '@alter-ego/shared';
import { SearchRepository, EvidenceRepository, ClaimRepository } from '@alter-ego/storage';
import type { VectorSearchCapability } from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { notFound } from '../errors';
import { EmbeddingService } from '../embeddings/embedding.service';
import { MIN_SIMILARITY } from '../embeddings/model-files';
import { anyOf, allOf, queryWords } from './query-words';

/** Meaning-based matches taken ahead of keyword matches. */
const VECTOR_HITS = 10;
const RESULT_LIMIT = 50;

/**
 * Retrieval over indexed passages and evidence. Search results carry source
 * citations and are filtered by the authorization layer. When the local embedding
 * model is ready, meaning-based matches come first and keyword matches follow
 * (the spike showed equal-weight rank fusion ranks worse than vectors alone, and
 * keyword-only misses paraphrases and the other language). Without the model,
 * search is keyword-only and says so through the embeddings status.
 */
@Injectable()
export class RetrievalService {
  constructor(
    @Inject(SearchRepository) private readonly searchRepo: SearchRepository,
    @Inject(EvidenceRepository) private readonly evidence: EvidenceRepository,
    @Inject(ClaimRepository) private readonly claims: ClaimRepository,
    @Inject(EmbeddingService) private readonly embeddings: EmbeddingService,
  ) {}

  async search(ctx: AuthorizationContext, query: string): Promise<SearchHit[]> {
    requireOwner(ctx);
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      return [];
    }
    const keyword = this.keywordSearch(trimmed);
    const queryVector = this.embeddings.hasVectors()
      ? await this.embeddings.embedQuery(trimmed)
      : null;
    if (!queryVector) {
      return keyword;
    }
    const semanticIds = this.embeddings
      .nearest(queryVector, VECTOR_HITS)
      .filter((n) => n.score >= MIN_SIMILARITY)
      .map((n) => n.passageId);
    const semantic = this.searchRepo.hitsForPassages(semanticIds);
    const seen = new Set(semantic.map((hit) => hit.passageId));
    return [...semantic, ...keyword.filter((hit) => !seen.has(hit.passageId))].slice(
      0,
      RESULT_LIMIT,
    );
  }

  /**
   * Keyword search. First the query as written, so quotes and operators work and
   * passages with every word win. A question rarely matches like that, so without
   * a hit the question and filler words are dropped and the remaining words are
   * searched together; then any of its words counts, best match first, and last
   * the file name.
   */
  private keywordSearch(query: string): SearchHit[] {
    const exact = this.tryKeywords(query);
    if (exact.length > 0) return exact;
    const words = queryWords(query);
    if (words.length === 0) return [];
    const meaningful = this.tryKeywords(allOf(words));
    if (meaningful.length > 0) return meaningful;
    const any = this.tryKeywords(anyOf(words));
    return any.length > 0 ? any : this.searchRepo.searchFileNames(words);
  }

  /** A query that is not valid FTS syntax has no hits. */
  private tryKeywords(query: string): SearchHit[] {
    try {
      return this.searchRepo.search(query);
    } catch {
      return [];
    }
  }

  getEvidence(ctx: AuthorizationContext, claimId: string): ClaimEvidence[] {
    requireOwner(ctx);
    if (!this.claims.getById(claimId)) {
      throw notFound('claim', claimId);
    }
    return this.evidence.listForClaim(claimId);
  }

  vectorCapability(): VectorSearchCapability {
    if (!this.embeddings.isReady()) {
      return { available: false, reason: 'the local embedding model is not ready' };
    }
    return this.embeddings.hasVectors()
      ? { available: true }
      : { available: false, reason: 'no passages have been indexed yet' };
  }
}
