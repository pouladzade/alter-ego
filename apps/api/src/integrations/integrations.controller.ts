import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import type {
  Draft,
  JobSource,
  MailConnection,
  MailConnectionStatusView,
  MailDispatch,
  MailImport,
} from '@alter-ego/shared';
import {
  completeOAuthInputSchema,
  configureMailInputSchema,
  createJobSourceInputSchema,
  dispatchMailInputSchema,
  importMailInputSchema,
} from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { AppException } from '../errors';
import { MailService, type MailSendResult } from './mail.service';
import { JobSourceService } from './jobs.service';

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

@Controller('integrations')
export class IntegrationsController {
  constructor(
    private readonly mail: MailService,
    private readonly jobSources: JobSourceService,
  ) {}

  /* ------------------------------- Gmail --------------------------------- */

  @Get('gmail/status')
  status(@Req() req: AuthenticatedRequest): MailConnectionStatusView {
    return this.mail.status(ownerContextFor(req, 'owner-ui gmail status'));
  }

  @Post('gmail/configure')
  configure(@Req() req: AuthenticatedRequest, @Body() body: unknown): MailConnectionStatusView {
    return this.mail.configure(
      ownerContextFor(req, 'owner-ui gmail configure'),
      parse(configureMailInputSchema, body).clientId,
    );
  }

  @Post('gmail/complete')
  async complete(@Req() req: AuthenticatedRequest, @Body() body: unknown): Promise<MailConnection> {
    const input = parse(completeOAuthInputSchema, body);
    return this.mail.complete(
      ownerContextFor(req, 'owner-ui gmail complete'),
      input.code,
      input.state,
    );
  }

  @Post('gmail/revoke')
  revoke(@Req() req: AuthenticatedRequest): MailConnection {
    return this.mail.revoke(ownerContextFor(req, 'owner-ui gmail revoke'));
  }

  @Get('gmail/imports')
  imports(@Req() req: AuthenticatedRequest): MailImport[] {
    return this.mail.listImports(ownerContextFor(req, 'owner-ui gmail imports'));
  }

  @Get('gmail/search')
  search(
    @Req() req: AuthenticatedRequest,
    @Query('q') query?: string,
  ): Promise<Array<{ id: string; threadId: string }>> {
    return this.mail.searchMessages(ownerContextFor(req, 'owner-ui gmail search'), query ?? '');
  }

  @Post('gmail/import')
  importMessage(@Req() req: AuthenticatedRequest, @Body() body: unknown): Promise<MailImport> {
    return this.mail.importMessage(
      ownerContextFor(req, 'owner-ui gmail import'),
      parse(importMailInputSchema, body),
    );
  }

  @Post('gmail/draft')
  draftReply(@Req() req: AuthenticatedRequest, @Body() body: unknown): Draft {
    const input = body as { importId: unknown; body: unknown };
    if (typeof input.importId !== 'string' || typeof input.body !== 'string') {
      throw new AppException('VALIDATION', 'importId and body are required', 400);
    }
    return this.mail.draftReply(
      ownerContextFor(req, 'owner-ui gmail draft reply'),
      input.importId,
      input.body,
    );
  }

  @Get('gmail/dispatches')
  dispatches(@Req() req: AuthenticatedRequest): MailDispatch[] {
    return this.mail.listDispatches(ownerContextFor(req, 'owner-ui gmail dispatches'));
  }

  @Post('gmail/actions/:id/authorize')
  authorize(@Req() req: AuthenticatedRequest, @Param('id') id: string): { ok: boolean } {
    this.mail.authorizeSend(ownerContextFor(req, 'owner-ui gmail authorize send'), id);
    return { ok: true };
  }

  @Post('gmail/actions/:id/dispatch')
  dispatch(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<MailSendResult> {
    parse(dispatchMailInputSchema, body);
    return this.mail.dispatch(ownerContextFor(req, 'owner-ui gmail dispatch'), id);
  }

  @Post('gmail/actions/:id/reconcile')
  reconcile(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<{ outcome: 'confirmed_success' | 'confirmed_failure'; evidence: string }> {
    return this.mail.reconcile(ownerContextFor(req, 'owner-ui gmail reconcile'), id);
  }

  /* ------------------------------ LinkedIn ------------------------------- */

  @Get('jobs')
  listJobs(@Req() req: AuthenticatedRequest): JobSource[] {
    return this.jobSources.list(ownerContextFor(req, 'owner-ui job sources'));
  }

  @Post('jobs')
  createJob(@Req() req: AuthenticatedRequest, @Body() body: unknown): JobSource {
    return this.jobSources.create(
      ownerContextFor(req, 'owner-ui job source create'),
      parse(createJobSourceInputSchema, body),
    );
  }

  @Post('jobs/:id/prepare')
  prepare(@Req() req: AuthenticatedRequest, @Param('id') id: string): JobSource {
    return this.jobSources.prepare(ownerContextFor(req, 'owner-ui job source prepare'), id);
  }

  @Post('jobs/:id/handoff')
  handoff(@Req() req: AuthenticatedRequest, @Param('id') id: string): JobSource {
    return this.jobSources.handOff(ownerContextFor(req, 'owner-ui job source handoff'), id);
  }

  @Post('jobs/:id/submitted')
  submitted(@Req() req: AuthenticatedRequest, @Param('id') id: string): JobSource {
    return this.jobSources.markSubmitted(ownerContextFor(req, 'owner-ui job source submitted'), id);
  }

  @Post('jobs/:id/confirm')
  confirm(@Req() req: AuthenticatedRequest, @Param('id') id: string): JobSource {
    return this.jobSources.confirm(ownerContextFor(req, 'owner-ui job source confirm'), id);
  }
}
