import { Body, Controller, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import type { LogPage } from '@alter-ego/shared';
import { logQuerySchema, pageLogSchema } from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { parse } from '../experts/experts.controller';
import { LogsService } from './logs.service';

/** Control, Log; and the place where the pages send what they wrote down. */
@Controller('logs')
export class LogsController {
  constructor(private readonly logs: LogsService) {}

  @Get()
  read(@Req() req: AuthenticatedRequest, @Query() query: unknown): LogPage {
    return this.logs.read(ownerContextFor(req, 'logs.read'), parse(logQuerySchema, query));
  }

  @Post()
  @HttpCode(204)
  add(@Req() req: AuthenticatedRequest, @Body() body: unknown): void {
    this.logs.fromPage(ownerContextFor(req, 'logs.add'), parse(pageLogSchema, body));
  }
}
