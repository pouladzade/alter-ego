import { Injectable, Inject } from '@nestjs/common';
import type {
  Claim,
  ClaimEvidence,
  CreateClaimInput,
  DecideClaimInput,
  Entity,
  EntityKind,
  EvidenceRole,
  SupersedeClaimInput,
} from '@alter-ego/shared';
import {
  ActionRepository,
  CaseRepository,
  ClaimRepository,
  DraftRepository,
  EntityRepository,
  EvidenceRepository,
  RelationshipRepository,
  VaultRepository,
} from '@alter-ego/storage';
import type { Relationship } from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { conflict, notFound, validation } from '../errors';

/**
 * Owner-facing knowledge operations: the one identity, entities, claims with
 * review/correction/supersession, relationships, and evidence lineage. Every
 * operation requires an explicit authorization context.
 */
@Injectable()
export class KnowledgeService {
  constructor(
    @Inject(EntityRepository) private readonly entities: EntityRepository,
    @Inject(ClaimRepository) private readonly claims: ClaimRepository,
    @Inject(RelationshipRepository) private readonly relationships: RelationshipRepository,
    @Inject(EvidenceRepository) private readonly evidence: EvidenceRepository,
    @Inject(VaultRepository) private readonly vault: VaultRepository,
    @Inject(ActionRepository) private readonly actions: ActionRepository,
    @Inject(DraftRepository) private readonly drafts: DraftRepository,
    @Inject(CaseRepository) private readonly cases: CaseRepository,
  ) {}

  getOwner(ctx: AuthorizationContext): Entity {
    requireOwner(ctx);
    return this.entities.ensureOwner();
  }

  listEntities(ctx: AuthorizationContext): Entity[] {
    requireOwner(ctx);
    return this.entities.list();
  }

  createEntity(ctx: AuthorizationContext, kind: EntityKind): Entity {
    requireOwner(ctx);
    return this.entities.create(kind);
  }

  createClaim(ctx: AuthorizationContext, input: CreateClaimInput): Claim {
    requireOwner(ctx);
    const subject = this.entities.getById(input.subjectEntityId);
    if (!subject) {
      throw notFound('entity', input.subjectEntityId);
    }
    return this.claims.create(input);
  }

  listClaims(ctx: AuthorizationContext, subjectEntityId?: string): Claim[] {
    requireOwner(ctx);
    if (subjectEntityId) {
      return this.claims.listBySubject(subjectEntityId);
    }
    const owner = this.entities.ensureOwner();
    return this.claims.listBySubject(owner.id);
  }

  listCurrent(ctx: AuthorizationContext, subjectEntityId?: string, field?: string): Claim[] {
    requireOwner(ctx);
    const subject = subjectEntityId ?? this.entities.ensureOwner().id;
    return this.claims.listCurrent(subject, field);
  }

  decideClaim(
    ctx: AuthorizationContext,
    id: string,
    decision: DecideClaimInput['decision'],
  ): Claim {
    requireOwner(ctx);
    const claim = this.claims.getById(id);
    if (!claim) {
      throw notFound('claim', id);
    }
    if (claim.supersededAt !== null) {
      throw conflict('a newer fact has replaced this one; change the newer one instead');
    }
    return this.claims.decide(id, decision);
  }

  supersedeClaim(
    ctx: AuthorizationContext,
    id: string,
    input: SupersedeClaimInput,
  ): { successor: Claim; superseded: Claim } {
    requireOwner(ctx);
    const claim = this.claims.getById(id);
    if (!claim) {
      throw notFound('claim', id);
    }
    if (claim.reviewState === 'superseded') {
      throw validation(`claim already superseded: ${id}`);
    }
    const result = this.claims.supersede(id, input);
    // Invalidate any draft that assumed the superseded value, so approvals and
    // dispatch fail on stale assumptions (draft invalidation on supersession).
    this.actions.invalidateDependenciesForClaim(id);
    // Flag domain drafts stale and record a DraftStale event per affected case.
    const affectedDraftIds = this.drafts.markStaleForClaim(id);
    for (const draftId of affectedDraftIds) {
      const draft = this.drafts.getById(draftId);
      if (draft) {
        this.cases.appendEvent(draft.caseId, 'DraftStale', { draftId, claimId: id });
      }
    }
    return result;
  }

  createRelationship(
    ctx: AuthorizationContext,
    input: { subjectEntityId: string; objectEntityId: string; relType: string; claimId: string },
  ): Relationship {
    requireOwner(ctx);
    const claim = this.claims.getById(input.claimId);
    if (!claim) {
      throw notFound('claim', input.claimId);
    }
    return this.relationships.create(
      input.subjectEntityId,
      input.objectEntityId,
      input.relType,
      input.claimId,
    );
  }

  getEvidence(ctx: AuthorizationContext, claimId: string): ClaimEvidence[] {
    requireOwner(ctx);
    if (!this.claims.getById(claimId)) {
      throw notFound('claim', claimId);
    }
    return this.evidence.listForClaim(claimId);
  }

  linkEvidence(
    ctx: AuthorizationContext,
    input: { claimId: string; evidenceItemId: string; role: EvidenceRole },
  ): void {
    requireOwner(ctx);
    if (!this.claims.getById(input.claimId)) {
      throw notFound('claim', input.claimId);
    }
    if (!this.evidence.getById(input.evidenceItemId)) {
      throw notFound('evidence item', input.evidenceItemId);
    }
    this.evidence.linkClaimEvidence(input.claimId, input.evidenceItemId, input.role);
  }

  /** Links a stored passage to a claim as supporting or contradicting evidence. */
  linkPassageEvidence(
    ctx: AuthorizationContext,
    input: { claimId: string; passageId: string; role: EvidenceRole },
  ): void {
    requireOwner(ctx);
    if (!this.claims.getById(input.claimId)) {
      throw notFound('claim', input.claimId);
    }
    const passage = this.vault.getPassage(input.passageId);
    if (!passage) {
      throw notFound('passage', input.passageId);
    }
    const item = this.evidence.createItem('passage', passage.textHash, passage.id);
    this.evidence.linkClaimEvidence(input.claimId, item.id, input.role);
  }
}
