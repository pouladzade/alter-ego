import request from 'supertest';
import type { Server } from 'node:http';
import type { AuthSession } from '@alter-ego/shared';

export const TEST_PASSPHRASE = 'synthetic-owner-passphrase';

export interface AuthenticatedAgent {
  agent: ReturnType<typeof request.agent>;
  csrfToken: string;
}

/**
 * Completes first-launch setup against a fresh fixture database, sending a
 * same-origin `Origin` as the local UI does. Returns a supertest agent that
 * persists the session cookie plus the session-bound CSRF token.
 */
export async function setupOwner(server: Server, origin: string): Promise<AuthenticatedAgent> {
  const agent = request.agent(server);
  const res = await agent
    .post('/api/auth/setup')
    .set('Origin', origin)
    .send({ passphrase: TEST_PASSPHRASE });
  if (res.status !== 201) {
    throw new Error(`setup failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const session = res.body as AuthSession;
  return { agent, csrfToken: session.csrfToken };
}

/** Signs in an already-configured owner and returns an authenticated agent. */
export async function signInOwner(server: Server, origin: string): Promise<AuthenticatedAgent> {
  const agent = request.agent(server);
  const res = await agent
    .post('/api/auth/signin')
    .set('Origin', origin)
    .send({ passphrase: TEST_PASSPHRASE });
  if (res.status !== 201) {
    throw new Error(`sign-in failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const session = res.body as AuthSession;
  return { agent, csrfToken: session.csrfToken };
}
