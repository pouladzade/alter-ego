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
import { SecretMasker } from './secret-fill';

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
    masker.addAs(`<secret>${key}</secret>`, value);
  }
  return masker;
}

/**
 * An error of the browser tool may describe an element as HTML, cut to a length, and
 * its call log quotes what was typed. A cut value cannot be hidden without telling the
 * model which pieces a value holds, so in an error neither is shown: only the message.
 */
export function withoutElements(text: string): string {
  const log = text.indexOf('Call log:');
  const head = log < 0 ? text : `${text.slice(0, log)}Call log: (left out)`;
  return head
    .split('\n')
    .map((line) => line.replace(/<[a-zA-Z][\s\S]*$/, '<element>'))
    .join('\n');
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Every string value masked; names in the message and its shape stay as they are. */
function maskValues(value: unknown, masker: SecretMasker, failed: boolean, depth = 0): unknown {
  if (typeof value === 'string') return masker.maskText(failed ? withoutElements(value) : value);
  if (depth > 40) return '(left out: too deep to check)';
  if (Array.isArray(value)) return value.map((item) => maskValues(item, masker, failed, depth + 1));
  if (isObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        maskValues(item, masker, failed, depth + 1),
      ]),
    );
  }
  return value;
}

/**
 * One line of the tool's output, masked. A JSON-RPC message is masked value by value,
 * so escaping in the message cannot hide a value; any other line as plain text. The
 * tool's description of itself (initialize, the list of tools) holds no value and is
 * passed on as it is.
 */
export function maskLine(line: string, masker: SecretMasker): string {
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return masker.maskText(withoutElements(line));
  }
  if (!isObject(message)) {
    return masker.maskText(line);
  }
  const { result } = message;
  if (isObject(result) && ('tools' in result || 'serverInfo' in result)) {
    return line;
  }
  const failed = 'error' in message || (isObject(result) && result['isError'] === true);
  return JSON.stringify(maskValues(message, masker, failed));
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
  // 'close' comes after the output of the tool has ended, so no answer is lost.
  child.on('close', (code, signal) => {
    process.exit(code ?? (signal ? 1 : 0));
  });
}

if (require.main === module) {
  main(process.argv.slice(2));
}
