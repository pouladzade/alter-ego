import { describe, it, expect } from 'vitest';
import {
  buildAuthorizationUrl,
  HttpTokenClient,
  OAUTH_REDIRECT_URI,
} from '../src/integrations/gmail-oauth';
import { generatePkcePair, isValidCodeVerifier, s256Challenge } from '../src/integrations/pkce';
import type { HttpResponse, HttpTransport } from '../src/integrations/transport';

/** A fake OAuth token endpoint that enforces PKCE S256 like Google does. */
function fakeTokenEndpoint(opts: {
  expectedChallenge: string;
  expectClientSecret: string | null;
}): {
  transport: HttpTransport;
  requests: Array<Record<string, string>>;
} {
  const requests: Array<Record<string, string>> = [];
  const transport: HttpTransport = {
    request(input): Promise<HttpResponse> {
      const body = new URLSearchParams(input.body ?? '');
      const fields: Record<string, string> = {};
      for (const [k, v] of body.entries()) {
        fields[k] = v;
      }
      requests.push(fields);
      const verifier = fields.code_verifier ?? '';
      if (!isValidCodeVerifier(verifier)) {
        return Promise.resolve({ status: 400, body: JSON.stringify({ error: 'invalid_request' }) });
      }
      if (s256Challenge(verifier) !== opts.expectedChallenge) {
        return Promise.resolve({ status: 400, body: JSON.stringify({ error: 'invalid_grant' }) });
      }
      if (opts.expectClientSecret !== null && fields.client_secret !== opts.expectClientSecret) {
        return Promise.resolve({ status: 401, body: JSON.stringify({ error: 'invalid_client' }) });
      }
      return Promise.resolve({
        status: 200,
        body: JSON.stringify({
          access_token: 'ya29.test',
          refresh_token: '1//test',
          expires_in: 3600,
          scope: 'gmail.readonly gmail.send',
        }),
      });
    },
  };
  return { transport, requests };
}

describe('PKCE helpers', () => {
  it('produces a verifier in the valid range and a matching S256 challenge', () => {
    const pair = generatePkcePair();
    expect(isValidCodeVerifier(pair.verifier)).toBe(true);
    expect(pair.challenge).toBe(s256Challenge(pair.verifier));
    expect(pair.challenge).not.toContain(pair.verifier);
  });

  it('rejects out-of-range or malformed verifiers', () => {
    expect(isValidCodeVerifier('abc')).toBe(false);
    expect(isValidCodeVerifier('a'.repeat(129))).toBe(false);
    expect(isValidCodeVerifier('a b'.padEnd(43, 'c'))).toBe(false);
  });
});

describe('buildAuthorizationUrl', () => {
  it('advertises S256 and never embeds the verifier', () => {
    const pair = generatePkcePair();
    const url = buildAuthorizationUrl({
      clientId: 'client-id',
      redirectUri: OAUTH_REDIRECT_URI,
      scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
      state: 'state-123',
      codeChallenge: pair.challenge,
    });
    const parsed = new URL(url);
    expect(parsed.searchParams.get('code_challenge')).toBe(pair.challenge);
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('state')).toBe('state-123');
    expect(url).not.toContain(pair.verifier);
  });
});

describe('HttpTokenClient (fake token endpoint)', () => {
  it('exchanges a code with a correct verifier and succeeds', async () => {
    const pair = generatePkcePair();
    const { transport, requests } = fakeTokenEndpoint({
      expectedChallenge: pair.challenge,
      expectClientSecret: null,
    });
    const client = new HttpTokenClient(transport, 'client-id', OAUTH_REDIRECT_URI);
    const tokens = await client.exchangeCode({
      code: 'auth-code',
      redirectUri: OAUTH_REDIRECT_URI,
      codeVerifier: pair.verifier,
    });
    expect(tokens.accessToken).toBe('ya29.test');
    expect(requests[0]?.code_verifier).toBe(pair.verifier);
  });

  it('rejects a wrong verifier at the fake token endpoint', async () => {
    const pair = generatePkcePair();
    const { transport } = fakeTokenEndpoint({
      expectedChallenge: pair.challenge,
      expectClientSecret: null,
    });
    const client = new HttpTokenClient(transport, 'client-id', OAUTH_REDIRECT_URI);
    // The verifier does not match the challenge, so the endpoint returns 400.
    await expect(
      client.exchangeCode({
        code: 'auth-code',
        redirectUri: OAUTH_REDIRECT_URI,
        codeVerifier: 'a'.repeat(64),
      }),
    ).rejects.toThrow(/oauth token endpoint returned 400/);
  });

  it('includes an optional desktop client secret when provided', async () => {
    const pair = generatePkcePair();
    const { transport, requests } = fakeTokenEndpoint({
      expectedChallenge: pair.challenge,
      expectClientSecret: 'client-secret',
    });
    const client = new HttpTokenClient(transport, 'client-id', OAUTH_REDIRECT_URI, 'client-secret');
    await client.exchangeCode({
      code: 'auth-code',
      redirectUri: OAUTH_REDIRECT_URI,
      codeVerifier: pair.verifier,
    });
    expect(requests[0]?.client_secret).toBe('client-secret');
  });
});
