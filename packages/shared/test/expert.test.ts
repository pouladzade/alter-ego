import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { expertFieldSchema, expertManifestSchema, expertReportSchema } from '../src';

const root = join(__dirname, '../../..');
const folders = ['experts/jobs', 'experts/email', 'apps/api/test/fixtures/experts/shopping'];
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

describe('expert contract', () => {
  it.each(folders)('accepts %s with all its files', (folder) => {
    const dir = join(root, folder);
    const { expert } = read(join(dir, 'manifest.json')) as { expert: unknown };
    const manifest = expertManifestSchema.parse(expert);
    for (const task of manifest.tasks) {
      expertFieldSchema.parse(read(join(dir, 'content', task.input)));
      expertFieldSchema.parse(read(join(dir, 'content', task.result)));
    }
    for (const name of readdirSync(join(dir, 'content', 'reports'))) {
      expertReportSchema.parse(read(join(dir, 'content', 'reports', name)));
    }
    if (manifest.settings) expertFieldSchema.parse(read(join(dir, 'content', manifest.settings)));
  });

  it('refuses unknown fields, unknown abilities, wildcards and paths outside', () => {
    const { expert } = read(join(root, 'experts/jobs/manifest.json')) as {
      expert: Record<string, unknown>;
    };
    const tasks = expert['tasks'] as Record<string, unknown>[];
    for (const change of [
      { sitess: [] },
      { capabilities: ['root'] },
      { sites: ['*.linkedin.com'] },
      { settings: '../secret.json' },
      { tasks: [{ ...tasks[0], input: 'tasks/../../x.json' }] },
      { tasks: [{ ...tasks[0], effects: ['everything'] }] },
    ]) {
      expect(expertManifestSchema.safeParse({ ...expert, ...change }).success).toBe(false);
    }
    expect(expertFieldSchema.safeParse({ type: 'string', pattern: '(a+)+' }).success).toBe(false);
    expect(expertFieldSchema.safeParse({ type: 'object', $ref: 'x' }).success).toBe(false);
  });
});
