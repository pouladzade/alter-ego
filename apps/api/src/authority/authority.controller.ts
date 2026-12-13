import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import type { Action, Approval, AuditEntry, Grant } from '@alter-ego/shared';
import {
  approvalRequestSchema,
  createGrantInputSchema,
  decideApprovalInputSchema,
  markOutcomeInputSchema,
  prepareActionInputSchema,
  revokeApprovalInputSchema,
  revokeGrantInputSchema,
} from '@alter-ego/shared';
import { WorkflowRepository } from '@alter-ego/storage';
import type { WorkflowLease, WorkflowRun } from '@alter-ego/storage';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { AppException } from '../errors';
import { AuthorityService } from './authority.service';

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

const RUN_TTL_MS = 60 * 60 * 1000;

@Controller('authority')
export class AuthorityController {
  constructor(
    private readonly authority: AuthorityService,
    private readonly workflows: WorkflowRepository,
  ) {}

  @Get('grants')
  grants(@Req() req: AuthenticatedRequest): Grant[] {
    return this.authority.listGrants(ownerContextFor(req, 'owner-ui grants'));
  }

  @Post('grants')
  createGrant(@Req() req: AuthenticatedRequest, @Body() body: unknown): Grant {
    return this.authority.createGrant(
      ownerContextFor(req, 'owner-ui grant create'),
      parse(createGrantInputSchema, body),
    );
  }

  @Post('grants/:id/revoke')
  revokeGrant(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Grant {
    return this.authority.revokeGrant(
      ownerContextFor(req, 'owner-ui grant revoke'),
      id,
      parse(revokeGrantInputSchema, body).reason,
    );
  }

  @Get('approvals')
  approvals(@Req() req: AuthenticatedRequest): Approval[] {
    return this.authority.listApprovals(ownerContextFor(req, 'owner-ui approvals'));
  }

  @Post('approvals')
  submitApproval(@Req() req: AuthenticatedRequest, @Body() body: unknown): Approval {
    const input = parse(approvalRequestSchema, body);
    return this.authority.submitApproval(ownerContextFor(req, 'owner-ui approval request'), {
      actionId: input.actionId,
      recipient: input.recipient,
      target: input.target,
      payload: input.payload,
      version: input.version,
      purpose: input.purpose,
      validUntil: input.validUntil ?? null,
    });
  }

  @Post('approvals/:id/decide')
  decideApproval(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Approval {
    const input = parse(decideApprovalInputSchema, body);
    return this.authority.decideApproval(
      ownerContextFor(req, 'owner-ui approval decide'),
      id,
      input.decision,
      input.reason ?? null,
    );
  }

  @Post('approvals/:id/revoke')
  revokeApproval(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Approval {
    return this.authority.revokeApproval(
      ownerContextFor(req, 'owner-ui approval revoke'),
      id,
      parse(revokeApprovalInputSchema, body).reason,
    );
  }

  @Get('actions')
  actions(@Req() req: AuthenticatedRequest): Action[] {
    return this.authority.listActions(ownerContextFor(req, 'owner-ui actions'));
  }

  @Post('actions')
  prepareAction(@Req() req: AuthenticatedRequest, @Body() body: unknown): Action {
    return this.authority.prepareAction(
      ownerContextFor(req, 'owner-ui action prepare'),
      parse(prepareActionInputSchema, body),
    );
  }

  @Post('actions/:id/dependency')
  addDependency(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { claimId: unknown },
  ): { ok: boolean } {
    if (typeof body.claimId !== 'string') {
      throw new AppException('VALIDATION', 'claimId is required', 400);
    }
    this.authority.addClaimDependency(
      ownerContextFor(req, 'owner-ui action dependency'),
      id,
      body.claimId,
    );
    return { ok: true };
  }

  @Post('dispatch/:id')
  dispatch(
    @Param('id') id: string,
    @Body() body: { payload: unknown; fencingToken: unknown },
  ): { dispatched: boolean } {
    if (typeof body.payload !== 'string') {
      throw new AppException('VALIDATION', 'payload is required', 400);
    }
    const token = typeof body.fencingToken === 'string' ? body.fencingToken : null;
    this.authority.dispatch(id, body.payload, token);
    return { dispatched: true };
  }

  @Post('actions/:id/outcome')
  markOutcome(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Action {
    const input = parse(markOutcomeInputSchema, body);
    if (input.outcome === 'outcome_unknown') {
      return this.authority.markOutcomeUnknown(id, input.evidence ?? null);
    }
    return this.authority.reconcile(id, input.outcome, input.evidence ?? null);
  }

  @Post('actions/:id/reconcile')
  reconcile(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Action {
    const input = parse(markOutcomeInputSchema, body);
    if (input.outcome === 'outcome_unknown') {
      throw new AppException('VALIDATION', 'reconcile requires a confirmed outcome', 400);
    }
    return this.authority.reconcile(id, input.outcome, input.evidence ?? null);
  }

  @Get('audit')
  audit(@Req() req: AuthenticatedRequest, @Query('limit') limit?: string): AuditEntry[] {
    const parsed = Number(limit ?? '200');
    const safe = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 200;
    return this.authority.listAudit(ownerContextFor(req, 'owner-ui audit'), safe);
  }

  @Post('runs')
  startRun(): WorkflowRun {
    return this.workflows.startRun(null);
  }

  @Post('runs/:id/lease')
  acquireLease(@Param('id') id: string): WorkflowLease {
    return this.workflows.acquireLease(
      id,
      'owner',
      new Date(Date.now() + RUN_TTL_MS).toISOString(),
    );
  }
}
