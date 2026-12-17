import type { ArgumentsHost, LoggerService } from '@nestjs/common';
import { Catch, HttpException, Inject } from '@nestjs/common';
import { BaseExceptionFilter, HttpAdapterHost } from '@nestjs/core';
import type { Request } from 'express';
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
      const { method, path } = host.switchToHttp().getRequest<Request>();
      this.problems.addError(error, `${method} ${path}`);
    }
    super.catch(error, host);
  }
}

/** Warnings and errors that parts of the app write through Nest's logger. */
export class ProblemLogger implements LoggerService {
  constructor(private readonly problems: ProblemLog) {}

  log(): void {}
  debug(): void {}
  verbose(): void {}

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
