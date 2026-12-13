import { permissionDenied } from '../errors';

/**
 * An explicit authorization context carried by every service contract that
 * reads memory or documents.
 *
 * Stage 1 has a single principal (the local owner). Full grants (per-worker
 * read/process/disclose/act) arrive in Stage 2; until then only the owner
 * principal is authorized, and model adapters are never given unrestricted
 * document search — there is no adapter-facing search surface in Stage 1.
 */
export type Principal = 'owner' | 'worker';

export interface AuthorizationContext {
  readonly principal: Principal;
  readonly purpose: string;
}

export function ownerContext(purpose: string): AuthorizationContext {
  return { principal: 'owner', purpose };
}

export function requireOwner(ctx: AuthorizationContext): void {
  if (ctx.principal !== 'owner') {
    throw permissionDenied('only the owner principal is authorized in Stage 1');
  }
}
