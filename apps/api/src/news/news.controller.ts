import { Body, Controller, Get, Param, Post, Put, Req } from '@nestjs/common';
import type { NewsView, QuietHoursSetting } from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { NewsService } from './news.service';

/** Owner-facing news: the Home panel's items and the quiet-hours setting. */
@Controller('news')
export class NewsController {
  constructor(private readonly news: NewsService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest): NewsView {
    return this.news.list(ownerContextFor(req, 'news.list'));
  }

  @Post(':id/dismiss')
  dismiss(@Req() req: AuthenticatedRequest, @Param('id') id: string): { dismissed: boolean } {
    return this.news.dismiss(ownerContextFor(req, 'news.dismiss'), id);
  }

  @Post('dismiss-all')
  dismissAll(@Req() req: AuthenticatedRequest, @Body() body: unknown): { dismissed: true } {
    return this.news.dismissAll(ownerContextFor(req, 'news.dismiss-all'), body);
  }

  @Get('quiet-hours')
  quietHours(@Req() req: AuthenticatedRequest): QuietHoursSetting {
    return this.news.quietHoursSetting(ownerContextFor(req, 'news.quiet-hours'));
  }

  @Put('quiet-hours')
  setQuietHours(@Req() req: AuthenticatedRequest, @Body() body: unknown): QuietHoursSetting {
    return this.news.setQuietHours(ownerContextFor(req, 'news.quiet-hours.change'), body);
  }
}
