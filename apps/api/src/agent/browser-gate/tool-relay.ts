/**
 * Runs the browser tool behind a relay that hides the values of its secrets file in
 * every message it sends back: results, errors and log lines alike. The tool hides them
 * in its results itself, but not in its errors, and an error cannot be rewritten once
 * the agent's session has it. So nothing leaves this process with a value in it.
 *
 * Usage: node tool-relay.js <secrets file> <browser tool cli> [tool arguments...]
 * The secrets file is passed on to the tool as `--secrets`.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { SecretMasker, keyPart } from './secret-fill';

/** The browser tool's own reader of a secrets file, so both read it the same way. */
export function browserToolDotenv(): (text: string) => Record<string, string> {
  const fromTool = createRequire(createRequire(__filename).resolve('@playwright/mcp/package.json'));
  const utils = fromTool('playwright-core/lib/utilsBundle') as {
    dotenv: { parse: (text: string) => Record<string, string> };
  };
  return (text) => utils.dotenv.parse(text);
}

/**
 * A masker that writes each value as the browser tool does, `<secret>KEY</secret>`;
 * the session's own masker then shows the agent the placeholder instead.
 */
export function relayMasker(secrets: Record<string, string>): SecretMasker {
  const masker = new SecretMasker();
  for (const [key, value] of Object.entries(secrets)) {
    masker.addAs(`<secret>${key}</secret>`, keyPart(key), value);
  }
  return masker;
}

/**
 * One line of the tool's output, masked. A JSON-RPC message is masked string by string,
 * so escaping in the message cannot hide a value; any other line as plain text.
 */
export function maskLine(line: string, masker: SecretMasker): string {
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return masker.maskText(line);
  }
  return JSON.stringify(masker.mask(message));
}

function main(argv: readonly string[]): void {
  const [secretsFile, cli, ...args] = argv;
  if (!secretsFile || !cli) {
    process.stderr.write('usage: tool-relay <secrets file> <browser tool cli> [arguments]\n');
    process.exit(2);
  }
  const masker = relayMasker(browserToolDotenv()(readFileSync(secretsFile, 'utf8')));
  const child = spawn(process.execPath, [cli, ...args, '--secrets', secretsFile], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  process.stdin.pipe(child.stdin);
  const relay = (from: NodeJS.ReadableStream, to: NodeJS.WritableStream): void => {
    createInterface({ input: from, crlfDelay: Infinity }).on('line', (line) => {
      let out: string;
      try {
        out = maskLine(line, masker);
      } catch {
        // What cannot be checked is not passed on.
        return;
      }
      to.write(`${out}\n`);
    });
  };
  relay(child.stdout, process.stdout);
  relay(child.stderr, process.stderr);
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    process.on(signal, () => child.kill(signal));
  }
  child.on('exit', (code, signal) => {
    process.exit(code ?? (signal ? 1 : 0));
  });
}

if (require.main === module) {
  main(process.argv.slice(2));
}
