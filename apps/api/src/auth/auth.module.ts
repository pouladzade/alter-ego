import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { BootstrapSecretService } from './bootstrap-secret';

@Module({
  controllers: [AuthController],
  providers: [AuthService, BootstrapSecretService],
  exports: [AuthService, BootstrapSecretService],
})
export class AuthModule {}
