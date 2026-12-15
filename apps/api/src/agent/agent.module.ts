import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { Module } from '@nestjs/common';
import { SESSION_FACTORY, createSdkSessionFactory } from './agent-session';
import type { SessionFactory } from './agent-session';
import { AGENT_CLOCK, AgentService } from './agent.service';
import { AgentController } from './agent.controller';
import { AgentRunner, BROWSER_PREPARE } from './agent.runner';
import { browserConfig, cdpEndpoint, ensureBrowser } from './browser';

const DEFAULT_MODEL = 'claude-sonnet-5-5';

/** Finds the installed Claude Code executable: env override first, then PATH. */
export function resolveClaudePath(env: NodeJS.ProcessEnv = process.env): string | null {
  const explicit = env['ALTER_EGO_CLAUDE_PATH'];
  if (explicit) {
    return existsSync(explicit) ? explicit : null;
  }
  for (const dir of (env['PATH'] ?? '').split(delimiter)) {
    const candidate = join(dir, 'claude');
    if (dir && existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

const sessionFactory: SessionFactory = (request) => {
  const claudePath = resolveClaudePath();
  if (!claudePath) {
    throw new Error(
      'Claude Code was not found. Install it, or set ALTER_EGO_CLAUDE_PATH to its executable.',
    );
  }
  return createSdkSessionFactory({
    claudePath,
    model: process.env['ALTER_EGO_AGENT_MODEL'] ?? DEFAULT_MODEL,
    cwd: process.cwd(),
    cdpEndpoint: cdpEndpoint(browserConfig()),
  })(request);
};

/** Browser-first agent: task queue, limits, event log and the session runner. */
@Module({
  controllers: [AgentController],
  providers: [
    AgentService,
    AgentRunner,
    { provide: AGENT_CLOCK, useValue: () => new Date() },
    { provide: SESSION_FACTORY, useValue: sessionFactory },
    { provide: BROWSER_PREPARE, useValue: () => ensureBrowser(browserConfig()) },
  ],
  exports: [AgentService, AgentRunner],
})
export class AgentModule {}
