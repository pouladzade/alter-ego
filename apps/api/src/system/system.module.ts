import { Module } from '@nestjs/common';
import { SystemService } from './system.service';

/** Read-only looks at this computer: the first level of the Linux expert. */
@Module({
  providers: [SystemService],
  exports: [SystemService],
})
export class SystemModule {}
