import 'reflect-metadata';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { resolveDataDir } from '@alter-ego/storage';
import { DEFAULT_MODEL, resolveClaudePath } from '../agent/agent.module';
import { createSdkTurnRunner } from '../agent/assistant-turn';
import type { TurnRunner } from '../agent/assistant-turn';
import { parseCloneTestFile } from './format';
import type { CloneTestFile } from './format';
import { pretendTurn, runCloneTest } from './run';
import type { CloneTestResult } from './run';

const REPO_ROOT = resolve(__dirname, '../../../..');
const SYNTHETIC_FILE = join(REPO_ROOT, 'tools', 'clone-test', 'synthetic.json');

const USAGE = `clone test: does the clone answer as the owner would?

  pnpm clone-test [--questions <file>] [--out <file>] [--live]

  --questions <file>  your own file (same format as tools/clone-test/synthetic.json)
  --out <file>        where to write the JSON result (default: a folder under the data directory)
  --live              ask the real model through your Claude Code subscription

Without --live nothing is asked of any model: the owner's expected answers are
used as pretend answers, which checks the file and the scoring only.
`;

interface Options {
  questions: string | null;
  out: string | null;
  live: boolean;
  help: boolean;
}

export function parseArgs(argv: string[]): Options {
  const options: Options = { questions: null, out: null, live: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--live') options.live = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--questions' || arg === '--out') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`${arg} needs a value`);
      if (arg === '--questions') options.questions = value;
      else options.out = value;
      i += 1;
    } else {
      throw new Error(`unknown option: ${arg}`);
    }
  }
  return options;
}

function insideRepo(path: string): boolean {
  const rel = relative(REPO_ROOT, resolve(path));
  return rel === '' || (!rel.startsWith('..') && !rel.startsWith('/'));
}

function loadFile(path: string): CloneTestFile {
  return parseCloneTestFile(JSON.parse(readFileSync(path, 'utf8')) as unknown);
}

function printResult(result: CloneTestResult): void {
  for (const q of result.questions) {
    console.log(`${q.passed ? 'ok  ' : 'FAIL'} [${q.group}] ${q.id}`);
    for (const f of q.failures) console.log(`       - ${f}`);
  }
  const styled = result.questions.filter((q) => q.group === 'style');
  if (styled.length > 0) {
    console.log('\nStyle (read it yourself: code does not judge it)');
    for (const q of styled) {
      console.log(`\n  ${q.ask}\n  clone:    ${q.answer.replace(/\n/g, '\n            ')}`);
      console.log(`  expected: ${q.expected.replace(/\n/g, '\n            ')}`);
    }
  }
  console.log('\nScore per group');
  for (const [group, score] of Object.entries(result.summary.groups)) {
    console.log(`  ${group.padEnd(15)} ${score.passed}/${score.total}`);
  }
  console.log(
    `  ${'total'.padEnd(15)} ${result.summary.total.passed}/${result.summary.total.total}`,
  );
}

export async function main(argv: string[]): Promise<number> {
  const options = parseArgs(argv);
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  const questionsPath = options.questions ? resolve(options.questions) : SYNTHETIC_FILE;
  const file = loadFile(questionsPath);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outPath = resolve(
    options.out ?? join(resolveDataDir(), 'clone-test', `result-${stamp}.json`),
  );
  if (insideRepo(outPath)) {
    throw new Error('results may contain private answers: choose --out outside the repository');
  }

  let turn: TurnRunner;
  let model: string | undefined;
  const workDir = mkdtempSync(join(tmpdir(), 'alter-ego-clone-test-'));
  if (options.live) {
    const claudePath = resolveClaudePath();
    if (!claudePath) {
      rmSync(workDir, { recursive: true, force: true });
      throw new Error('Claude Code was not found. Install it, or set ALTER_EGO_CLAUDE_PATH.');
    }
    model = process.env['ALTER_EGO_AGENT_MODEL'] ?? DEFAULT_MODEL;
    turn = createSdkTurnRunner({ claudePath, model, cwd: workDir });
    console.log(`LIVE: asking ${model} through your Claude Code subscription.\n`);
  } else {
    turn = pretendTurn(file);
    console.log(
      'PRETEND MODE: no model is asked. The expected answers stand in as answers, so this\n' +
        'only checks the file and the scoring. Add --live to ask the real model.\n',
    );
  }

  try {
    const result = await runCloneTest(file, {
      workDir: join(workDir, 'data'),
      turn,
      mode: options.live ? 'live' : 'pretend',
      ...(model ? { model } : {}),
    });
    printResult(result);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
    console.log(`\nResult written to ${outPath}`);
    // A pretend run that fails means the file contradicts itself; a live score is a measurement.
    const failed = result.summary.total.passed !== result.summary.total.total;
    return failed && !options.live ? 1 : 0;
  } finally {
    rmSync(workDir, { recursive: true, force: true });
    if (!existsSync(outPath)) console.log('No result file was written.');
  }
}
