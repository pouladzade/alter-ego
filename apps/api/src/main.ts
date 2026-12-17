import 'reflect-metadata';
import { ShutdownSignal } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  acquireLifecycleLock,
  ensureDataDirPermissions,
  resolveDataDir,
  type LifecycleLock,
} from '@alter-ego/storage';
import { AppModule } from './app.module';
import { BootstrapSecretService } from './auth/bootstrap-secret';
import { AgentRunner } from './agent/agent.runner';
import { AssistantService } from './agent/assistant.service';
import { SystemLog, defaultWindowLogDir } from './logs/system-log';
import { ProblemLog, toSystemLog } from './problems/problem-log';
import { ProblemLogger } from './problems/server-problems';
import { linuxNote } from './reports/desktop-note';
import { ReportsService } from './reports/reports.service';
import { endWhenQuiet } from './end-when-quiet';
import { appVersion } from '@alter-ego/shared';

/**
 * Held for the entire API process lifetime so a concurrent restore can never
 * overwrite the database while this process is alive but idle. Released on
 * clean shutdown; the OS releases the underlying advisory lock automatically
 * if the process is killed.
 */
let lifecycleLock: LifecycleLock | undefined;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

/**
 * Enforces loopback-only binding. The local web UI is served on the loopback
 * interface; binding to a public or network interface is not part of this
 * deployment mode and would let any process on the network reach the API.
 */
function resolveHost(raw: string | undefined): string {
  const host = raw ?? '127.0.0.1';
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `refusing to bind to non-loopback host "${host}": alter-ego serves its local UI on 127.0.0.1 only`,
    );
  }
  return host;
}

function releaseLifecycleLock(): void {
  if (lifecycleLock) {
    lifecycleLock.release();
    lifecycleLock = undefined;
  }
}

async function bootstrap(): Promise<void> {
  // Acquire the lifecycle lock before the application starts listening so the
  // lock is held for the whole process lifetime (including while idle), and a
  // restore can never slip past an alive-but-idle API.
  const dataDir = resolveDataDir();
  ensureDataDirPermissions(dataDir);
  // From here on a crash leaves a trace, also one before the app is up. It still ends the process.
  const log = new SystemLog({ dataDir, windowDir: defaultWindowLogDir() });
  const problems = new ProblemLog(dataDir, undefined, toSystemLog(log));
  process.on('uncaughtExceptionMonitor', (error) => problems.addError(error, 'crash'));
  const release = process.env['ALTER_EGO_RELEASE'] ?? 'development';
  log.info('server', 'app', `Starting version ${appVersion} (${release})`, {
    data: { node: process.version, pid: process.pid },
  });
  process.once('exit', (code) => log.info('server', 'app', `Ended with code ${code}`));
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    process.prependListener(signal, () => log.info('server', 'app', `Asked to stop (${signal})`));
  }
  lifecycleLock = acquireLifecycleLock(dataDir);
  // Release the lock on any normal process exit (clean signal-driven shutdown
  // or natural drain). On SIGKILL the OS releases the advisory lock itself.
  process.once('exit', releaseLifecycleLock);

  // An open dashboard keeps a live event stream; without this, stopping would wait for it forever.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: new ProblemLogger(problems, log),
    forceCloseConnections: true,
  });
  // Route SIGTERM/SIGINT to Nest's graceful shutdown so the lock is released
  // on a clean stop (launch.sh sends these signals to stop the supervised app).
  // Only these: by default every signal closes it at once, also the one for an update below.
  app.enableShutdownHooks([ShutdownSignal.SIGTERM, ShutdownSignal.SIGINT, ShutdownSignal.SIGHUP]);
  app.setGlobalPrefix('api');
  app.disable('x-powered-by');
  // An expert is sent as a whole when the owner installs or changes it.
  app.useBodyParser('json', { limit: '4mb' });

  // Serve the built React static assets from the same process. The API global
  // prefix (`/api`) is registered on the Nest router, which takes precedence
  // over static files; the static layer only serves the UI bundle and never
  // resolves an `/api/*` path to `index.html`.
  const webDist = resolve(__dirname, '../../web/dist');
  if (existsSync(webDist)) {
    app.useStaticAssets(webDist, { index: 'index.html' });
  }

  // Serve the repository docs (owner guides) under /docs so the local UI can
  // link them. Markdown is served as-is; this is reference material, never
  // application data.
  const docsDir = resolve(__dirname, '../../../docs');
  if (existsSync(docsDir)) {
    app.useStaticAssets(docsDir, { prefix: '/docs/', index: false });
  }

  // An update is installed (tools/desktop/deploy.sh): the service starts the new version
  // when this one ends, which it does between two tasks.
  const runner = app.get(AgentRunner);
  const assistant = app.get(AssistantService);
  process.once('SIGUSR2', () => {
    log.info('server', 'app', 'A new version is installed; this one ends between two tasks');
    endWhenQuiet(
      () => runner.betweenTasks && !assistant.busy,
      () => process.kill(process.pid, 'SIGTERM'),
    );
  });

  const host = resolveHost(process.env.HOST);
  const port = Number(process.env.PORT ?? 3000);
  app.get(ReportsService).connectDesktop(linuxNote);
  await app.listen(port, host);
  console.log(`alter-ego API listening on http://${host}:${port}`);
  log.info('server', 'app', `Ready on port ${port}`);

  // On a fresh first launch, surface the one-time bootstrap secret to the
  // console (and it is also written to a 0600 file in the data directory) so a
  // local CLI can complete setup without a browser Origin. It is invalidated
  // once setup succeeds.
  const bootstrap = app.get(BootstrapSecretService);
  const secret = bootstrap.secretForConsole;
  if (secret) {
    console.log(
      `alter-ego first-launch bootstrap secret (also in ${bootstrap.filePath}): ${secret}`,
    );
  }
}

void bootstrap();
