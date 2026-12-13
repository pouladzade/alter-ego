import { existsSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';

/**
 * A cross-process lifecycle lock for a single alter-ego installation.
 *
 * The application holds this lock for its entire process lifetime and the
 * restore path refuses to overwrite state while the lock is held. The lock is
 * implemented as a dedicated SQLite file opened in *rollback journal* mode
 * (explicitly never WAL) with an IMMEDIATE transaction kept open for the
 * process lifetime. In rollback mode SQLite's RESERVED lock is a real POSIX
 * advisory (`fcntl`) lock on the lock file, so:
 *
 * - the lock is held even while the application is idle (unlike a transient
 *   `BEGIN EXCLUSIVE` on a WAL database, which can succeed while another
 *   connection is alive but idle);
 * - the operating system releases the lock automatically when the holding
 *   process exits, so a stale lock file left behind by a crash can never block
 *   a restore forever (no PID staleness, no manual cleanup required).
 *
 * We deliberately never rely on a PID file or a lockfile's mere existence:
 * the authority is the live advisory lock, not the file on disk.
 */

export const LIFECYCLE_LOCK_FILE_NAME = '.alter-ego.lock';

export interface LifecycleLock {
  readonly path: string;
  release(): void;
}

/** The canonical lock-file path for an installation's state directory. */
export function lifecycleLockPath(dataDir: string): string {
  return join(dataDir, LIFECYCLE_LOCK_FILE_NAME);
}

function isBusyError(err: unknown): boolean {
  if (err instanceof Error) {
    const code = (err as { code?: string }).code;
    if (code === 'SQLITE_BUSY' || code === 'SQLITE_LOCKED') {
      return true;
    }
    if (/database is locked|SQLITE_BUSY/i.test(err.message)) {
      return true;
    }
  }
  return false;
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Opens the lock file as a rollback-journal SQLite database with a zero busy
 * timeout so lock contention fails immediately instead of waiting.
 */
function openLockDatabase(path: string): Database.Database {
  const db = new Database(path);
  // Rollback journal mode is the whole point: an IMMEDIATE transaction then
  // holds a real advisory lock. WAL mode would let a second IMMEDIATE/EXCLUSIVE
  // transaction slip past while the holder is idle, which is the bug this
  // module exists to prevent.
  db.pragma('journal_mode = DELETE');
  db.pragma('busy_timeout = 0');
  return db;
}

/**
 * Acquires and holds the lifecycle lock for the current process. Returns a
 * handle whose `release()` must be called on shutdown. Fails if another
 * process already holds the lock (two application processes must not run
 * against the same state directory).
 */
export function acquireLifecycleLock(dataDir: string): LifecycleLock {
  const path = lifecycleLockPath(dataDir);
  let db: Database.Database;
  try {
    db = openLockDatabase(path);
  } catch (err) {
    throw new Error(`cannot open lifecycle lock file at ${path}: ${message(err)}`, { cause: err });
  }
  try {
    db.prepare('BEGIN IMMEDIATE').run();
  } catch (err) {
    db.close();
    if (isBusyError(err)) {
      throw new Error(
        `another alter-ego process already holds the lifecycle lock at ${path}; only one application process may run per data directory`,
        { cause: err },
      );
    }
    throw new Error(`cannot acquire lifecycle lock at ${path}: ${message(err)}`, { cause: err });
  }
  let released = false;
  return {
    path,
    release(): void {
      if (released) {
        return;
      }
      released = true;
      try {
        db.prepare('ROLLBACK').run();
      } catch {
        // The connection may already be gone; the OS lock is released with it.
      }
      try {
        db.close();
      } catch {
        // Ignore; nothing further to release.
      }
    },
  };
}

/**
 * Rejects a restore when another process holds the installation's lifecycle
 * lock. It fails closed: if the lock file cannot be opened or its lock state
 * cannot be determined, the restore is refused rather than risking an overwrite
 * of an actively used database. A lock file whose holder has already exited
 * (a stale file) does not block the restore, because the OS released the
 * advisory lock the moment that process died.
 */
export function assertNoActiveProcess(dataDir: string): void {
  const path = lifecycleLockPath(dataDir);
  // No state directory means no process can possibly hold a lock there.
  if (!existsSync(dataDir)) {
    return;
  }

  let db: Database.Database;
  try {
    db = openLockDatabase(path);
  } catch (err) {
    throw new Error(
      `cannot check lifecycle lock at ${path}: ${message(err)}; refusing to restore because an active process cannot be ruled out`,
      { cause: err },
    );
  }

  try {
    try {
      db.prepare('BEGIN IMMEDIATE').run();
    } catch (err) {
      if (isBusyError(err)) {
        throw new Error(
          `cannot restore over an active database at ${dataDir}: another process holds the lifecycle lock at ${path}; stop the running application first`,
          { cause: err },
        );
      }
      throw new Error(`cannot check lifecycle lock at ${path}: ${message(err)}`, { cause: err });
    }
    db.prepare('ROLLBACK').run();
  } finally {
    db.close();
  }
}
