import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { BootstrapSecretService } from './bootstrap-secret';
import { SecretsModule } from '../secrets/secrets.module';

@Module({
  imports: [SecretsModule],
  controllers: [AuthController],
  providers: [AuthService, BootstrapSecretService],
  exports: [AuthService, BootstrapSecretService],
})
export class AuthModule {}
