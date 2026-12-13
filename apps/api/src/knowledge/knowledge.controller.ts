import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import type { Claim, ClaimEvidence, Entity } from '@alter-ego/shared';
import {
  createClaimInputSchema,
  decideClaimInputSchema,
  entityKindSchema,
  supersedeClaimInputSchema,
} from '@alter-ego/shared';
import type { Relationship } from '@alter-ego/storage';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { AppException } from '../errors';
import { KnowledgeService } from './knowledge.service';

function parse<T>(
  schema: { safeParse: (input: unknown) => { success: boolean; data?: T } },
  body: unknown,
): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new AppException('VALIDATION', 'invalid request body', 400);
  }
  return result.data as T;
}

@Controller('knowledge')
export class KnowledgeController {
  constructor(private readonly knowledge: KnowledgeService) {}

  @Get('owner')
  owner(@Req() req: AuthenticatedRequest): Entity {
    return this.knowledge.getOwner(ownerContextFor(req, 'owner-ui'));
  }

  @Get('entities')
  entities(@Req() req: AuthenticatedRequest): Entity[] {
    return this.knowledge.listEntities(ownerContextFor(req, 'owner-ui'));
  }

  @Post('entities')
  createEntity(@Req() req: AuthenticatedRequest, @Body() body: { kind: unknown }): Entity {
    const kind = parse(entityKindSchema, body.kind);
    return this.knowledge.createEntity(ownerContextFor(req, 'owner-ui'), kind);
  }

  @Get('claims')
  claims(
    @Req() req: AuthenticatedRequest,
    @Query('subjectEntityId') subjectEntityId?: string,
  ): Claim[] {
    return this.knowledge.listClaims(ownerContextFor(req, 'owner-ui'), subjectEntityId);
  }

  @Get('claims/current')
  current(
    @Req() req: AuthenticatedRequest,
    @Query('subjectEntityId') subjectEntityId?: string,
    @Query('field') field?: string,
  ): Claim[] {
    return this.knowledge.listCurrent(ownerContextFor(req, 'owner-ui'), subjectEntityId, field);
  }

  @Post('claims')
  createClaim(@Req() req: AuthenticatedRequest, @Body() body: unknown): Claim {
    return this.knowledge.createClaim(
      ownerContextFor(req, 'owner-ui'),
      parse(createClaimInputSchema, body),
    );
  }

  @Post('claims/:id/decide')
  decide(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown): Claim {
    return this.knowledge.decideClaim(
      ownerContextFor(req, 'owner-ui'),
      id,
      parse(decideClaimInputSchema, body).decision,
    );
  }

  @Post('claims/:id/supersede')
  supersede(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.knowledge.supersedeClaim(
      ownerContextFor(req, 'owner-ui'),
      id,
      parse(supersedeClaimInputSchema, body),
    );
  }

  @Get('claims/:id/evidence')
  evidence(@Req() req: AuthenticatedRequest, @Param('id') id: string): ClaimEvidence[] {
    return this.knowledge.getEvidence(ownerContextFor(req, 'owner-ui'), id);
  }

  @Post('relationships')
  createRelationship(
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      subjectEntityId: unknown;
      objectEntityId: unknown;
      relType: unknown;
      claimId: unknown;
    },
  ): Relationship {
    if (
      typeof body.subjectEntityId !== 'string' ||
      typeof body.objectEntityId !== 'string' ||
      typeof body.relType !== 'string' ||
      typeof body.claimId !== 'string'
    ) {
      throw new AppException('VALIDATION', 'invalid request body', 400);
    }
    return this.knowledge.createRelationship(ownerContextFor(req, 'owner-ui'), {
      subjectEntityId: body.subjectEntityId,
      objectEntityId: body.objectEntityId,
      relType: body.relType,
      claimId: body.claimId,
    });
  }

  @Post('claims/:id/evidence')
  linkEvidence(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { evidenceItemId: unknown; role: unknown },
  ): void {
    if (
      typeof body.evidenceItemId !== 'string' ||
      (body.role !== 'supports' && body.role !== 'contradicts')
    ) {
      throw new AppException('VALIDATION', 'invalid request body', 400);
    }
    this.knowledge.linkEvidence(ownerContextFor(req, 'owner-ui'), {
      claimId: id,
      evidenceItemId: body.evidenceItemId,
      role: body.role,
    });
  }

  @Post('claims/:id/evidence/passage')
  linkPassageEvidence(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { passageId: unknown; role: unknown },
  ): void {
    if (
      typeof body.passageId !== 'string' ||
      (body.role !== 'supports' && body.role !== 'contradicts')
    ) {
      throw new AppException('VALIDATION', 'invalid request body', 400);
    }
    this.knowledge.linkPassageEvidence(ownerContextFor(req, 'owner-ui'), {
      claimId: id,
      passageId: body.passageId,
      role: body.role,
    });
  }
}
