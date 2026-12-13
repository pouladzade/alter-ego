import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import type {
  CandidateClaim,
  Draft,
  Grant,
  ProviderRun,
  ProviderStatus,
  ProviderUsage,
} from '@alter-ego/shared';
import {
  decideCandidateClaimInputSchema,
  grantCaseAccessInputSchema,
  runDraftInputSchema,
} from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { AppException } from '../errors';
import { ProviderService } from './provider.service';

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

@Controller('provider')
export class ProviderController {
  constructor(private readonly provider: ProviderService) {}

  @Get('status')
  status(): ProviderStatus {
    return this.provider.getStatus();
  }

  @Post('probe')
  async probe(): Promise<ProviderStatus> {
    return this.provider.refreshStatus();
  }

  @Get('runs')
  runs(@Req() req: AuthenticatedRequest): ProviderRun[] {
    return this.provider.listRuns(ownerContextFor(req, 'owner-ui provider runs'));
  }

  @Post('runs/cancel')
  cancel(@Req() req: AuthenticatedRequest, @Body() body: { runId: unknown }): ProviderRun {
    if (typeof body.runId !== 'string' || body.runId.length === 0) {
      throw new AppException('VALIDATION', 'runId is required', 400);
    }
    return this.provider.cancelRun(ownerContextFor(req, 'owner-ui provider cancel'), body.runId);
  }

  @Get('usage')
  usage(@Req() req: AuthenticatedRequest): ProviderUsage[] {
    return this.provider.listUsage(ownerContextFor(req, 'owner-ui provider usage'));
  }

  @Get('candidate-claims')
  candidateClaims(@Req() req: AuthenticatedRequest): CandidateClaim[] {
    return this.provider.listCandidateClaims(ownerContextFor(req, 'owner-ui candidate claims'));
  }

  @Post('candidate-claims/:id/decide')
  decideCandidateClaim(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): CandidateClaim {
    const input = parse(decideCandidateClaimInputSchema, body);
    return this.provider.decideCandidateClaim(
      ownerContextFor(req, 'owner-ui candidate claim decide'),
      id,
      input.decision,
    );
  }

  @Post('draft')
  async runDraft(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<{ run: ProviderRun; draft: Draft | null }> {
    const input = parse(runDraftInputSchema, body);
    return this.provider.runDraft(
      ownerContextFor(req, 'owner-ui provider draft run'),
      input.caseId,
    );
  }

  @Post('grant-case-access')
  grantCaseAccess(@Req() req: AuthenticatedRequest, @Body() body: unknown): Grant[] {
    const input = parse(grantCaseAccessInputSchema, body);
    return this.provider.grantCaseAccess(
      ownerContextFor(req, 'owner-ui provider grant case access'),
      input.caseId,
      { subjectEntityIds: input.subjectEntityIds ?? [] },
    );
  }
}
