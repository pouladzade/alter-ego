import { Global, Inject, Module } from '@nestjs/common';
import type { MiddlewareConsumer, NestModule, OnApplicationShutdown } from '@nestjs/common';
import { resolveDataDir } from '@alter-ego/storage';
import { LogsController } from './logs.controller';
import { LogsService } from './logs.service';
import { RequestLog } from './request-log';
import { SystemLog, defaultWindowLogDir } from './system-log';

/** The system log, for every part of the app. */
@Global()
@Module({
  controllers: [LogsController],
  providers: [
    LogsService,
    {
      provide: SystemLog,
      useFactory: (): SystemLog =>
        new SystemLog({ dataDir: resolveDataDir(), windowDir: defaultWindowLogDir() }),
    },
    {
      provide: RequestLog,
      useFactory: (log: SystemLog) => new RequestLog(log),
      inject: [SystemLog],
    },
  ],
  exports: [SystemLog, LogsService],
})
export class LogsModule implements NestModule, OnApplicationShutdown {
  constructor(@Inject(RequestLog) private readonly requests: RequestLog) {}

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(this.requests.handle).forRoutes('*path');
  }

  onApplicationShutdown(): void {
    this.requests.flush();
  }
}
