import { describe, it, expect, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Response } from 'express';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  OwnerCredentialRepository,
  OwnerSessionRepository,
  AuditRepository,
  createBackup,
  restoreBackup,
  keyringExists,
} from '@alter-ego/storage';
import type { DatabaseConnection, ScryptOptions } from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { SecretsService } from '../src/secrets/secrets.service';
import { AppException } from '../src/errors';
import { hashPassphrase } from '../src/auth/password';
import { AuthService } from '../src/auth/auth.service';
import type { BootstrapSecretService } from '../src/auth/bootstrap-secret';
import { SystemLog } from '../src/logs/system-log';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};
const PASS = 'correct horse battery staple';
const SMALL: ScryptOptions = { n: 1024, r: 8, p: 1 };

interface Fixture {
  dir: string;
  db: DatabaseConnection;
  credentials: OwnerCredentialRepository;
  audit: AuditRepository;
  sessions: OwnerSessionRepository;
  service: SecretsService;
  clock: { now: Date };
  advance: (ms: number) => void;
  cleanup: () => void;
}

function makeFixture(): Fixture {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-secrets-'));
  const db = openDatabase(join(dir, 'alter-ego.sqlite'));
  runMigrations(db, allMigrations);
  const credentials = new OwnerCredentialRepository(db);
  const audit = new AuditRepository(db);
  const sessions = new OwnerSessionRepository(db);
  const clock = { now: new Date('2026-12-18T10:00:00.000Z') };
  const { hash, salt } = hashPassphrase(PASS);
  credentials.create(hash, salt);
  const service = new SecretsService(db, dir, credentials, audit, SMALL, () => clock.now);
  return {
    dir,
    db,
    credentials,
    audit,
    sessions,
    service,
    clock,
    advance: (ms) => {
      clock.now = new Date(clock.now.getTime() + ms);
    },
    cleanup: () => {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function expectSyncError(
  thunk: () => unknown,
  code: string,
  message: string,
  status: number,
): void {
  try {
    thunk();
    expect.unreachable('expected an AppException');
  } catch (err) {
    expect(err).toBeInstanceOf(AppException);
    const e = err as AppException;
    expect(e.code).toBe(code);
    expect(e.message).toBe(message);
    expect(e.getStatus()).toBe(status);
  }
}

async function expectAsyncError(
  promise: Promise<unknown>,
  code: string,
  message: string,
  status: number,
): Promise<void> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppException);
  const e = err as AppException;
  expect(e.code).toBe(code);
  expect(e.message).toBe(message);
  expect(e.getStatus()).toBe(status);
}

describe('SecretsService setup and unlock', () => {
  it('refuses a wrong passphrase and a second setup, and the recovery code opens the vault', async () => {
    const f = makeFixture();
    try {
      expect(f.service.status()).toEqual({ setUp: false, open: false });

      await expectAsyncError(
        f.service.setup(OWNER, 'not the sign-in passphrase'),
        'VALIDATION',
        'This is not your sign-in passphrase.',
        400,
      );

      const { recoveryCode } = await f.service.setup(OWNER, PASS);
      expect(f.service.status()).toEqual({ setUp: true, open: true });

      await expectAsyncError(
        f.service.setup(OWNER, PASS),
        'CONFLICT',
        'a vault already exists',
        409,
      );

      f.service.lock(OWNER);
      expect(f.service.status().open).toBe(false);

      await f.service.unlock(OWNER, { recoveryCode });
      expect(f.service.status().open).toBe(true);
    } finally {
      f.cleanup();
    }
  });

  it('locks swim against repeated updates and throttles after five wrong tries', async () => {
    const f = makeFixture();
    try {
      await f.service.setup(OWNER, PASS);
      f.service.lock(OWNER);

      for (let i = 0; i < 5; i += 1) {
        await expectAsyncError(
          f.service.unlock(OWNER, { passphrase: 'wrong' }),
          'VALIDATION',
          'Wrong passphrase or recovery code.',
          400,
        );
      }

      await expectAsyncError(
        f.service.unlock(OWNER, { passphrase: PASS }),
        'RATE_LIMITED',
        'Too many wrong tries; wait 30 seconds.',
        429,
      );

      f.advance(30_001);
      await f.service.unlock(OWNER, { passphrase: PASS });
      expect(f.service.status().open).toBe(true);
    } finally {
      f.cleanup();
    }
  });

  it('reports a malformed recovery code with the keyring message, not a wrong try', async () => {
    const f = makeFixture();
    try {
      await f.service.setup(OWNER, PASS);
      f.service.lock(OWNER);
      await expectAsyncError(
        f.service.unlock(OWNER, { recoveryCode: 'not-a-code' }),
        'VALIDATION',
        'not a valid recovery code: it has 32 letters and digits',
        400,
      );
      // A malformed code does not count towards the wrong-try throttle.
      await f.service.unlock(OWNER, { passphrase: PASS });
      expect(f.service.status().open).toBe(true);
    } finally {
      f.cleanup();
    }
  });
});

describe('SecretsService entries', () => {
  it('creates, lists, reveals, updates (keeping and changing the secret) and deletes', async () => {
    const f = makeFixture();
    try {
      await f.service.setup(OWNER, PASS);

      const entry = f.service.create(OWNER, {
        name: 'Bank',
        site: 'https://bank.example',
        username: 'me@example.com',
        secret: 'hunter2-first',
        note: 'main account',
      });
      expect(entry).toMatchObject({ name: 'Bank', site: 'https://bank.example' });
      expect(entry).not.toHaveProperty('secret');
      expect(entry).not.toHaveProperty('ciphertext');

      expect(f.service.view(OWNER).entries.map((e) => e.name)).toEqual(['Bank']);
      expect(f.service.reveal(OWNER, entry.id)).toEqual({
        username: 'me@example.com',
        secret: 'hunter2-first',
        note: 'main account',
      });

      // Empty and missing secret both keep the stored one.
      f.service.update(OWNER, entry.id, { name: 'Bank', secret: '' });
      expect(f.service.reveal(OWNER, entry.id).secret).toBe('hunter2-first');
      f.service.update(OWNER, entry.id, { name: 'Bank', username: 'other@example.com' });
      expect(f.service.reveal(OWNER, entry.id).secret).toBe('hunter2-first');
      expect(f.service.reveal(OWNER, entry.id).username).toBe('other@example.com');

      f.service.update(OWNER, entry.id, { name: 'Bank', secret: 'hunter2-changed' });
      expect(f.service.reveal(OWNER, entry.id).secret).toBe('hunter2-changed');

      f.service.delete(OWNER, entry.id);
      expect(f.service.view(OWNER).entries).toEqual([]);
      expectSyncError(
        () => f.service.reveal(OWNER, entry.id),
        'NOT_FOUND',
        `secret not found: ${entry.id}`,
        404,
      );
    } finally {
      f.cleanup();
    }
  });

  it('while locked, list works but create, reveal and update give LOCKED', async () => {
    const f = makeFixture();
    try {
      await f.service.setup(OWNER, PASS);
      const entry = f.service.create(OWNER, { name: 'Wifi', secret: 'wifi-pass' });
      f.service.lock(OWNER);

      expect(f.service.view(OWNER).status.open).toBe(false);
      expect(f.service.view(OWNER).entries).toHaveLength(1);

      expectSyncError(
        () => f.service.create(OWNER, { name: 'More', secret: 'x' }),
        'LOCKED',
        'Open the vault first.',
        409,
      );
      expectSyncError(
        () => f.service.reveal(OWNER, entry.id),
        'LOCKED',
        'Open the vault first.',
        409,
      );
      expectSyncError(
        () => f.service.update(OWNER, entry.id, { name: 'Wifi' }),
        'LOCKED',
        'Open the vault first.',
        409,
      );

      // Delete works while locked.
      f.service.delete(OWNER, entry.id);
      expect(f.service.view(OWNER).entries).toEqual([]);
    } finally {
      f.cleanup();
    }
  });

  it('does not open a sealed value moved to another entry id', async () => {
    const f = makeFixture();
    try {
      await f.service.setup(OWNER, PASS);
      const a = f.service.create(OWNER, { name: 'A', secret: 'value-for-a' });
      const b = f.service.create(OWNER, { name: 'B', secret: 'value-for-b' });

      const moved = f.db
        .prepare('SELECT nonce, ciphertext FROM vault_secret WHERE id = ?')
        .get(a.id) as { nonce: string; ciphertext: string };
      f.db
        .prepare('UPDATE vault_secret SET nonce = ?, ciphertext = ? WHERE id = ?')
        .run(moved.nonce, moved.ciphertext, b.id);

      expectSyncError(
        () => f.service.reveal(OWNER, b.id),
        'VALIDATION',
        'This secret could not be opened.',
        400,
      );
      expect(f.service.reveal(OWNER, a.id).secret).toBe('value-for-a');
    } finally {
      f.cleanup();
    }
  });

  it('keeps a known value out of the database bytes, audit log and app log', async () => {
    const f = makeFixture();
    try {
      await f.service.setup(OWNER, PASS);
      const secret = 'TOPSECRET-SENTINEL-7a1c9f';
      const entry = f.service.create(OWNER, { name: 'Bank', secret });
      f.service.reveal(OWNER, entry.id);

      f.db.pragma('wal_checkpoint(TRUNCATE)');
      const dbBytes = readFileSync(join(f.dir, 'alter-ego.sqlite'), 'latin1');
      expect(dbBytes).not.toContain(secret);

      const auditText = JSON.stringify(f.audit.list());
      expect(auditText).not.toContain(secret);

      const log = new SystemLog({ dataDir: f.dir, windowDir: null });
      const marker = 'secrets test line written to the app log';
      log.info('server', 'test', marker);
      const logDir = join(f.dir, 'logs', 'system');
      const logText = existsSync(logDir)
        ? readdirSync(logDir)
            .map((name) => readFileSync(join(logDir, name), 'utf8'))
            .join('\n')
        : '';
      expect(logText).toContain(marker);
      expect(logText).not.toContain(secret);
    } finally {
      f.cleanup();
    }
  });
});

describe('sign-in and sign-out drive the vault', () => {
  it('sign-in opens the vault and sign-out locks it', async () => {
    const f = makeFixture();
    try {
      await f.service.setup(OWNER, PASS);
      f.service.lock(OWNER);
      expect(f.service.status().open).toBe(false);

      const bootstrap = { consume: () => undefined } as unknown as BootstrapSecretService;
      const auth = new AuthService(f.credentials, f.sessions, bootstrap, f.service);
      const res = { setHeader: () => undefined } as unknown as Response;

      auth.signIn({ passphrase: PASS, stay: false }, res);
      await vi.waitFor(() => {
        expect(f.service.status().open).toBe(true);
      });

      auth.signOut(null, res);
      expect(f.service.status().open).toBe(false);
    } finally {
      f.cleanup();
    }
  });

  it('after an alarm the vault stays locked at sign-in until the owner opens it on its page', async () => {
    const f = makeFixture();
    try {
      await f.service.setup(OWNER, PASS);
      f.service.lockForAlarm('task-1');
      expect(f.service.status().open).toBe(false);
      f.service.unlockAtSignIn(PASS);
      await new Promise((done) => setTimeout(done, 200));
      expect(f.service.status().open).toBe(false);
      await f.service.unlock(OWNER, { passphrase: PASS });
      expect(f.service.status().open).toBe(true);
      // Answered: the next sign-in opens it again.
      f.service.lock(OWNER);
      f.service.unlockAtSignIn(PASS);
      await vi.waitFor(() => {
        expect(f.service.status().open).toBe(true);
      });
      const rows = f.db.prepare("SELECT reason FROM audit_log WHERE action = 'secrets.lock'").all();
      expect(JSON.stringify(rows)).toContain('task-1');
    } finally {
      f.cleanup();
    }
  });
});

describe('backup restores the keyring', () => {
  it('a backup made after setup restores the keyring and the secret opens', async () => {
    const base = mkdtempSync(join(tmpdir(), 'alter-ego-secrets-backup-'));
    const dataDir = join(base, 'data');
    const outputDir = join(base, 'backup');
    const restoreDir = join(base, 'restore');
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });

    const secret = 'restored-secret-value';
    try {
      const db = openDatabase(join(dataDir, 'alter-ego.sqlite'));
      runMigrations(db, allMigrations);
      const credentials = new OwnerCredentialRepository(db);
      const audit = new AuditRepository(db);
      const { hash, salt } = hashPassphrase(PASS);
      credentials.create(hash, salt);
      const service = new SecretsService(db, dataDir, credentials, audit, SMALL);
      const setup = await service.setup(OWNER, PASS);
      const entry = service.create(OWNER, { name: 'Bank', secret });
      db.close();

      await createBackup({ dataDir, outputDir });
      restoreBackup({ backupDir: outputDir, dataDir: restoreDir });

      const restoredDb = openDatabase(join(restoreDir, 'alter-ego.sqlite'));
      runMigrations(restoredDb, allMigrations);
      const restored = new SecretsService(
        restoredDb,
        restoreDir,
        new OwnerCredentialRepository(restoredDb),
        new AuditRepository(restoredDb),
        SMALL,
      );
      expect(restored.status().setUp).toBe(true);
      expect(keyringExists(restoreDir)).toBe(true);

      await restored.unlock(OWNER, { recoveryCode: setup.recoveryCode });
      expect(restored.reveal(OWNER, entry.id).secret).toBe(secret);
      restoredDb.close();
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
