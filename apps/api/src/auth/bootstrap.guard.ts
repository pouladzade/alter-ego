import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { permissionDenied } from '../errors';
import { IS_PUBLIC_KEY } from './public.decorator';
import {
  BOOTSTRAP_TOKEN_HEADER,
  BootstrapSecretService,
  IS_BOOTSTRAP_SECRET_KEY,
} from './bootstrap-secret';
import { isExpectedLoopbackHost, isSameOriginLoopback, parseOrigin } from './origin';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * First-launch bootstrap protection for public state-changing routes (setup and
 * sign-in). These routes previously accepted any local request, so a malicious
 * external website could submit a cross-site form to loopback and claim a fresh
 * installation. This guard requires, on every public unsafe method:
 *
 * 1. a loopback `Host` header on the effective (bound) port — blocks DNS
 *    rebinding and Host spoofing, ignoring forwarded headers;
 * 2. a JSON content type — blocks text/plain and urlencoded form submissions;
 * 3. a same-origin `Origin` (loopback, `http`, effective port) — blocks
 *    cross-origin browser requests.
 *
 * The only exception is the deliberate local CLI setup path, which sends a
 * one-time bootstrap secret (from a 0600 local file or the console) in place of
 * an `Origin`. A browser cannot set that header or read the file.
 */
@Injectable()
export class BootstrapGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly bootstrapSecret: BootstrapSecretService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    if (!UNSAFE_METHODS.has(request.method.toUpperCase())) {
      return true;
    }

    const effectivePort = String(request.socket.localPort ?? process.env.PORT ?? 3000);

    const hostHeader = request.headers.host;
    if (!hostHeader || !isExpectedLoopbackHost(hostHeader, effectivePort)) {
      throw permissionDenied('unexpected Host header');
    }

    const contentType = request.headers['content-type'];
    if (
      typeof contentType !== 'string' ||
      !contentType.toLowerCase().startsWith('application/json')
    ) {
      throw permissionDenied('Content-Type must be application/json');
    }

    const origin = parseOrigin(request.headers.origin);
    if (origin && isSameOriginLoopback(origin, effectivePort)) {
      return true;
    }

    const allowsBootstrapSecret = this.reflector.getAllAndOverride<boolean>(
      IS_BOOTSTRAP_SECRET_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (
      allowsBootstrapSecret &&
      this.bootstrapSecret.verify(request.headers[BOOTSTRAP_TOKEN_HEADER])
    ) {
      return true;
    }

    throw permissionDenied('same-origin Origin required for public state-changing request');
  }
}
