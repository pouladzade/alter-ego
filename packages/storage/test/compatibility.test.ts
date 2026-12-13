import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openDatabase,
  enableVectorExtension,
  runMigrations,
  allMigrations,
  AppMetaRepository,
} from '../src';

function tempDb(): { dir: string; path: string } {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-'));
  return { dir, path: join(dir, 'test.sqlite') };
}

describe('SQLite storage compatibility (synthetic temporary database)', () => {
  it('enforces foreign keys on insert', () => {
    const { dir, path } = tempDb();
    try {
      const db = openDatabase(path);
      db.exec(`
        CREATE TABLE parent (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE child (
          id INTEGER PRIMARY KEY,
          parent_id INTEGER NOT NULL REFERENCES parent(id)
        );
      `);
      expect(() => db.prepare('INSERT INTO child (parent_id) VALUES (?)').run(999)).toThrow(
        /FOREIGN KEY/i,
      );
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rolls back a transaction when a statement fails', () => {
    const { dir, path } = tempDb();
    try {
      const db = openDatabase(path);
      db.exec(`CREATE TABLE t (id INTEGER PRIMARY KEY, value TEXT NOT NULL)`);
      const insert = db.prepare('INSERT INTO t (value) VALUES (?)');
      insert.run('kept');

      const tx = db.transaction(() => {
        insert.run('will-rollback');
        // The NOT NULL violation below must roll back the whole transaction.
        db.prepare('INSERT INTO t (value) VALUES (NULL)').run();
      });

      expect(() => tx()).toThrow();
      const rows = db.prepare('SELECT value FROM t').all() as Array<{ value: string }>;
      expect(rows.map((r) => r.value)).toEqual(['kept']);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('supports FTS5 full-text search', () => {
    const { dir, path } = tempDb();
    try {
      const db = openDatabase(path);
      db.exec(`CREATE VIRTUAL TABLE docs USING fts5(title, body)`);
      db.prepare('INSERT INTO docs (title, body) VALUES (?, ?)').run('one', 'the quick brown fox');
      db.prepare('INSERT INTO docs (title, body) VALUES (?, ?)').run(
        'two',
        'jumps over the lazy dog',
      );
      const rows = db.prepare('SELECT title FROM docs WHERE docs MATCH ?').all('quick') as Array<{
        title: string;
      }>;
      expect(rows.map((r) => r.title)).toEqual(['one']);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('round-trips vectors through the sqlite-vec extension', () => {
    const { dir, path } = tempDb();
    try {
      const db = openDatabase(path);
      enableVectorExtension(db);
      db.exec(`CREATE VIRTUAL TABLE vec_items USING vec0(embedding float[4])`);
      db.prepare('INSERT INTO vec_items (rowid, embedding) VALUES (?, ?)').run(
        1n,
        new Float32Array([1, 0, 0, 0]),
      );
      db.prepare('INSERT INTO vec_items (rowid, embedding) VALUES (?, ?)').run(
        2n,
        new Float32Array([0, 1, 0, 0]),
      );

      const rows = db
        .prepare(
          'SELECT rowid, distance FROM vec_items WHERE embedding MATCH ? ORDER BY distance LIMIT 1',
        )
        .all(new Float32Array([0.9, 0.1, 0, 0])) as Array<{ rowid: number; distance: number }>;

      expect(rows).toHaveLength(1);
      expect(rows[0]?.rowid).toBe(1);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('applies migrations once and exposes a typed repository', () => {
    const { dir, path } = tempDb();
    try {
      const db = openDatabase(path);
      const applied = runMigrations(db, allMigrations);
      expect(applied).toBe(allMigrations.length);

      // A second run is a no-op.
      expect(runMigrations(db, allMigrations)).toBe(0);

      const repo = new AppMetaRepository(db);
      expect(repo.get('missing')).toBeNull();
      repo.set('schema_version', '1');
      expect(repo.get('schema_version')).toBe('1');

      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
