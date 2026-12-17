import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import type { ProblemView } from '@alter-ego/shared';
import { pageProblemSchema } from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { parse } from '../experts/experts.controller';
import { ProblemsService } from './problems.service';

/** The Problems page, and the place where the page in the browser reports its own. */
@Controller('problems')
export class ProblemsController {
  constructor(private readonly problems: ProblemsService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest): ProblemView[] {
    return this.problems.list(ownerContextFor(req, 'problems.list'));
  }

  @Post()
  @HttpCode(204)
  report(@Req() req: AuthenticatedRequest, @Body() body: unknown): void {
    this.problems.fromPage(ownerContextFor(req, 'problems.report'), parse(pageProblemSchema, body));
  }

  @Post('seen')
  @HttpCode(200)
  seen(@Req() req: AuthenticatedRequest): ProblemView[] {
    return this.problems.markSeen(ownerContextFor(req, 'problems.seen'));
  }
}
