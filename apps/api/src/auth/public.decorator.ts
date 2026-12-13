import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marks a handler (or controller) as reachable without an authenticated owner
 * session. Only minimal, non-sensitive surfaces — health and the auth
 * setup/sign-in/status endpoints — are public. Everything else requires a
 * validated session cookie.
 */
export function Public(): MethodDecorator & ClassDecorator {
  return SetMetadata(IS_PUBLIC_KEY, true);
}
