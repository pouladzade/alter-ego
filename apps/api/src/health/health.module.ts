import { Module } from '@nestjs/common';
import { ProviderModule } from '../provider/provider.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  imports: [ProviderModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
