import Database from 'better-sqlite3';
import { load as loadVec } from 'sqlite-vec';
import { wordCount } from './extraction/passages';

/** A connected SQLite database opened with the application's pragmas. */
export type DatabaseConnection = Database.Database;

/**
 * Opens a database with the application's invariant pragmas: foreign key
 * enforcement on, WAL journal mode, and a bounded busy timeout. The
 * application is the single writer; helper processes never open this file.
 */
export function openDatabase(path: string): DatabaseConnection {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  // Expose the same word definition the passage cutter uses, so SQL can
  // pre-filter long passages before the repository pages through them.
  db.function('word_count', { deterministic: true }, (text: unknown) =>
    wordCount(typeof text === 'string' ? text : ''),
  );
  return db;
}

/** Opens a database read-only (used to inspect consistent backup snapshots). */
export function openDatabaseReadonly(path: string): DatabaseConnection {
  return new Database(path, { readonly: true });
}

/** Loads the embedded vector search extension (sqlite-vec) into a connection. */
export function enableVectorExtension(db: DatabaseConnection): void {
  loadVec(db);
}
