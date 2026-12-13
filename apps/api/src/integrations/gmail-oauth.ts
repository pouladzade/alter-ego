import type { HttpTransport } from './transport';

/** OAuth 2.0 token response (access + optional refresh token). */
export interface OAuthTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number | null;
  scope: string;
}

/**
 * Exchanges an authorization code for tokens and refreshes access tokens. The
 * real implementation posts to Google's OAuth endpoints; tests inject a fake.
 */
export interface TokenClient {
  exchangeCode(params: { code: string; redirectUri: string }): Promise<OAuthTokens>;
  refresh(params: { refreshToken: string }): Promise<OAuthTokens>;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';

/** Loopback redirect for the manual copy/paste desktop flow. */
export const OAUTH_REDIRECT_URI = 'http://127.0.0.1:3000/oauth2callback';

/**
 * Builds the authorization URL shown to the owner. `scope` is rendered
 * explicitly so consent displays exactly the requested access, and
 * `access_type=offline&prompt=consent` yields a refresh token.
 */
export function buildAuthorizationUrl(input: {
  clientId: string;
  redirectUri: string;
  scopes: readonly string[];
  state: string;
}): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: input.scopes.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    state: input.state,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

/** Real OAuth token client over the injectable HTTP transport. */
export class HttpTokenClient implements TokenClient {
  constructor(
    private readonly transport: HttpTransport,
    private readonly clientId: string,
    private readonly redirectUri: string,
  ) {}

  async exchangeCode(params: { code: string; redirectUri: string }): Promise<OAuthTokens> {
    return this.post({
      code: params.code,
      client_id: this.clientId,
      redirect_uri: params.redirectUri,
      grant_type: 'authorization_code',
    });
  }

  async refresh(params: { refreshToken: string }): Promise<OAuthTokens> {
    return this.post({
      refresh_token: params.refreshToken,
      client_id: this.clientId,
      grant_type: 'refresh_token',
    });
  }

  private async post(form: Record<string, string>): Promise<OAuthTokens> {
    const body = new URLSearchParams(form).toString();
    const res = await this.transport.request({
      method: 'POST',
      url: TOKEN_URL,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`oauth token endpoint returned ${res.status}`);
    }
    const data = JSON.parse(res.body) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    if (!data.access_token) {
      throw new Error('oauth token response missing access_token');
    }
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? null,
      expiresInSeconds: data.expires_in ?? null,
      scope: data.scope ?? '',
    };
  }
}
