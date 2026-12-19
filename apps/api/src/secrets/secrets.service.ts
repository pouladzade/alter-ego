import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  SecretEntry,
  SecretInput,
  SecretsSetupResult,
  SecretsStatus,
  SecretsView,
  SecretUpdate,
  SecretValue,
} from '@alter-ego/shared';
import {
  AuditRepository,
  KeyringError,
  OwnerCredentialRepository,
  SecretsRepository,
  WrongSecretError,
  createKeyring,
  createKeyringFile,
  keyringExists,
  newId,
  readKeyring,
  unlockVault,
} from '@alter-ego/storage';
import type { DatabaseConnection, KeyringSecret, ScryptOptions } from '@alter-ego/storage';
import type { VaultSecretRecord } from '@alter-ego/storage';
import { DATABASE, DATA_DIR } from '../storage/storage.module';
import { verifyPassphrase } from '../auth/password';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { conflict, locked, notFound, rateLimited, validation } from '../errors';
import { openValue, sealValue } from './sealing';

const MAX_WRONG_UNLOCKS = 5;
const LOCKOUT_MS = 30_000;

function toEntry(record: VaultSecretRecord): SecretEntry {
  return {
    id: record.id,
    name: record.name,
    site: record.site,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/**
 * Passwords and secrets: the only things the app encrypts. The vault key is
 * held only while the vault is open, and every route is owner-only. Names stay
 * readable; a value is sealed for its own row and opened only while open.
 */
@Injectable()
export class SecretsService {
  private readonly repo: SecretsRepository;
  private readonly logger = new Logger(SecretsService.name);
  private key: Buffer | null = null;
  private failedUnlocks: number[] = [];

  constructor(
    @Inject(DATABASE) db: DatabaseConnection,
    @Inject(DATA_DIR) private readonly dataDir: string,
    @Inject(OwnerCredentialRepository) private readonly credentials: OwnerCredentialRepository,
    @Inject(AuditRepository) private readonly auditLog: AuditRepository,
    private readonly scryptOptions?: ScryptOptions,
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.repo = new SecretsRepository(db);
  }

  /** Whether the vault exists and whether its key is open in this running app. */
  status(): SecretsStatus {
    return { setUp: keyringExists(this.dataDir), open: this.key !== null };
  }

  /** GET /api/secrets: names only, works while locked. */
  view(ctx: AuthorizationContext): SecretsView {
    requireOwner(ctx);
    return { status: this.status(), entries: this.repo.list().map(toEntry) };
  }

  /**
   * First setup: the owner's sign-in passphrase wraps a fresh vault key, and a
   * recovery code is returned once. A second setup is refused, never replacing
   * the wrapped key.
   */
  async setup(ctx: AuthorizationContext, passphrase: string): Promise<SecretsSetupResult> {
    requireOwner(ctx);
    if (keyringExists(this.dataDir)) {
      throw conflict('a vault already exists');
    }
    const credential = this.credentials.get();
    if (!credential) {
      throw conflict('owner setup has not been completed');
    }
    if (!verifyPassphrase(passphrase, credential.salt, credential.credentialHash)) {
      throw validation('This is not your sign-in passphrase.');
    }
    const { keyring, recoveryCode, key } = await createKeyring(passphrase, this.scryptOptions);
    createKeyringFile(this.dataDir, keyring);
    this.key = key;
    this.failedUnlocks = [];
    this.audit('secrets.setup', 'allow', null, null, 'vault');
    return { recoveryCode, status: this.status() };
  }

  /** Unlocks with the sign-in passphrase or the recovery code; returns status. */
  async unlock(ctx: AuthorizationContext, secret: KeyringSecret): Promise<SecretsStatus> {
    requireOwner(ctx);
    if (this.key !== null) {
      return this.status();
    }
    if (!keyringExists(this.dataDir)) {
      throw conflict('vault is not set up');
    }
    try {
      await this.openWith(secret);
    } catch (err) {
      if (err instanceof WrongSecretError) {
        this.audit('secrets.unlock.failed', 'deny', null, null, 'vault');
        throw validation('Wrong passphrase or recovery code.');
      }
      if (err instanceof KeyringError) {
        throw validation(err.message);
      }
      throw err;
    }
    this.audit('secrets.unlock', 'allow', null, null, 'vault');
    // Opening it on its page is how the owner answers an alarm.
    rmSync(this.alarmFile, { force: true });
    return this.status();
  }

  /** Set by an alarm; while it exists, signing in does not open the vault. */
  private get alarmFile(): string {
    return join(this.dataDir, 'vault-alarm');
  }

  /** Locks and returns the status. */
  lock(ctx: AuthorizationContext): SecretsStatus {
    requireOwner(ctx);
    this.lockInternal();
    this.audit('secrets.lock', 'allow', null, null, 'vault');
    return this.status();
  }

  /** Creates a secret and returns its entry (no values). */
  create(ctx: AuthorizationContext, input: SecretInput): SecretEntry {
    requireOwner(ctx);
    const key = this.requireOpen();
    const id = newId();
    const value: SecretValue = {
      username: input.username ?? null,
      secret: input.secret,
      note: input.note ?? null,
    };
    const sealed = sealValue(key, id, value);
    const record = this.repo.create({
      id,
      name: input.name,
      site: input.site ?? null,
      nonce: sealed.nonce,
      ciphertext: sealed.ciphertext,
    });
    this.audit('secrets.create', 'allow', record.id, record.name);
    return toEntry(record);
  }

  /** Updates a secret; a missing or empty `secret` keeps the stored one. */
  update(ctx: AuthorizationContext, id: string, input: SecretUpdate): SecretEntry {
    requireOwner(ctx);
    const key = this.requireOpen();
    const record = this.repo.get(id);
    if (!record) {
      throw notFound('secret', id);
    }
    const current = openValue(key, id, record.nonce, record.ciphertext);
    if (!current) {
      throw validation('This secret could not be opened.');
    }
    const secret =
      input.secret === undefined || input.secret === '' ? current.secret : input.secret;
    const value: SecretValue = {
      username: input.username !== undefined ? input.username : current.username,
      secret,
      note: input.note !== undefined ? input.note : current.note,
    };
    const sealed = sealValue(key, id, value);
    const updated = this.repo.update(id, {
      name: input.name,
      site: input.site ?? null,
      nonce: sealed.nonce,
      ciphertext: sealed.ciphertext,
    });
    if (!updated) {
      throw notFound('secret', id);
    }
    this.audit('secrets.update', 'allow', updated.id, updated.name);
    return toEntry(updated);
  }

  /** Deletes a secret. Works while locked. */
  delete(ctx: AuthorizationContext, id: string): void {
    requireOwner(ctx);
    const record = this.repo.get(id);
    if (!record) {
      throw notFound('secret', id);
    }
    this.repo.delete(id);
    this.audit('secrets.delete', 'allow', record.id, record.name);
  }

  /** Reveals the sealed part, only while the vault is open. */
  reveal(ctx: AuthorizationContext, id: string): SecretValue {
    requireOwner(ctx);
    const key = this.requireOpen();
    const record = this.repo.get(id);
    if (!record) {
      throw notFound('secret', id);
    }
    const value = openValue(key, id, record.nonce, record.ciphertext);
    if (!value) {
      throw validation('This secret could not be opened.');
    }
    this.audit('secrets.reveal', 'allow', record.id, record.name);
    return value;
  }

  /* -------------------------------------------------------------------- */
  /* For the browser agent: a saved login is filled in on its own site.    */
  /* tasks/22. No owner context: the runner acts for the owner's own task. */
  /* -------------------------------------------------------------------- */

  /** Every entry that has a site: names and sites only, readable while locked. */
  logins(): { name: string; site: string }[] {
    return this.repo
      .list()
      .flatMap((record) => (record.site ? [{ name: record.name, site: record.site }] : []));
  }

  isOpen(): boolean {
    return this.key !== null;
  }

  /**
   * The password or user name of the one entry with this name (compared case-insensitively),
   * for the browser to type. Null while locked, when there is no single such entry, or when the
   * part is empty. The fill itself is audited by `recordFill`.
   */
  valueForFill(name: string, part: 'secret' | 'username'): string | null {
    if (this.key === null) {
      return null;
    }
    const wanted = name.trim().toLowerCase();
    const found = this.repo.list().filter((r) => r.name.trim().toLowerCase() === wanted);
    const record = found.length === 1 ? found[0] : undefined;
    if (!record) {
      return null;
    }
    const value = openValue(this.key, record.id, record.nonce, record.ciphertext);
    const out = part === 'username' ? value?.username : value?.secret;
    return out ? out : null;
  }

  /** One audit row per fill, allowed or refused, with where and for which task; never a value. */
  recordFill(fill: {
    name: string;
    host: string;
    taskId: string;
    allowed: boolean;
    reason: string;
  }): void {
    const wanted = fill.name.trim().toLowerCase();
    const record = this.repo.list().find((r) => r.name.trim().toLowerCase() === wanted);
    const where = `${fill.name} on ${fill.host || 'no page'} for task ${fill.taskId}`;
    this.auditLog.record({
      actor: 'agent',
      action: 'secrets.fill',
      decision: fill.allowed ? 'allow' : 'deny',
      targetType: 'vault_secret',
      targetId: record?.id ?? null,
      reason: fill.allowed ? where : `${where}: ${fill.reason}`.slice(0, 500),
    });
  }

  /**
   * Sign-in opens the vault in the background: the passphrase was already
   * verified by authentication, so this must never slow or fail the sign-in.
   * A failure is logged once with no detail.
   */
  unlockAtSignIn(passphrase: string): void {
    if (!keyringExists(this.dataDir) || this.key !== null) {
      return;
    }
    if (existsSync(this.alarmFile)) {
      // After an alarm only the owner opens the vault, on its page, having seen why.
      this.logger.warn('the vault stays locked after an alarm until it is opened on its page');
      return;
    }
    void this.openWith({ passphrase }).catch(() => {
      this.logger.error('the vault did not open at sign-in');
    });
  }

  /**
   * A task's text matched a saved password: a guess, or a page that echoed one. The
   * vault locks, so no task gets a login again until the owner opens it.
   */
  lockForAlarm(taskId: string): void {
    this.lockInternal();
    writeFileSync(this.alarmFile, `${taskId}\n`, { mode: 0o600 });
    this.auditLog.record({
      actor: 'agent',
      action: 'secrets.lock',
      decision: 'allow',
      targetType: 'vault',
      targetId: null,
      reason: `Text of task ${taskId} matched a saved password.`,
    });
  }

  /** Signing out locks the vault. */
  lockAtSignOut(): void {
    this.lockInternal();
  }

  /** The unlock attempt itself: throttle, key derivation, and key storage. */
  private async openWith(secret: KeyringSecret): Promise<void> {
    const keyring = readKeyring(this.dataDir);
    const now = this.clock().getTime();
    this.failedUnlocks = this.failedUnlocks.filter((at) => now - at < LOCKOUT_MS);
    if (this.failedUnlocks.length >= MAX_WRONG_UNLOCKS) {
      throw rateLimited('Too many wrong tries; wait 30 seconds.');
    }
    let key: Buffer;
    try {
      key = await unlockVault(keyring, secret);
    } catch (err) {
      if (err instanceof WrongSecretError) {
        this.failedUnlocks.push(now);
      }
      throw err;
    }
    this.key = key;
    this.failedUnlocks = [];
  }

  private requireOpen(): Buffer {
    if (this.key === null) {
      throw locked();
    }
    return this.key;
  }

  private lockInternal(): void {
    if (this.key !== null) {
      this.key.fill(0);
      this.key = null;
    }
  }

  private audit(
    action: string,
    decision: 'allow' | 'deny',
    targetId: string | null,
    reason: string | null,
    targetType = 'vault_secret',
  ): void {
    this.auditLog.record({
      actor: 'owner',
      action,
      decision,
      targetType,
      targetId,
      reason,
    });
  }
}
