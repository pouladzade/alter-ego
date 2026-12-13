import { Controller, Get, Inject } from '@nestjs/common';
import type { HealthReport } from '@alter-ego/shared';
import { HealthService } from './health.service';

@Controller('health')
export class HealthController {
  constructor(@Inject(HealthService) private readonly health: HealthService) {}

  @Get()
  report(): HealthReport {
    return this.health.report();
  }
}
