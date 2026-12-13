import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, openDatabaseReadonly } from './database';
import { resolveDataDir } from './data-dir';
import { runMigrations } from './migrate';
import { allMigrations } from './migrations';
import { createBackup, restoreBackup, verifyBackup } from './operations/backup';
import { releaseAbandonedBackupPins, runRetention } from './operations/retention';
import { VaultStore } from './vault/vault-store';

const USAGE = `alter-ego operations CLI

Usage: node cli.js <command> [options]

Commands:
  backup     Create a consistent database + vault backup.
             --data-dir <dir>      installation state directory (default: OS user-data dir)
             --output <dir>        backup output directory (required)
             --passphrase-file <path>  read the encryption passphrase from a file (recommended)
             --passphrase-env <var>    read the encryption passphrase from an environment variable
             --passphrase-stdin        read the encryption passphrase from standard input
             --passphrase-prompt       prompt for the encryption passphrase (echo hidden)

  restore    Restore a verified backup into an installation state directory.
             --backup <dir>        backup directory (required)
             --data-dir <dir>      target state directory (default: OS user-data dir)
             --passphrase-file <path>  read the passphrase from a file (recommended)
             --passphrase-env <var>    read the passphrase from an environment variable
             --passphrase-stdin        read the passphrase from standard input
             --passphrase-prompt       prompt for the passphrase (echo hidden)

  verify     Verify a backup's manifest hashes and internal consistency.
             --backup <dir>        backup directory (required)
             --passphrase-file <path>  read the passphrase from a file (recommended)
             --passphrase-env <var>    read the passphrase from an environment variable
             --passphrase-stdin        read the passphrase from standard input
             --passphrase-prompt       prompt for the passphrase (echo hidden)

  retention  Run vault blob retention (respects active backup pins).
             --data-dir <dir>      installation state directory
             --now <iso>           override "now" (diagnostics only)

  release-pins  Release abandoned backup pins (manual recovery). Run only after
             confirming no backup is in flight; unblocks retention.
             --data-dir <dir>      installation state directory

  doctor     Print installation diagnostics and honest capability status.

The passphrase is never read from a command-line argument in the recommended
flow: argv is visible to other local processes via the process listing.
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

/** Prompts for a secret on stderr with echo disabled when running on a TTY. */
function promptSecret(promptText: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    const output = process.stderr;
    output.write(promptText);

    if (!input.isTTY) {
      const chunks: Buffer[] = [];
      input.on('data', (chunk: Buffer) => chunks.push(chunk));
      input.on('end', () =>
        resolve(
          Buffer.concat(chunks)
            .toString('utf8')
            .replace(/\r?\n$/, ''),
        ),
      );
      input.on('error', reject);
      input.resume();
      return;
    }

    input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');
    let value = '';
    const cleanup = (): void => {
      input.setRawMode(false);
      input.pause();
      input.removeListener('data', onData);
    };
    const onData = (chunk: string): void => {
      for (const ch of chunk) {
        if (ch === '\u0003') {
          cleanup();
          output.write('\n');
          reject(new Error('cancelled'));
          return;
        }
        if (ch === '\r' || ch === '\n') {
          cleanup();
          output.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        value += ch;
      }
    };
    input.on('data', onData);
  });
}

/**
 * Resolves an optional passphrase from a file, environment variable, stdin, or
 * an interactive prompt. The recommended sources (file/env/stdin/prompt) never
 * expose the passphrase in the process listing, unlike a raw argv argument.
 */
async function resolvePassphrase(
  options: Record<string, string>,
  interactivePrompt: string,
): Promise<string | undefined> {
  if (options['passphrase-file']) {
    return readFileSync(options['passphrase-file'], 'utf8').replace(/\r?\n$/, '');
  }
  if (options['passphrase-env']) {
    const value = process.env[options['passphrase-env']];
    if (value === undefined) {
      throw new Error(`environment variable ${options['passphrase-env']} is not set`);
    }
    return value;
  }
  if (options['passphrase-stdin']) {
    return readFileSync(0, 'utf8').replace(/\r?\n$/, '');
  }
  if (options['passphrase'] !== undefined) {
    console.error(
      'warning: --passphrase exposes the passphrase in the process list; prefer --passphrase-file, --passphrase-env, or --passphrase-prompt',
    );
    return options['passphrase'];
  }
  if (options['passphrase-prompt']) {
    return promptSecret(interactivePrompt);
  }
  return undefined;
}

/** True when the backup at `backupDir` is encrypted (its manifest says so). */
function backupIsEncrypted(backupDir: string): boolean {
  const raw = readFileSync(join(backupDir, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(raw) as { encryption?: { algorithm?: string } };
  return manifest.encryption?.algorithm !== 'none';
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
      const passphrase = await resolvePassphrase(options, 'Backup passphrase (blank for none): ');
      const summary = await createBackup({
        dataDir: dataDirFor(options),
        outputDir,
        ...(passphrase !== undefined && passphrase !== '' ? { passphrase } : {}),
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
      let passphrase = await resolvePassphrase(options, 'Restore passphrase: ');
      if (passphrase === undefined && backupIsEncrypted(backupDir)) {
        passphrase = await promptSecret('This backup is encrypted. Enter passphrase: ');
      }
      const summary = restoreBackup({
        backupDir,
        dataDir: dataDirFor(options),
        ...(passphrase !== undefined && passphrase !== '' ? { passphrase } : {}),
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
      let passphrase = await resolvePassphrase(options, 'Verify passphrase: ');
      if (passphrase === undefined && backupIsEncrypted(backupDir)) {
        passphrase = await promptSecret('This backup is encrypted. Enter passphrase: ');
      }
      print(
        verifyBackup({
          backupDir,
          dataDir: '',
          ...(passphrase !== undefined && passphrase !== '' ? { passphrase } : {}),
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
    case 'release-pins': {
      const dir = dataDirFor(options);
      const { db } = openLiveDataDir(dir);
      const released = releaseAbandonedBackupPins(db);
      db.close();
      print({ released });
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
