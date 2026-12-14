import { Module } from '@nestjs/common';
import { AppMetaRepository, SecretRepository } from '@alter-ego/storage';
import { AuthorityModule } from '../authority/authority.module';
import { DomainsModule } from '../domains/domains.module';
import { ProviderModule } from '../provider/provider.module';
import { KEY_PROVIDER, LocalFileKeyProvider } from './key-provider';
import { SecretStore } from './secret-store';
import { FetchHttpTransport } from './transport';
import { MAIL_TRANSPORT, MailService, MAIL_TOKEN_CLIENT, MAIL_API_CLIENT } from './mail.service';
import { JobSourceService } from './jobs.service';
import { IntegrationsController } from './integrations.controller';
import { OAuthCallbackController } from './oauth-callback.controller';

/**
 * Gmail connector + LinkedIn-assisted job source. The HTTP transport, OAuth
 * token client, and Gmail API client are injectable so synthetic tests can
 * substitute fakes and never touch a live account. The at-rest key provider is
 * a single shared instance with an explicit setup/unlock/lock lifecycle. The
 * job flow reuses the provider module for bounded draft runs under the
 * claim-granular grant gate (owner-selected profile facts only).
 */
@Module({
  imports: [AuthorityModule, DomainsModule, ProviderModule],
  controllers: [IntegrationsController, OAuthCallbackController],
  providers: [
    MailService,
    JobSourceService,
    {
      provide: KEY_PROVIDER,
      useFactory: (meta: AppMetaRepository): LocalFileKeyProvider => new LocalFileKeyProvider(meta),
      inject: [AppMetaRepository],
    },
    {
      provide: SecretStore,
      useFactory: (secrets: SecretRepository, keys: LocalFileKeyProvider): SecretStore =>
        new SecretStore(keys, secrets),
      inject: [SecretRepository, KEY_PROVIDER],
    },
    { provide: MAIL_TRANSPORT, useValue: new FetchHttpTransport() },
    { provide: MAIL_TOKEN_CLIENT, useValue: null },
    { provide: MAIL_API_CLIENT, useValue: null },
  ],
  exports: [MailService, JobSourceService],
})
export class IntegrationsModule {}
