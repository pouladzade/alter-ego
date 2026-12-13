import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, openDatabaseReadonly } from './database';
import { resolveDataDir } from './data-dir';
import { runMigrations } from './migrate';
import { allMigrations } from './migrations';
import { createBackup, restoreBackup, verifyBackup } from './operations/backup';
import { runRetention } from './operations/retention';
import { VaultStore } from './vault/vault-store';

const USAGE = `alter-ego operations CLI

Usage: node cli.js <command> [options]

Commands:
  backup     Create a consistent database + vault backup.
             --data-dir <dir>    installation state directory (default: OS user-data dir)
             --output <dir>      backup output directory (required)
             --passphrase <pw>   optional passphrase to encrypt the backup

  restore    Restore a verified backup into an installation state directory.
             --backup <dir>      backup directory (required)
             --data-dir <dir>    target state directory (default: OS user-data dir)
             --passphrase <pw>   passphrase if the backup is encrypted

  verify     Verify a backup's manifest hashes and internal consistency.
             --backup <dir>      backup directory (required)
             --passphrase <pw>   passphrase if the backup is encrypted

  retention  Run vault blob retention (respects active backup pins).
             --data-dir <dir>    installation state directory
             --now <iso>         override "now" (diagnostics only)

  doctor     Print installation diagnostics and honest capability status.
`;

interface ParsedArgs {
  command: string;
  options: Record<string, string>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const command = argv[0] ?? '';
  const options: Record<string, string> = {};
  for (let i = 1; i < argv.length; i += 1) {
    const token = argv[i] ?? '';
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        options[key] = next;
        i += 1;
      } else {
        options[key] = 'true';
      }
    }
  }
  return { command, options };
}

function print(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

function dataDirFor(options: Record<string, string>): string {
  return options['data-dir'] ?? resolveDataDir();
}

function openLiveDataDir(dir: string): { db: ReturnType<typeof openDatabase>; store: VaultStore } {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = openDatabase(join(dir, 'alter-ego.sqlite'));
  runMigrations(db, allMigrations);
  return { db, store: new VaultStore(join(dir, 'vault')) };
}

function runDoctor(): number {
  const dir = resolveDataDir();
  const dbPath = join(dir, 'alter-ego.sqlite');

  const report: Record<string, unknown> = {
    nodeVersion: process.version,
    platform: `${process.platform} ${process.arch}`,
    dataDir: dir,
    database: { present: existsSync(dbPath) },
  };

  if (existsSync(dbPath)) {
    try {
      const db = openDatabaseReadonly(dbPath);
      try {
        const row = db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get() as {
          n: number;
        };
        report.database = { present: true, migrationsApplied: row.n };
      } finally {
        db.close();
      }
    } catch (err) {
      report.database = {
        present: true,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  report.capabilities = {
    database: existsSync(dbPath),
    backup: true,
    restore: true,
    retention: true,
    fullTextSearch: true,
    embedding: false,
    provider: false,
    browser: false,
  };

  print(report);
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const { command, options } = parseArgs(argv);

  switch (command) {
    case 'backup': {
      const outputDir = options.output;
      if (!outputDir) {
        console.error('--output <dir> is required for backup');
        return 2;
      }
      const summary = await createBackup({
        dataDir: dataDirFor(options),
        outputDir,
        ...(options.passphrase !== undefined ? { passphrase: options.passphrase } : {}),
      });
      print(summary);
      return 0;
    }
    case 'restore': {
      const backupDir = options.backup;
      if (!backupDir) {
        console.error('--backup <dir> is required for restore');
        return 2;
      }
      const summary = restoreBackup({
        backupDir,
        dataDir: dataDirFor(options),
        ...(options.passphrase !== undefined ? { passphrase: options.passphrase } : {}),
      });
      print(summary);
      return 0;
    }
    case 'verify': {
      const backupDir = options.backup;
      if (!backupDir) {
        console.error('--backup <dir> is required for verify');
        return 2;
      }
      print(
        verifyBackup({
          backupDir,
          dataDir: '',
          ...(options.passphrase !== undefined ? { passphrase: options.passphrase } : {}),
        }),
      );
      return 0;
    }
    case 'retention': {
      const dir = dataDirFor(options);
      const { db, store } = openLiveDataDir(dir);
      const result = runRetention(db, store, {
        ...(options.now !== undefined ? { now: new Date(options.now) } : {}),
      });
      db.close();
      print(result);
      return 0;
    }
    case 'doctor':
    case 'health':
      return runDoctor();
    default:
      console.error(USAGE);
      return command === '' || command === 'help' ? 0 : 2;
  }
}

if (require.main === module) {
  void main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
