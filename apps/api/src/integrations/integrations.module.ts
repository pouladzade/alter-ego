import { Module } from '@nestjs/common';
import { resolveDataDir, SecretRepository } from '@alter-ego/storage';
import { AuthorityModule } from '../authority/authority.module';
import { DomainsModule } from '../domains/domains.module';
import { LocalFileKeyProvider } from './key-provider';
import { SecretStore } from './secret-store';
import { FetchHttpTransport } from './transport';
import { MAIL_TRANSPORT, MailService, MAIL_TOKEN_CLIENT, MAIL_API_CLIENT } from './mail.service';
import { JobSourceService } from './jobs.service';
import { IntegrationsController } from './integrations.controller';

/**
 * Gmail connector + LinkedIn-assisted job source. The HTTP transport, OAuth
 * token client, and Gmail API client are injectable so synthetic tests can
 * substitute fakes and never touch a live account.
 */
@Module({
  imports: [AuthorityModule, DomainsModule],
  controllers: [IntegrationsController],
  providers: [
    MailService,
    JobSourceService,
    {
      provide: 'MAIL_KEY_PROVIDER',
      useFactory: (): LocalFileKeyProvider => new LocalFileKeyProvider(resolveDataDir()),
    },
    {
      provide: SecretStore,
      useFactory: (secrets: SecretRepository): SecretStore => {
        const keys = new LocalFileKeyProvider(resolveDataDir());
        return new SecretStore(keys, secrets);
      },
      inject: [SecretRepository],
    },
    { provide: MAIL_TRANSPORT, useValue: new FetchHttpTransport() },
    { provide: MAIL_TOKEN_CLIENT, useValue: null },
    { provide: MAIL_API_CLIENT, useValue: null },
  ],
  exports: [MailService, JobSourceService],
})
export class IntegrationsModule {}
