import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import type {
  ActivityItem,
  Approval,
  Case,
  CaseEvent,
  Draft,
  Goal,
  Question,
  WorkflowCheckpoint,
  WorkflowRun,
  WorkflowStep,
} from '@alter-ego/shared';
import {
  answerQuestionInputSchema,
  caseStateSchema,
  checkpointInputSchema,
  createCaseInputSchema,
  createDraftInputSchema,
  createGoalInputSchema,
  decideApprovalInputSchema,
  reviseDraftInputSchema,
  revokeApprovalInputSchema,
  setGoalStateInputSchema,
  startRunInputSchema,
} from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { AppException } from '../errors';
import { DomainsService } from './domains.service';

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

@Controller('domains')
export class DomainsController {
  constructor(private readonly domains: DomainsService) {}

  /* Goals */

  @Get('goals')
  goals(@Req() req: AuthenticatedRequest): Goal[] {
    return this.domains.listGoals(ownerContextFor(req, 'owner-ui goals'));
  }

  @Post('goals')
  createGoal(@Req() req: AuthenticatedRequest, @Body() body: unknown): Goal {
    return this.domains.createGoal(
      ownerContextFor(req, 'owner-ui goal create'),
      parse(createGoalInputSchema, body),
    );
  }

  @Post('goals/:id/state')
  setGoalState(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Goal {
    return this.domains.setGoalState(
      ownerContextFor(req, 'owner-ui goal state'),
      id,
      parse(setGoalStateInputSchema, body),
    );
  }

  /* Cases */

  @Get('cases')
  cases(@Req() req: AuthenticatedRequest): Case[] {
    return this.domains.listCases(ownerContextFor(req, 'owner-ui cases'));
  }

  @Post('cases')
  createCase(@Req() req: AuthenticatedRequest, @Body() body: unknown): Case {
    return this.domains.createCase(
      ownerContextFor(req, 'owner-ui case create'),
      parse(createCaseInputSchema, body),
    );
  }

  @Post('cases/:id/transition')
  transitionCase(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { state: unknown },
  ): Case {
    const state = parse(caseStateSchema, body.state);
    return this.domains.transitionCase(ownerContextFor(req, 'owner-ui case transition'), id, state);
  }

  @Get('cases/:id/events')
  caseEvents(@Req() req: AuthenticatedRequest, @Param('id') id: string): CaseEvent[] {
    return this.domains.caseEvents(ownerContextFor(req, 'owner-ui case events'), id);
  }

  /* Drafts */

  @Get('drafts')
  drafts(@Req() req: AuthenticatedRequest, @Query('caseId') caseId?: string): Draft[] {
    return this.domains.listDrafts(ownerContextFor(req, 'owner-ui drafts'), caseId);
  }

  @Post('cases/:id/drafts')
  createDraft(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Draft {
    return this.domains.createDraft(
      ownerContextFor(req, 'owner-ui draft create'),
      id,
      parse(createDraftInputSchema, body),
    );
  }

  @Post('drafts/:id/revise')
  reviseDraft(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Draft {
    return this.domains.reviseDraft(
      ownerContextFor(req, 'owner-ui draft revise'),
      id,
      parse(reviseDraftInputSchema, body),
    );
  }

  @Post('drafts/:id/submit')
  submitDraft(@Req() req: AuthenticatedRequest, @Param('id') id: string): Draft {
    return this.domains.submitDraftForApproval(ownerContextFor(req, 'owner-ui draft submit'), id);
  }

  @Post('approvals/:id/decide')
  decideApproval(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Approval {
    const input = parse(decideApprovalInputSchema, body);
    return this.domains.decideApproval(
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
    return this.domains.revokeApproval(
      ownerContextFor(req, 'owner-ui approval revoke'),
      id,
      parse(revokeApprovalInputSchema, body).reason,
    );
  }

  /* Workflows */

  @Get('runs')
  runs(@Req() req: AuthenticatedRequest): WorkflowRun[] {
    return this.domains.listRuns(ownerContextFor(req, 'owner-ui runs'));
  }

  @Post('runs')
  startRun(@Req() req: AuthenticatedRequest, @Body() body: unknown): WorkflowRun {
    const input = parse(startRunInputSchema, body);
    return this.domains.startRun(ownerContextFor(req, 'owner-ui run start'), {
      caseId: input.caseId ?? null,
      definitionKey: input.definitionKey,
      definitionVersion: input.definitionVersion,
      inputSnapshotHash: input.inputSnapshotHash ?? null,
    });
  }

  @Post('runs/:id/steps')
  addStep(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { kind: unknown },
  ): WorkflowStep {
    if (typeof body.kind !== 'string' || body.kind.length === 0) {
      throw new AppException('VALIDATION', 'kind is required', 400);
    }
    return this.domains.addStep(ownerContextFor(req, 'owner-ui step add'), id, body.kind);
  }

  @Post('steps/:id/complete')
  completeStep(@Req() req: AuthenticatedRequest, @Param('id') id: string): WorkflowStep {
    return this.domains.completeStep(ownerContextFor(req, 'owner-ui step complete'), id, null);
  }

  @Post('runs/:id/checkpoint')
  checkpoint(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): WorkflowCheckpoint {
    return this.domains.checkpoint(
      ownerContextFor(req, 'owner-ui checkpoint'),
      id,
      parse(checkpointInputSchema, body),
    );
  }

  @Post('runs/:id/resume')
  resume(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): { run: WorkflowRun; checkpoint: WorkflowCheckpoint | null } {
    return this.domains.resume(ownerContextFor(req, 'owner-ui run resume'), id);
  }

  /* Questions */

  @Get('questions')
  questions(@Req() req: AuthenticatedRequest, @Query('caseId') caseId?: string): Question[] {
    return this.domains.listQuestions(ownerContextFor(req, 'owner-ui questions'), caseId);
  }

  @Post('cases/:id/questions')
  askQuestion(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { prompt: unknown; runId: unknown },
  ): Question {
    if (typeof body.prompt !== 'string' || body.prompt.length === 0) {
      throw new AppException('VALIDATION', 'prompt is required', 400);
    }
    const runId = typeof body.runId === 'string' ? body.runId : null;
    return this.domains.askQuestion(
      ownerContextFor(req, 'owner-ui question ask'),
      id,
      body.prompt,
      runId,
    );
  }

  @Post('questions/:id/answer')
  answerQuestion(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Question {
    return this.domains.answerQuestion(
      ownerContextFor(req, 'owner-ui question answer'),
      id,
      parse(answerQuestionInputSchema, body),
    );
  }

  /* Activity */

  @Get('activity')
  activity(@Req() req: AuthenticatedRequest, @Query('limit') limit?: string): ActivityItem[] {
    const parsed = Number(limit ?? '200');
    const safe = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 200;
    return this.domains.activity(ownerContextFor(req, 'owner-ui activity'), safe);
  }
}
