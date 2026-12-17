import { Controller, Get, Post, Req, Res, Body } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AuthSession, AuthStatus, CsrfToken } from '@alter-ego/shared';
import { signInInputSchema, setupInputSchema } from '@alter-ego/shared';
import { AppException } from '../errors';
import { Public } from './public.decorator';
import { AllowBootstrapSecret } from './bootstrap-secret';
import { AuthService } from './auth.service';
import type { AuthenticatedRequest } from '../authorization/authorization-context';

function parse<T>(
  schema: { safeParse: (input: unknown) => { success: boolean; data?: T } },
  body: unknown,
): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new AppException('VALIDATION', 'invalid request body', 400);
  }
  return result.data as T;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Get('status')
  status(@Req() req: Request): AuthStatus {
    return this.auth.status(req.headers.cookie);
  }

  @Public()
  @AllowBootstrapSecret()
  @Post('setup')
  setup(@Body() body: unknown, @Res({ passthrough: true }) res: Response): AuthSession {
    return this.auth.setup(parse(setupInputSchema, body), res);
  }

  @Public()
  @Post('signin')
  signIn(@Body() body: unknown, @Res({ passthrough: true }) res: Response): AuthSession {
    return this.auth.signIn(parse(signInInputSchema, body), res);
  }

  @Post('signout')
  signOut(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): {
    ok: boolean;
  } {
    this.auth.signOut(req.ownerSession?.sessionId ?? null, res);
    return { ok: true };
  }

  @Get('csrf')
  csrf(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response): CsrfToken {
    const sessionId = req.ownerSession?.sessionId;
    if (!sessionId) {
      throw new AppException('AUTH_FAILURE', 'unauthenticated request', 401);
    }
    return { csrfToken: this.auth.csrfToken(sessionId, req.headers.cookie, res) };
  }
}
