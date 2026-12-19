import { SecretsModule } from '../secrets/secrets.module';
import { Module } from '@nestjs/common';
import { ExpertLimitsModule } from '../experts/expert-limits.module';
import { NewsModule } from '../news/news.module';
import { requireClaudePath } from '../models/claude-code';
import { ModelsModule } from '../models/models.module';
import { ModelsService } from '../models/models.service';
import { SESSION_FACTORY, createSdkSessionFactory } from './agent-session';
import type { SessionFactory } from './agent-session';
import { AGENT_CLOCK, AgentService } from './agent.service';
import { AgentController } from './agent.controller';
import { AgentRunner, BROWSER_PREPARE } from './agent.runner';
import { createSdkProfileExtractor, PROFILE_EXTRACTOR } from './profile-extractor';
import type { ProfileExtractor } from './profile-extractor';
import { browserConfig, cdpEndpoint, ensureBrowser } from './browser';

const sessionFactory =
  (models: ModelsService): SessionFactory =>
  (request) =>
    createSdkSessionFactory({
      claudePath: requireClaudePath(),
      model: models.forTask(request.guard.task),
      cdpEndpoint: cdpEndpoint(browserConfig()),
    })(request);

const profileExtractor =
  (models: ModelsService): ProfileExtractor =>
  async (input) =>
    createSdkProfileExtractor({
      claudePath: requireClaudePath(),
      model: models.forChat(),
      cwd: process.cwd(),
    })(input);

/** Browser-first agent: task queue, limits, event log and the session runner. */
@Module({
  imports: [ExpertLimitsModule, NewsModule, ModelsModule, SecretsModule],
  controllers: [AgentController],
  providers: [
    AgentService,
    AgentRunner,
    { provide: AGENT_CLOCK, useValue: () => new Date() },
    { provide: SESSION_FACTORY, useFactory: sessionFactory, inject: [ModelsService] },
    { provide: PROFILE_EXTRACTOR, useFactory: profileExtractor, inject: [ModelsService] },
    { provide: BROWSER_PREPARE, useValue: () => ensureBrowser(browserConfig()) },
  ],
  exports: [AgentService, AgentRunner],
})
export class AgentModule {}
