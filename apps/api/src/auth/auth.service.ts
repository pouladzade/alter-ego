import { Injectable, Inject } from '@nestjs/common';
import type { AuthSession, AuthStatus, SetupInput, SignInInput } from '@alter-ego/shared';
import { OwnerCredentialRepository, OwnerSessionRepository } from '@alter-ego/storage';
import type { Response } from 'express';
import { AppException } from '../errors';
import { SecretsService } from '../secrets/secrets.service';
import { BootstrapSecretService } from './bootstrap-secret';
import { csrfTokenOf, hashPassphrase, randomToken, sha256Hex, verifyPassphrase } from './password';
import {
  SESSION_TTL_MS,
  STAY_TTL_MS,
  clearSessionCookie,
  parseCookies,
  serializeSessionCookie,
  SESSION_COOKIE,
} from './session';

/**
 * Local owner authentication. First launch requires setting a passphrase
 * (onboarding secret) before any other route is reachable, so an unauthenticated
 * local or remote caller cannot take over a fresh installation. Sessions are
 * validated against hashed tokens in the database — never a request header or
 * caller-supplied principal.
 */
@Injectable()
export class AuthService {
  constructor(
    @Inject(OwnerCredentialRepository) private readonly credentials: OwnerCredentialRepository,
    @Inject(OwnerSessionRepository) private readonly sessions: OwnerSessionRepository,
    private readonly bootstrapSecret: BootstrapSecretService,
    private readonly secrets: SecretsService,
  ) {}

  /** Public status: whether setup is complete and whether this request is authenticated. */
  status(cookieHeader: string | undefined): AuthStatus {
    return {
      configured: this.credentials.get() !== null,
      authenticated: this.isAuthenticated(cookieHeader),
    };
  }

  /** True when the request carries a valid, non-revoked, non-expired session cookie. */
  isAuthenticated(cookieHeader: string | undefined): boolean {
    const token = parseCookies(cookieHeader)[SESSION_COOKIE];
    if (!token) {
      return false;
    }
    const session = this.sessions.findByTokenHash(sha256Hex(token));
    if (!session || session.revokedAt !== null) {
      return false;
    }
    return session.expiresAt > new Date().toISOString();
  }

  /** True when no credential exists yet (first-launch setup is allowed). */
  isConfigured(): boolean {
    return this.credentials.get() !== null;
  }

  /** Creates the owner credential and an initial authenticated session. */
  setup({ passphrase, stay }: SetupInput, res: Response): AuthSession {
    if (passphrase.length < 8) {
      throw new AppException('VALIDATION', 'passphrase must be at least 8 characters', 400);
    }
    const { hash, salt } = hashPassphrase(passphrase);
    // Atomic create-if-absent: two racing setup requests cannot both succeed;
    // the loser observes a null credential and returns CONFLICT (no takeover).
    const created = this.credentials.createIfAbsent(hash, salt);
    if (!created) {
      throw new AppException('CONFLICT', 'owner setup already completed', 409);
    }
    // The one-time bootstrap secret is no longer needed once setup succeeds.
    this.bootstrapSecret.consume();
    return this.establishSession(res, stay);
  }

  signIn({ passphrase, stay }: SignInInput, res: Response): AuthSession {
    const credential = this.credentials.get();
    if (!credential) {
      throw new AppException('CONFLICT', 'owner setup has not been completed', 409);
    }
    if (!verifyPassphrase(passphrase, credential.salt, credential.credentialHash)) {
      throw new AppException('AUTH_FAILURE', 'invalid passphrase', 401);
    }
    // A successful sign-in also opens the vault with the verified passphrase,
    // but only in the background: a locked or missing vault must never slow or
    // fail the sign-in itself.
    this.secrets.unlockAtSignIn(passphrase);
    return this.establishSession(res, stay);
  }

  /** Revokes the session identified by the request's cookie and clears it. */
  signOut(sessionId: string | null, res: Response): void {
    if (sessionId) {
      this.sessions.revoke(sessionId);
    }
    this.secrets.lockAtSignOut();
    res.setHeader('Set-Cookie', clearSessionCookie());
  }

  /** The CSRF token of an existing session, for a window that was opened or loaded again. */
  csrfToken(sessionId: string, cookieHeader: string | undefined, res: Response): string {
    const token = parseCookies(cookieHeader)[SESSION_COOKIE] ?? '';
    this.renewIfStaying(token, res);
    const csrf = csrfTokenOf(token);
    // Sessions from before this rule still have a token of their own.
    this.sessions.updateCsrfTokenHash(sessionId, sha256Hex(csrf));
    return csrf;
  }

  private renewIfStaying(token: string, res: Response): void {
    const session = this.sessions.findByTokenHash(sha256Hex(token));
    if (!session) return;
    const given = Date.parse(session.expiresAt) - Date.parse(session.createdAt);
    // The end is worked out a moment before the row is written.
    if (given <= SESSION_TTL_MS * 2) return;
    this.sessions.extend(session.id, new Date(Date.now() + STAY_TTL_MS).toISOString());
    res.setHeader('Set-Cookie', serializeSessionCookie(token, STAY_TTL_MS / 1000));
  }

  private establishSession(res: Response, stay = false): AuthSession {
    const lasts = stay ? STAY_TTL_MS : SESSION_TTL_MS;
    const token = randomToken();
    const csrf = csrfTokenOf(token);
    const tokenHash = sha256Hex(token);
    const csrfHash = sha256Hex(csrf);
    const expiresAt = new Date(Date.now() + lasts).toISOString();
    this.sessions.create(tokenHash, csrfHash, expiresAt);
    this.sessions.deleteExpired(new Date().toISOString());
    res.setHeader('Set-Cookie', serializeSessionCookie(token, lasts / 1000));
    return { configured: true, authenticated: true, csrfToken: csrf };
  }
}
