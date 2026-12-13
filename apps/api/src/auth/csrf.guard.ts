import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { permissionDenied } from '../errors';
import { sha256Hex } from './password';
import { IS_PUBLIC_KEY } from './public.decorator';
import type { AuthenticatedRequest } from '../authorization/authorization-context';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', '::ffff:127.0.0.1']);

function hostFrom(value: string): string {
  const cleaned = value.trim();
  const withoutScheme = cleaned.replace(/^https?:\/\//i, '');
  return withoutScheme.split('/')[0]?.split(':')[0] ?? '';
}

/**
 * CSRF and origin protection for state-changing requests. A session-bound CSRF
 * token must be supplied in the `X-CSRF-Token` header and match the hash stored
 * on the session; any cross-origin (non-loopback) `Origin` on an unsafe method
 * is rejected. This runs after the session guard, so `ownerSession` is present.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const method = request.method.toUpperCase();
    if (!UNSAFE_METHODS.has(method)) {
      return true;
    }

    const origin = request.headers.origin;
    if (typeof origin === 'string' && origin.length > 0) {
      const host = hostFrom(origin);
      if (!LOOPBACK_HOSTS.has(host)) {
        throw permissionDenied('cross-origin request rejected');
      }
    }

    const session = (request as AuthenticatedRequest).ownerSession;
    if (!session) {
      throw permissionDenied('unauthenticated request');
    }
    const supplied = request.headers['x-csrf-token'];
    if (typeof supplied !== 'string' || supplied.length === 0) {
      throw permissionDenied('missing CSRF token');
    }
    const suppliedHash = sha256Hex(supplied);
    const expected = Buffer.from(session.csrfTokenHash, 'hex');
    const actual = Buffer.from(suppliedHash, 'hex');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      throw permissionDenied('invalid CSRF token');
    }
    return true;
  }
}
