import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import type {
  AgentTask,
  ExpertPage,
  ExpertSummary,
  ExpertTaskItem,
  GeneralRules,
  ReportData,
  TaskCheck,
} from '@alter-ego/shared';
import {
  expertSettingsInputSchema,
  roleDefinitionSchema,
  rulesInputSchema,
  startExpertTaskInputSchema,
  switchExpertInputSchema,
} from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { validation } from '../errors';
import { ExpertsService } from './experts.service';

export function parse<T>(
  schema: { safeParse: (input: unknown) => { success: boolean; data?: T } },
  body: unknown,
): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw validation('invalid request body');
  }
  return result.data as T;
}

/** Owner-facing pages of experts (session and CSRF protected like every other route). */
@Controller('experts')
export class ExpertsController {
  constructor(private readonly experts: ExpertsService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest): ExpertSummary[] {
    return this.experts.list(ownerContextFor(req, 'experts.list'));
  }

  /** Makes a new role from the owner's form. The owner pressed the button, so it starts on. */
  @Post()
  createRole(@Req() req: AuthenticatedRequest, @Body() body: unknown): ExpertPage {
    return this.experts.createRole(
      ownerContextFor(req, 'experts.role'),
      parse(roleDefinitionSchema, body),
      true,
    );
  }

  @Put(':id/role')
  changeRole(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): ExpertPage {
    return this.experts.changeRole(
      ownerContextFor(req, 'experts.role'),
      id,
      parse(roleDefinitionSchema, body),
    );
  }

  @Delete(':id/role')
  removeRole(@Req() req: AuthenticatedRequest, @Param('id') id: string): ExpertSummary[] {
    return this.experts.removeRole(ownerContextFor(req, 'experts.role'), id);
  }

  @Put(':id/rules')
  rules(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): ExpertPage {
    const { rules } = parse(rulesInputSchema, body);
    return this.experts.saveRules(ownerContextFor(req, 'experts.rules'), id, rules);
  }

  @Get(':id')
  page(@Req() req: AuthenticatedRequest, @Param('id') id: string): ExpertPage {
    return this.experts.page(ownerContextFor(req, 'experts.page'), id);
  }

  @Patch(':id')
  switch(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): ExpertPage {
    const { on } = parse(switchExpertInputSchema, body);
    return this.experts.switch(ownerContextFor(req, 'experts.switch'), id, on);
  }

  @Put(':id/settings')
  settings(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): ExpertPage {
    const { values } = parse(expertSettingsInputSchema, body);
    return this.experts.saveSettings(ownerContextFor(req, 'experts.settings'), id, values);
  }

  @Put(':id/limits/:effect')
  putLimit(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('effect') effect: string,
    @Body() body: unknown,
  ): ExpertPage {
    return this.experts.putLimit(ownerContextFor(req, 'experts.limit'), id, effect, body);
  }

  @Delete(':id/limits/:effect')
  deleteLimit(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('effect') effect: string,
  ): ExpertPage {
    return this.experts.deleteLimit(ownerContextFor(req, 'experts.limit'), id, effect);
  }

  @Post(':id/tasks/:task/check')
  check(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('task') task: string,
    @Body() body: unknown,
  ): TaskCheck {
    const { input } = parse(startExpertTaskInputSchema, body);
    return this.experts.check(ownerContextFor(req, 'experts.check'), id, task, input);
  }

  @Post(':id/tasks/:task')
  start(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('task') task: string,
    @Body() body: unknown,
  ): AgentTask {
    const { input } = parse(startExpertTaskInputSchema, body);
    return this.experts.start(ownerContextFor(req, 'experts.start'), id, task, input);
  }

  @Get(':id/tasks')
  tasks(@Req() req: AuthenticatedRequest, @Param('id') id: string): ExpertTaskItem[] {
    return this.experts.tasks(ownerContextFor(req, 'experts.tasks'), id);
  }

  @Get(':id/reports/:report')
  report(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('report') report: string,
    @Query('month') month?: unknown,
  ): ReportData {
    if (month !== undefined && typeof month !== 'string') {
      throw validation('month must be text');
    }
    return this.experts.report(ownerContextFor(req, 'experts.report'), id, report, month);
  }
}

/** The rules that hold for every expert and for the chat. */
@Controller('rules')
export class RulesController {
  constructor(private readonly experts: ExpertsService) {}

  @Get()
  read(@Req() req: AuthenticatedRequest): GeneralRules {
    return this.experts.generalRules(ownerContextFor(req, 'rules.read'));
  }

  @Put()
  save(@Req() req: AuthenticatedRequest, @Body() body: unknown): GeneralRules {
    const { rules } = parse(rulesInputSchema, body);
    return this.experts.saveGeneralRules(ownerContextFor(req, 'rules.save'), rules);
  }
}
