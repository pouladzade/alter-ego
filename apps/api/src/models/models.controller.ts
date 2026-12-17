import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import { modelChoiceSchema } from '@alter-ego/shared';
import type { ModelsView } from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { parse } from '../experts/experts.controller';
import { ModelsService } from './models.service';

/** Which model works for the owner, and through which login. */
@Controller('models')
export class ModelsController {
  constructor(private readonly models: ModelsService) {}

  @Get()
  get(@Req() req: AuthenticatedRequest): Promise<ModelsView> {
    return this.models.view(ownerContextFor(req, 'models.read'));
  }

  @Put()
  choose(@Req() req: AuthenticatedRequest, @Body() body: unknown): Promise<ModelsView> {
    return this.models.choose(
      ownerContextFor(req, 'models.change'),
      parse(modelChoiceSchema, body),
    );
  }
}
