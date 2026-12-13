import { CanActivate, ExecutionContext, Injectable, Inject } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { OwnerSessionRepository } from '@alter-ego/storage';
import { authFailure } from '../errors';
import { sha256Hex } from './password';
import { parseCookies, SESSION_COOKIE } from './session';
import { IS_PUBLIC_KEY } from './public.decorator';
import type { AuthenticatedRequest } from '../authorization/authorization-context';

/**
 * Authenticates every non-public request against a hashed, non-expired,
 * non-revoked session cookie. The owner principal is established here — never
 * from a request header or a caller-supplied identity — and attached to the
 * request for downstream services.
 */
@Injectable()
export class OwnerSessionGuard implements CanActivate {
  constructor(
    @Inject(OwnerSessionRepository) private readonly sessions: OwnerSessionRepository,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const cookies = parseCookies(request.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (!token) {
      throw authFailure('authentication required');
    }
    const session = this.sessions.findByTokenHash(sha256Hex(token));
    if (!session) {
      throw authFailure('invalid or expired session');
    }
    if (session.revokedAt !== null) {
      throw authFailure('session revoked');
    }
    if (session.expiresAt <= new Date().toISOString()) {
      throw authFailure('session expired');
    }
    (request as AuthenticatedRequest).ownerSession = {
      sessionId: session.id,
      csrfTokenHash: session.csrfTokenHash,
    };
    return true;
  }
}
