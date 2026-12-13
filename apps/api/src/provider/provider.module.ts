import { Module } from '@nestjs/common';
import { AuthorityModule } from '../authority/authority.module';
import { CodexProviderAdapter } from './provider-adapter';
import { ProviderController } from './provider.controller';
import { PROVIDER_ADAPTER, ProviderService } from './provider.service';

@Module({
  imports: [AuthorityModule],
  controllers: [ProviderController],
  providers: [
    {
      provide: PROVIDER_ADAPTER,
      useFactory: (): CodexProviderAdapter => new CodexProviderAdapter(),
    },
    ProviderService,
  ],
  exports: [ProviderService],
})
export class ProviderModule {}
