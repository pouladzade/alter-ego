import type { Request } from 'express';
import type { GranteeKind } from '@alter-ego/shared';
import { permissionDenied } from '../errors';

/**
 * An explicit authorization context carried by every service contract that
 * reads memory, documents, or dispatches effects.
 *
 * Stage 2 replaces the Stage 1 `ownerContext()` constant with a context derived
 * from the authenticated request: the owner principal is established by a
 * validated session cookie, never by a hardcoded value or a caller-supplied
 * principal.
 */
export type Principal = 'owner' | 'worker';

export interface Grantee {
  readonly kind: GranteeKind;
  readonly id: string;
}

export interface AuthorizationContext {
  readonly principal: Principal;
  readonly purpose: string;
  readonly grantee: Grantee;
}

/** Request augmentation populated by the owner session guard. */
export interface AuthenticatedRequest extends Request {
  ownerSession?: { sessionId: string; csrfTokenHash: string };
}

/**
 * Builds the owner authorization context from a request the session guard has
 * already authenticated. Throws if the guard did not run (defense in depth):
 * no caller can mint an owner context without a validated session.
 */
export function ownerContextFor(
  request: AuthenticatedRequest,
  purpose: string,
): AuthorizationContext {
  if (!request.ownerSession) {
    throw permissionDenied('unauthenticated request');
  }
  return { principal: 'owner', purpose, grantee: { kind: 'owner', id: 'owner' } };
}

/**
 * The owner's authority for an order they gave earlier and that is due now. A
 * schedule can only be written with a context from `ownerContextFor`, so the
 * owner did decide this, in a session, before. Only `SchedulesService` uses it.
 */
export function standingOrderContext(scheduleId: string): AuthorizationContext {
  return {
    principal: 'owner',
    purpose: `schedule.run:${scheduleId}`,
    grantee: { kind: 'owner', id: 'owner' },
  };
}

/** Builds a worker context from an explicit grantee identity (used by services). */
export function workerContext(grantee: Grantee, purpose: string): AuthorizationContext {
  return { principal: 'worker', purpose, grantee };
}

export function requireOwner(ctx: AuthorizationContext): void {
  if (ctx.principal !== 'owner') {
    throw permissionDenied('only the owner principal may perform this operation');
  }
}
