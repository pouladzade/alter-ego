import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
  StreamableFile,
} from '@nestjs/common';
import type { ExpertCheck, ExpertFiles, ExpertPage, ExpertSummary } from '@alter-ego/shared';
import {
  checkExpertInputSchema,
  copyExpertInputSchema,
  saveExpertInputSchema,
} from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { parse } from './experts.controller';
import { ExpertFilesService } from './expert-files.service';

/** The expert file: look, install, change, go back, copy, take along (session and CSRF protected). */
@Controller('experts')
export class ExpertFilesController {
  constructor(private readonly service: ExpertFilesService) {}

  @Post('files/check')
  @HttpCode(200)
  check(@Req() req: AuthenticatedRequest, @Body() body: unknown): ExpertCheck {
    const { source, id } = parse(checkExpertInputSchema, body);
    return this.service.check(ownerContextFor(req, 'experts.files'), source, id);
  }

  @Post('files')
  install(@Req() req: AuthenticatedRequest, @Body() body: unknown): ExpertPage {
    const { source, accept } = parse(saveExpertInputSchema, body);
    return this.service.install(ownerContextFor(req, 'experts.files'), source, accept);
  }

  @Get(':id/files')
  files(@Req() req: AuthenticatedRequest, @Param('id') id: string): ExpertFiles {
    return this.service.files(ownerContextFor(req, 'experts.files'), id);
  }

  @Put(':id/files')
  change(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): ExpertPage {
    const { source, accept } = parse(saveExpertInputSchema, body);
    return this.service.change(ownerContextFor(req, 'experts.files'), id, source, accept);
  }

  @Delete(':id/files')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string): ExpertSummary[] {
    return this.service.remove(ownerContextFor(req, 'experts.files'), id);
  }

  @Post(':id/back')
  @HttpCode(200)
  goBack(@Req() req: AuthenticatedRequest, @Param('id') id: string): ExpertPage {
    return this.service.goBack(ownerContextFor(req, 'experts.files'), id);
  }

  @Post(':id/copy')
  copy(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): ExpertPage {
    const { name } = parse(copyExpertInputSchema, body);
    return this.service.copy(ownerContextFor(req, 'experts.files'), id, name);
  }

  @Get(':id/download')
  @Header('Cache-Control', 'no-store')
  download(@Req() req: AuthenticatedRequest, @Param('id') id: string): StreamableFile {
    const bytes = this.service.download(ownerContextFor(req, 'experts.files'), id);
    return new StreamableFile(bytes, {
      type: 'application/x-tar',
      // The id is made of letters, digits and hyphens only.
      disposition: `attachment; filename="${id}.expert"`,
    });
  }
}
