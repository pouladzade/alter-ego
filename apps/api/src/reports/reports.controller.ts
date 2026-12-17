import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { parse } from '../experts/experts.controller';
import { ReportsService } from './reports.service';

const settingSchema = z.strictObject({ on: z.boolean() });

/** Whether the clone also tells the owner on the desktop when work has ended. */
@Controller('reports/desktop')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  get(@Req() req: AuthenticatedRequest): { on: boolean } {
    return { on: this.reports.desktopOn(ownerContextFor(req, 'reports.read')) };
  }

  @Put()
  set(@Req() req: AuthenticatedRequest, @Body() body: unknown): { on: boolean } {
    const { on } = parse(settingSchema, body);
    return { on: this.reports.setDesktop(ownerContextFor(req, 'reports.change'), on) };
  }
}
