import { Module } from '@nestjs/common';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { ProviderModule } from '../provider/provider.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  imports: [ProviderModule, EmbeddingsModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
