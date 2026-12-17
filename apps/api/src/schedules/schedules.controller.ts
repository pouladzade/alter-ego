import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import type { ScheduleView } from '@alter-ego/shared';
import { changeScheduleInputSchema, createScheduleInputSchema } from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { parse } from '../experts/experts.controller';
import { SchedulesService } from './schedules.service';

/** The owner's Schedule page (session and CSRF protected like every other route). */
@Controller('schedules')
export class SchedulesController {
  constructor(private readonly schedules: SchedulesService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest): ScheduleView[] {
    return this.schedules.list(ownerContextFor(req, 'schedules.list'));
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown): ScheduleView {
    return this.schedules.create(
      ownerContextFor(req, 'schedules.create'),
      parse(createScheduleInputSchema, body),
    );
  }

  @Patch(':id')
  change(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): ScheduleView {
    return this.schedules.change(
      ownerContextFor(req, 'schedules.change'),
      id,
      parse(changeScheduleInputSchema, body),
    );
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string): ScheduleView[] {
    return this.schedules.remove(ownerContextFor(req, 'schedules.remove'), id);
  }
}
