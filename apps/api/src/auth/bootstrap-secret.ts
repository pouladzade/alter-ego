import { Inject, Injectable, SetMetadata } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ensureDataDirPermissions,
  OwnerCredentialRepository,
  resolveDataDir,
} from '@alter-ego/storage';
import { randomToken, sha256Hex } from './password';

/** Header the deliberate local CLI setup path sends instead of an `Origin`. */
export const BOOTSTRAP_TOKEN_HEADER = 'x-bootstrap-token';

/** Name of the one-time secret file, created with owner-only (0600) permissions. */
export const BOOTSTRAP_SECRET_FILE_NAME = 'bootstrap-secret';

/** Metadata key marking a handler that may fall back to the bootstrap secret. */
export const IS_BOOTSTRAP_SECRET_KEY = 'isBootstrapSecretAllowed';

/** Marks a public unsafe handler as reachable via the CLI bootstrap secret. */
export function AllowBootstrapSecret(): MethodDecorator {
  return SetMetadata(IS_BOOTSTRAP_SECRET_KEY, true);
}

/**
 * Owns the one-time first-launch bootstrap secret. On startup the secret is
 * loaded from, or freshly written to, a 0600 file in the (0700) data
 * directory. It is only used by the deliberate local CLI setup path — a
 * cross-site browser request cannot read the file or set the header — and is
 * invalidated once setup succeeds.
 */
@Injectable()
export class BootstrapSecretService {
  private secret: string;
  private readonly freshlyCreated: boolean;
  readonly filePath: string;

  constructor(@Inject(OwnerCredentialRepository) credentials: OwnerCredentialRepository) {
    const dir = resolveDataDir();
    ensureDataDirPermissions(dir);
    this.filePath = join(dir, BOOTSTRAP_SECRET_FILE_NAME);
    this.freshlyCreated = false;
    this.secret = '';

    // The secret only exists before the owner credential is established. Once
    // setup has completed (or a credential already exists), no secret is
    // generated and the file is removed, so restarts never re-print a secret.
    if (credentials.get() !== null) {
      rmSync(this.filePath, { force: true });
      return;
    }

    const existing = existsSync(this.filePath) ? readFileSync(this.filePath, 'utf8').trim() : '';
    if (existing.length > 0) {
      this.secret = existing;
    } else {
      this.secret = randomToken(32);
      writeFileSync(this.filePath, this.secret, { mode: 0o600 });
      this.freshlyCreated = true;
    }
    chmodSync(this.filePath, 0o600);
  }

  /** The secret to surface on the console, only when it was created this run. */
  get secretForConsole(): string {
    return this.freshlyCreated ? this.secret : '';
  }

  /** Constant-time comparison of a caller-supplied token against the secret. */
  verify(token: unknown): boolean {
    if (typeof token !== 'string' || token.length === 0 || this.secret.length === 0) {
      return false;
    }
    const expected = Buffer.from(sha256Hex(this.secret), 'hex');
    const actual = Buffer.from(sha256Hex(token), 'hex');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  /** Invalidates the one-time secret after a successful first-launch setup. */
  consume(): void {
    this.secret = '';
    try {
      rmSync(this.filePath, { force: true });
    } catch {
      // Best-effort: the in-memory secret is already invalidated.
    }
  }
}
