import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { AgentEvent, AgentSettings, AgentTask } from '@alter-ego/shared';
import {
  answerTaskQuestionInputSchema,
  holdTaskQuestionInputSchema,
  profileImportInputSchema,
  settleEffectInputSchema,
  createAgentTaskInputSchema,
  updateAgentSettingsInputSchema,
} from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { Public } from '../auth/public.decorator';
import { validation } from '../errors';
import { AgentRunner } from './agent.runner';
import type { RunnerStatus } from './agent.runner';
import { AgentService } from './agent.service';
import { EventStream } from './event-stream';

function parse<T>(
  schema: { safeParse: (input: unknown) => { success: boolean; data?: T } },
  body: unknown,
): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw validation('invalid request body');
  }
  return result.data as T;
}

/** Parses a non-negative safe-integer string; anything else is a validation error. */
function parseNonNegativeInt(value: string, name: string): number {
  if (!/^\d+$/.test(value)) {
    throw validation(`${name} must be a non-negative integer`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw validation(`${name} must be a non-negative integer`);
  }
  return parsed;
}

function parseOptionalInt(value: unknown, name: string): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw validation(`${name} must be a non-negative integer`);
  }
  return parseNonNegativeInt(value, name);
}

function parseOptionalString(value: unknown, name: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw validation(`${name} must be a string`);
  }
  return value;
}

/** Starting id for the SSE stream: `Last-Event-ID` header, else `afterId` query. */
function parseStreamStartId(header: string | string[] | undefined, query: unknown): number {
  if (header !== undefined) {
    if (typeof header !== 'string') {
      throw validation('Last-Event-ID must be a non-negative integer');
    }
    return parseNonNegativeInt(header, 'Last-Event-ID');
  }
  return parseOptionalInt(query, 'afterId') ?? 0;
}

/** Owner-facing control plane for the browser agent (session + CSRF protected). */
@Controller('agent')
export class AgentController {
  constructor(
    private readonly agent: AgentService,
    private readonly runner: AgentRunner,
  ) {}

  @Get('tasks')
  list(@Req() req: AuthenticatedRequest): AgentTask[] {
    return this.agent.list(ownerContextFor(req, 'agent.list'));
  }

  @Post('tasks')
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown): AgentTask {
    return this.agent.create(
      ownerContextFor(req, 'agent.create'),
      parse(createAgentTaskInputSchema, body),
    );
  }

  @Post('tasks/:id/cancel')
  cancel(@Req() req: AuthenticatedRequest, @Param('id') id: string): AgentTask {
    return this.agent.cancel(ownerContextFor(req, 'agent.cancel'), id);
  }

  @Post('tasks/:id/approve')
  approve(@Req() req: AuthenticatedRequest, @Param('id') id: string): AgentTask {
    const ctx = ownerContextFor(req, 'agent.approve');
    const task = this.agent.approve(ctx, id);
    // The owner's own words go out on the click, without starting the rest of the queue.
    if (task.payload['askFirst'] === true) this.runner.startOnly(ctx, [task.id]);
    return task;
  }

  @Post('tasks/:id/question/answer')
  answerQuestion(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): AgentTask {
    const { answer } = parse(answerTaskQuestionInputSchema, body);
    return this.agent.answerQuestion(ownerContextFor(req, 'agent.question.answer'), id, answer);
  }

  @Post('tasks/:id/question/hold')
  holdQuestion(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): AgentTask {
    const { typing } = parse(holdTaskQuestionInputSchema, body);
    return this.agent.holdQuestion(ownerContextFor(req, 'agent.question.hold'), id, typing);
  }

  @Post('tasks/:id/question/decline')
  declineQuestion(@Req() req: AuthenticatedRequest, @Param('id') id: string): AgentTask {
    return this.agent.declineQuestion(ownerContextFor(req, 'agent.question.decline'), id);
  }

  @Post('tasks/:id/settle')
  settle(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): AgentTask {
    const { sent } = parse(settleEffectInputSchema, body);
    return this.agent.settle(ownerContextFor(req, 'agent.settle'), id, sent);
  }

  @Get('settings')
  settings(@Req() req: AuthenticatedRequest): AgentSettings {
    return this.agent.getSettings(ownerContextFor(req, 'agent.settings'));
  }

  @Patch('settings')
  updateSettings(@Req() req: AuthenticatedRequest, @Body() body: unknown): AgentSettings {
    return this.agent.updateSettings(
      ownerContextFor(req, 'agent.settings'),
      parse(updateAgentSettingsInputSchema, body),
    );
  }

  @Get('events')
  listEvents(
    @Req() req: AuthenticatedRequest,
    @Query('afterId') afterId?: unknown,
    @Query('taskId') taskId?: unknown,
    @Query('limit') limit?: unknown,
  ): AgentEvent[] {
    const options: { afterId?: number; taskId?: string; limit?: number } = {};
    const after = parseOptionalInt(afterId, 'afterId');
    if (after !== undefined) {
      options.afterId = after;
    }
    const task = parseOptionalString(taskId, 'taskId');
    if (task !== undefined) {
      options.taskId = task;
    }
    const max = parseOptionalInt(limit, 'limit');
    if (max !== undefined) {
      options.limit = max;
    }
    return this.agent.listEvents(ownerContextFor(req, 'agent.events'), options);
  }

  @Get('events/stream')
  stream(@Req() req: AuthenticatedRequest, @Res() res: Response): void {
    const ctx = ownerContextFor(req, 'agent.events.stream');
    const startAfterId = parseStreamStartId(req.headers['last-event-id'], req.query['afterId']);

    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.flushHeaders();

    // `close` fires when the client disconnects; the stream must not leave a
    // polling timer behind (it would keep writing to a dead socket forever).
    const stream = new EventStream(
      {
        list: (afterId) => this.agent.listEvents(ctx, { afterId }),
        send: (chunk) => {
          if (!res.destroyed && res.writable) {
            res.write(chunk);
          }
        },
        schedule: (fn, ms) => {
          const timer = setTimeout(fn, ms);
          return { clear: () => clearTimeout(timer) };
        },
        close: () => {
          res.end();
        },
      },
      { startAfterId },
    );
    req.on('close', () => {
      stream.stop();
    });
    stream.start();
  }

  @Get('runner')
  runnerStatus(@Req() req: AuthenticatedRequest): RunnerStatus {
    return this.runner.status(ownerContextFor(req, 'agent.runner'));
  }

  @Post('runner/start')
  runnerStart(@Req() req: AuthenticatedRequest): RunnerStatus {
    return this.runner.start(ownerContextFor(req, 'agent.runner.start'));
  }

  /**
   * Works without a session, so Stop is never refused. Public routes still need a
   * request from this app's own page (see `BootstrapGuard`), and the answer says
   * nothing about the task.
   */
  @Public()
  @Post('runner/stop')
  async runnerStop(): Promise<RunnerStatus> {
    const { state } = await this.runner.stopNow();
    return { state, taskId: null };
  }

  @Post('profile/import')
  importProfile(@Req() req: AuthenticatedRequest, @Body() body: unknown): Promise<AgentSettings> {
    const input = parse(profileImportInputSchema, body);
    return this.agent.importProfile(ownerContextFor(req, 'agent.profile.import'), input.text);
  }
}
