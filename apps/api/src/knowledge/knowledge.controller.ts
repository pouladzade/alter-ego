import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import type { Claim, ClaimEvidence, Entity } from '@alter-ego/shared';
import {
  createClaimInputSchema,
  decideClaimInputSchema,
  entityKindSchema,
  supersedeClaimInputSchema,
} from '@alter-ego/shared';
import type { Relationship } from '@alter-ego/storage';
import { ownerContext } from '../authorization/authorization-context';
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
  owner(): Entity {
    return this.knowledge.getOwner(ownerContext('owner-ui'));
  }

  @Get('entities')
  entities(): Entity[] {
    return this.knowledge.listEntities(ownerContext('owner-ui'));
  }

  @Post('entities')
  createEntity(@Body() body: { kind: unknown }): Entity {
    const kind = parse(entityKindSchema, body.kind);
    return this.knowledge.createEntity(ownerContext('owner-ui'), kind);
  }

  @Get('claims')
  claims(@Query('subjectEntityId') subjectEntityId?: string): Claim[] {
    return this.knowledge.listClaims(ownerContext('owner-ui'), subjectEntityId);
  }

  @Get('claims/current')
  current(
    @Query('subjectEntityId') subjectEntityId?: string,
    @Query('field') field?: string,
  ): Claim[] {
    return this.knowledge.listCurrent(ownerContext('owner-ui'), subjectEntityId, field);
  }

  @Post('claims')
  createClaim(@Body() body: unknown): Claim {
    return this.knowledge.createClaim(
      ownerContext('owner-ui'),
      parse(createClaimInputSchema, body),
    );
  }

  @Post('claims/:id/decide')
  decide(@Param('id') id: string, @Body() body: unknown): Claim {
    return this.knowledge.decideClaim(
      ownerContext('owner-ui'),
      id,
      parse(decideClaimInputSchema, body).decision,
    );
  }

  @Post('claims/:id/supersede')
  supersede(@Param('id') id: string, @Body() body: unknown) {
    return this.knowledge.supersedeClaim(
      ownerContext('owner-ui'),
      id,
      parse(supersedeClaimInputSchema, body),
    );
  }

  @Get('claims/:id/evidence')
  evidence(@Param('id') id: string): ClaimEvidence[] {
    return this.knowledge.getEvidence(ownerContext('owner-ui'), id);
  }

  @Post('relationships')
  createRelationship(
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
    return this.knowledge.createRelationship(ownerContext('owner-ui'), {
      subjectEntityId: body.subjectEntityId,
      objectEntityId: body.objectEntityId,
      relType: body.relType,
      claimId: body.claimId,
    });
  }

  @Post('claims/:id/evidence')
  linkEvidence(
    @Param('id') id: string,
    @Body() body: { evidenceItemId: unknown; role: unknown },
  ): void {
    if (
      typeof body.evidenceItemId !== 'string' ||
      (body.role !== 'supports' && body.role !== 'contradicts')
    ) {
      throw new AppException('VALIDATION', 'invalid request body', 400);
    }
    this.knowledge.linkEvidence(ownerContext('owner-ui'), {
      claimId: id,
      evidenceItemId: body.evidenceItemId,
      role: body.role,
    });
  }

  @Post('claims/:id/evidence/passage')
  linkPassageEvidence(
    @Param('id') id: string,
    @Body() body: { passageId: unknown; role: unknown },
  ): void {
    if (
      typeof body.passageId !== 'string' ||
      (body.role !== 'supports' && body.role !== 'contradicts')
    ) {
      throw new AppException('VALIDATION', 'invalid request body', 400);
    }
    this.knowledge.linkPassageEvidence(ownerContext('owner-ui'), {
      claimId: id,
      passageId: body.passageId,
      role: body.role,
    });
  }
}
