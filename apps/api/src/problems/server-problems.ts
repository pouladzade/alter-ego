import type { ArgumentsHost, LoggerService } from '@nestjs/common';
import { Catch, HttpException, Inject } from '@nestjs/common';
import { BaseExceptionFilter, HttpAdapterHost } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { SystemLog } from '../logs/system-log';
import { ProblemLog } from './problem-log';

/** Writes down every request that ended in a fault of the server. The answer stays as it was. */
@Catch()
export class ServerProblemFilter extends BaseExceptionFilter {
  constructor(
    @Inject(HttpAdapterHost) { httpAdapter }: HttpAdapterHost,
    @Inject(ProblemLog) private readonly problems: ProblemLog,
  ) {
    super(httpAdapter);
  }

  override catch(error: unknown, host: ArgumentsHost): void {
    const status =
      error instanceof HttpException
        ? error.getStatus()
        : ((error as { statusCode?: unknown } | null)?.statusCode ?? 500);
    if (typeof status !== 'number' || status >= 500) {
      const http = host.switchToHttp();
      const { method, path } = http.getRequest<Request>();
      // The same number as in the system log and in the page that asked.
      const request = http.getResponse<Response>().getHeader?.('X-Request-Id');
      const id = typeof request === 'string' ? ` (request ${request})` : '';
      this.problems.addError(error, `${method} ${path}${id}`);
    }
    super.catch(error, host);
  }
}

/** Nest's start messages: one line per route and module, nothing to look into. */
const STARTUP = new Set(['RoutesResolver', 'RouterExplorer', 'InstanceLoader']);

/** What parts of the app write through Nest's logger. Warnings and errors are problems too. */
export class ProblemLogger implements LoggerService {
  constructor(
    private readonly problems: ProblemLog,
    private readonly system: SystemLog | null = null,
  ) {}

  log(message: unknown, context?: string): void {
    if (!STARTUP.has(context ?? '')) this.system?.info('server', context ?? 'app', String(message));
  }

  debug(message: unknown, context?: string): void {
    this.system?.debug('server', context ?? 'app', String(message));
  }

  verbose(message: unknown, context?: string): void {
    this.debug(message, context);
  }

  warn(message: unknown, context?: string): void {
    this.problems.add('server', { message: String(message), where: context });
  }

  error(message: unknown, ...rest: unknown[]): void {
    const context = rest.at(-1);
    // Failed requests are written down by the filter, with their address.
    if (context === 'ExceptionsHandler') return;
    if (message instanceof Error) {
      this.problems.addError(message, typeof context === 'string' ? context : undefined);
      return;
    }
    const detail = rest.length > 1 && typeof rest[0] === 'string' ? rest[0] : undefined;
    const where = typeof context === 'string' ? context : undefined;
    this.problems.add('server', { message: String(message), detail, where });
  }

  fatal(message: unknown, ...rest: unknown[]): void {
    this.error(message, ...rest);
  }
}
