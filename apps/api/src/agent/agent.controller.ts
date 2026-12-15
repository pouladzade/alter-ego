import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import type { AgentSettings, AgentTask } from '@alter-ego/shared';
import { createAgentTaskInputSchema, updateAgentSettingsInputSchema } from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { validation } from '../errors';
import { AgentService } from './agent.service';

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

/** Owner-facing control plane for the browser agent (session + CSRF protected). */
@Controller('agent')
export class AgentController {
  constructor(private readonly agent: AgentService) {}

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
}
