import { describe, it, expect, afterAll } from 'vitest';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadExpertFolder, MAX_FILE_BYTES } from '../src/experts/expert-loader';
import { ExpertRegistry } from '../src/experts/expert-registry';
import { openDatabase, runMigrations, allMigrations, ExpertRepository } from '@alter-ego/storage';

/** An entry of a list that must have it. */
function at<T>(list: T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`no entry ${index}`);
  return item;
}

const SHOPPING = join(__dirname, 'fixtures/experts/shopping');
const BUILTIN = join(__dirname, '../../../experts');
const roots: string[] = [];

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** A fresh copy of the shopping fixture, changed by `edit`. */
function copy(edit: (dir: string) => void = () => undefined): string {
  const root = mkdtempSync(join(tmpdir(), 'alter-ego-expert-'));
  roots.push(root);
  const dir = join(root, 'shopping');
  cpSync(SHOPPING, dir, { recursive: true });
  edit(dir);
  return dir;
}

function manifestOf(dir: string): { expert: Record<string, unknown> } {
  return JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as {
    expert: Record<string, unknown>;
  };
}

function change(dir: string, edit: (expert: Record<string, unknown>) => void): void {
  const manifest = manifestOf(dir);
  edit(manifest.expert);
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({ format: 'alter-ego/expert', format_version: 1, ...manifest }),
  );
}

function problems(dir: string): string[] {
  const result = loadExpertFolder(dir);
  if (result.ok) throw new Error('expected problems');
  return result.problems;
}

function rewriteReport(
  dir: string,
  edit: (report: { blocks: Record<string, unknown>[] }) => void,
): void {
  const path = join(dir, 'content/reports/spending.json');
  const report = JSON.parse(readFileSync(path, 'utf8')) as { blocks: Record<string, unknown>[] };
  edit(report);
  writeFileSync(path, JSON.stringify(report));
}

describe('a good expert', () => {
  it('loads the shopping fixture from files only', () => {
    const result = loadExpertFolder(SHOPPING);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.expert.manifest.id).toBe('shopping');
    expect(Object.keys(result.expert.schemas).sort()).toEqual(['buy', 'compare']);
    expect(result.expert.reports.map((r) => r.id)).toEqual(['spending']);
    expect(result.expert.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('loads the built-in experts', () => {
    for (const name of ['jobs', 'email']) {
      const result = loadExpertFolder(join(BUILTIN, name));
      expect(result.ok, JSON.stringify(result)).toBe(true);
    }
  });

  it('gives a changed file a new hash and an unchanged copy the same one', () => {
    const a = loadExpertFolder(copy());
    const b = loadExpertFolder(copy());
    const c = loadExpertFolder(
      copy((dir) => writeFileSync(join(dir, 'content/instructions.md'), 'different')),
    );
    if (!a.ok || !b.ok || !c.ok) throw new Error('expected loads');
    expect(a.expert.contentHash).toBe(b.expert.contentHash);
    expect(a.expert.contentHash).not.toBe(c.expert.contentHash);
  });
});

describe('a broken expert', () => {
  it('needs instructions', () => {
    const dir = copy((d) => rmSync(join(d, 'content/instructions.md')));
    expect(problems(dir)).toContain('content/instructions.md is missing');
  });

  it('needs every named file', () => {
    const dir = copy((d) => rmSync(join(d, 'content/tasks/buy.result.schema.json')));
    expect(problems(dir)).toContain('tasks/buy.result.schema.json: file is missing');
  });

  it('refuses an unknown field, so a spelling mistake cannot hide a request', () => {
    const dir = copy((d) => change(d, (e) => (e['capabilites'] = ['shell'])));
    expect(problems(dir).join('\n')).toMatch(/manifest\.expert.*capabilites|Unrecognized key/i);
  });

  it('refuses an unknown capability', () => {
    const dir = copy((d) => change(d, (e) => (e['capabilities'] = ['telepathy'])));
    expect(problems(dir).some((p) => p.startsWith('manifest.expert.capabilities.0'))).toBe(true);
  });

  it('refuses a missing manifest and bad JSON', () => {
    expect(problems(copy((d) => rmSync(join(d, 'manifest.json'))))).toContain(
      'manifest.json is missing',
    );
    const dir = copy((d) => writeFileSync(join(d, 'manifest.json'), '{ not json'));
    expect(problems(dir)[0]).toMatch(/^manifest\.json:/);
  });

  it('refuses a schema outside the allowed part of JSON Schema', () => {
    const dir = copy((d) =>
      writeFileSync(
        join(d, 'content/tasks/buy.input.schema.json'),
        JSON.stringify({
          type: 'object',
          properties: { a: { $ref: 'http://elsewhere.example/x' } },
        }),
      ),
    );
    expect(problems(dir).some((p) => p.startsWith('tasks/buy.input.schema.json'))).toBe(true);
  });

  it('refuses a link inside the folder', () => {
    const dir = copy((d) => symlinkSync('/etc/hostname', join(d, 'content/knowledge.md')));
    expect(problems(dir)).toContain('content/knowledge.md: a link is not allowed');
  });

  it('refuses a file that is too large', () => {
    const dir = copy((d) =>
      writeFileSync(join(d, 'content/big.md'), 'x'.repeat(MAX_FILE_BYTES + 1)),
    );
    expect(problems(dir).some((p) => p.startsWith('content/big.md: larger than'))).toBe(true);
  });

  it('refuses a file outside manifest.json and content', () => {
    const dir = copy((d) => writeFileSync(join(d, 'run.sh'), 'echo'));
    expect(problems(dir)).toContain('run.sh: only manifest.json and content/ belong in an expert');
  });

  it('refuses a path that leaves the folder', () => {
    const dir = copy((d) =>
      change(d, (e) => (at(e['tasks'] as { input: string }[], 0).input = '../secret.json')),
    );
    expect(
      problems(dir).some((p) => p.includes('must stay inside the expert') || p.includes('Invalid')),
    ).toBe(true);
  });

  it('refuses duplicate task ids', () => {
    const dir = copy((d) =>
      change(d, (e) => {
        const tasks = e['tasks'] as { id: string }[];
        at(tasks, 1).id = at(tasks, 0).id;
      }),
    );
    expect(problems(dir).some((p) => p.includes('used twice'))).toBe(true);
  });

  it('needs a target for an effect that leaves the laptop', () => {
    const dir = copy((d) =>
      change(d, (e) => delete (e['tasks'] as { target?: string }[]).find((t) => t.target)?.target),
    );
    expect(problems(dir).some((p) => p.includes('needs a target'))).toBe(true);
  });

  it('checks what a task follows and which files it gives away', () => {
    const dir = copy((d) =>
      change(d, (e) => {
        const tasks = e['tasks'] as Record<string, unknown>[];
        const buy = at(
          tasks,
          tasks.findIndex((t) => t['id'] === 'buy'),
        );
        buy['follow'] = 'input.quantity';
        buy['uploads'] = ['settings.used'];
      }),
    );
    expect(problems(dir)).toEqual([
      'task buy: follow must name a required link of the form',
      'task buy: uploads names settings.used, which is not a document setting',
      'task buy: giving a file away needs the effect disclose',
      'task buy: giving a file away needs the capability documents.read',
    ]);
  });

  it('checks that exact and target name inputs that exist', () => {
    const dir = copy((d) =>
      change(d, (e) => {
        const tasks = e['tasks'] as { id: string; exact: string[]; target: string }[];
        const buy = at(
          tasks,
          tasks.findIndex((t) => t.id === 'buy'),
        );
        buy.exact = ['input.colour'];
        buy.target = '{input.size}#{today}';
      }),
    );
    const found = problems(dir);
    expect(found).toContain('task buy: exact names input.colour, which the input does not have');
    expect(found).toContain('task buy: target uses {input.size}, which does not exist');
  });

  it('refuses a suggestion that makes commit alone or uses a control the effect lacks', () => {
    const dir = copy((d) =>
      change(d, (e) => {
        at(e['tasks'] as { effects: string[] }[], 0).effects.push('commit');
        e['suggested_limits'] = [
          { effect: 'commit', mode: 'alone' },
          { effect: 'pay', mode: 'ask', perDay: 3 },
        ];
      }),
    );
    const found = problems(dir);
    expect(found.some((p) => p.includes('can never be alone'))).toBe(true);
    expect(found.some((p) => p.includes('pay has no control "perDay"'))).toBe(true);
  });

  it('collects one message per problem', () => {
    const dir = copy((d) => {
      rmSync(join(d, 'content/instructions.md'));
      rmSync(join(d, 'content/settings.schema.json'));
    });
    expect(problems(dir)).toEqual([
      'content/instructions.md is missing',
      'settings.schema.json: file is missing',
    ]);
  });
});

describe('report files', () => {
  const cases: [string, (b: Record<string, unknown>[]) => void, string][] = [
    [
      'an unknown task',
      (b) => (at(b, 3)['task'] = 'sell'),
      'names the task "sell", which this expert does not have',
    ],
    [
      'a table column that does not exist',
      (b) => (at(b, 3)['columns'] = ['product', 'colour']),
      'the result has no field "colour"',
    ],
    [
      'a card heading that does not exist',
      (b) => (at(b, 4)['heading'] = 'nothing'),
      'the result has no field "nothing"',
    ],
    [
      'a card link that does not exist',
      (b) => (at(b, 4)['link'] = 'url'),
      'the result has no field "url"',
    ],
    [
      'a card detail that does not exist',
      (b) => (at(b, 4)['details'] = ['price', 'gone']),
      'the result has no field "gone"',
    ],
    [
      'a sum over text',
      (b) => {
        at(b, 0)['source'] = 'results';
        at(b, 0)['sum'] = 'product';
      },
      '"product" is not a number in the result',
    ],
    [
      'a sum over a ledger field that is not there',
      (b) => (at(b, 0)['sum'] = 'weight'),
      'is not a number of the ledger',
    ],
    [
      'a chart by something that is no choice',
      (b) => {
        at(b, 2)['source'] = 'results';
        at(b, 2)['by'] = 'product';
        delete at(b, 2)['sum'];
      },
      'is not day, week, month or a choice field',
    ],
    [
      'a limit for an effect no task has',
      (b) => (at(b, 1)['effect'] = 'publish'),
      'no task has the effect publish',
    ],
    [
      'two figures in one block',
      (b) => (at(b, 0)['average'] = 'amount'),
      'use only one of sum, average, smallest and largest',
    ],
  ];
  it.each(cases)('refuses %s', (_name, edit, message) => {
    const dir = copy((d) => rewriteReport(d, (r) => edit(r.blocks)));
    expect(problems(dir).some((p) => p.includes(message))).toBe(true);
  });

  it('refuses a report that asks for another expert’s data', () => {
    const named = copy((d) => rewriteReport(d, (r) => (at(r.blocks, 3)['expert'] = 'jobs')));
    expect(
      problems(named).some((p) => p.includes('report spending') || p.includes('spending.json')),
    ).toBe(true);
    const task = copy((d) => rewriteReport(d, (r) => (at(r.blocks, 3)['task'] = 'apply')));
    expect(problems(task)).toContain(
      'report spending, block 4: names the task "apply", which this expert does not have',
    );
  });

  it('refuses two reports with the same id', () => {
    const dir = copy((d) => {
      cpSync(join(d, 'content/reports/spending.json'), join(d, 'content/reports/again.json'));
      change(d, (e) => (e['reports'] = ['reports/spending.json', 'reports/again.json']));
    });
    expect(problems(dir).some((p) => p.includes('used twice'))).toBe(true);
  });
});

describe('news in the expert file', () => {
  const emailDir = join(BUILTIN, 'email');

  function emailWithNewsOnSend(): string {
    const root = mkdtempSync(join(tmpdir(), 'alter-ego-expert-'));
    roots.push(root);
    const dir = join(root, 'email');
    cpSync(emailDir, dir, { recursive: true });
    const manifestPath = join(dir, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      expert: { tasks: Array<Record<string, unknown> & { id: string }> };
    };
    const send = manifest.expert.tasks.find((t) => t.id === 'send');
    if (!send) throw new Error('the email expert has no send task');
    send['news'] = {
      items: 'messages',
      address: 'link',
      link: '#inbox/',
      title: 'subject',
      line: 'summary',
    };
    writeFileSync(manifestPath, JSON.stringify(manifest));
    return dir;
  }

  it('refuses news on a task that sends', () => {
    const result = loadExpertFolder(emailWithNewsOnSend());
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems.join('\n')).toContain(
        'news belongs only to a task whose only effect is observe',
      );
    }
  });
});

describe('the registry', () => {
  it('skips a bad expert, loads the good ones and switches built-in experts on', () => {
    const root = mkdtempSync(join(tmpdir(), 'alter-ego-experts-'));
    roots.push(root);
    cpSync(SHOPPING, join(root, 'shop'), { recursive: true });
    mkdirSync(join(root, 'broken'));
    writeFileSync(join(root, 'broken/manifest.json'), '{}');
    const db = openDatabase(':memory:');
    runMigrations(db, allMigrations);
    const records = new ExpertRepository(db);
    const registry = new ExpertRegistry(
      [
        { dir: BUILTIN, builtin: true },
        { dir: root, builtin: false },
      ],
      records,
      () => new Date('2026-12-17T10:00:00.000Z'),
    );
    registry.onModuleInit();
    expect(
      registry
        .all()
        .map((e) => e.manifest.id)
        .sort(),
    ).toEqual(['email', 'jobs', 'network', 'shopping']);
    expect(registry.skipped.map((s) => s.folder)).toEqual(['broken']);
    expect(records.get('jobs')?.on).toBe(true);
    expect(records.get('shopping')?.on).toBe(false);
    expect(records.versions('jobs')).toHaveLength(1);
  });

  it('keeps the owner’s switch when it loads again', () => {
    const db = openDatabase(':memory:');
    runMigrations(db, allMigrations);
    const records = new ExpertRepository(db);
    const registry = new ExpertRegistry(
      [{ dir: BUILTIN, builtin: true }],
      records,
      () => new Date(),
    );
    registry.reload();
    records.setOn('jobs', false, new Date().toISOString());
    registry.reload();
    expect(records.get('jobs')?.on).toBe(false);
    expect(records.versions('jobs')).toHaveLength(1);
  });
});
