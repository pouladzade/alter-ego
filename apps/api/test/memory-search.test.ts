import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHarness } from '../src/clone-test/harness';
import type { Harness } from '../src/clone-test/harness';
import { parseCloneTestFile } from '../src/clone-test/format';
import { oneAnswer } from '../src/clone-test/run';
import type { TurnInput } from '../src/agent/assistant-turn';
import { anyOf, queryWords } from '../src/retrieval/query-words';

const file = parseCloneTestFile({
  version: 1,
  person: {
    name: 'Mara Voss',
    facts: [
      { field: 'salary_floor', value: '62000 euro' },
      { field: 'home_city', value: 'Porto' },
    ],
    documents: [
      { fileName: 'lease.txt', text: 'Monthly rent: 940 euro. Security deposit: 1880 euro.' },
      { fileName: 'trip-notes.txt', text: 'The flight leaves on 14 March at 07:45.' },
    ],
  },
  questions: [{ id: 'q', group: 'fact', ask: 'q', expected: 'a', checks: { maxChars: 9 } }],
});

let dir: string;
let harness: Harness;
let tools: TurnInput['tools'] = [];

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-memory-search-'));
  harness = createHarness(dir, (input) => {
    tools = input.tools;
    return oneAnswer('ok');
  });
  await harness.seed(file.person);
  for (const question of file.questions) await harness.ask(question);
});

afterEach(() => {
  harness.close();
  rmSync(dir, { recursive: true, force: true });
});

async function names(query: string): Promise<string[]> {
  const tool = tools.find((t) => t.name === 'memory_search');
  const hits = (await tool?.run({ query })) as { relativePath: string }[];
  return hits.map((hit) => hit.relativePath);
}

async function fields(field: string): Promise<string[]> {
  const tool = tools.find((t) => t.name === 'memory_facts');
  const facts = (await tool?.run({ field })) as { field: string }[];
  return facts.map((fact) => fact.field).sort();
}

describe('finding what is stored', () => {
  it.each([
    'deposit',
    'deposit?',
    'Kaution deposit',
    'How high was the deposit for my flat?',
    'rent-per-month',
    'lease.txt',
    'lease',
  ])('finds the lease for %s', async (query) => {
    expect(await names(query)).toEqual(['lease.txt']);
  });

  it('keeps quotes and operators, and prefers passages with every word', async () => {
    expect(await names('"security deposit"')).toEqual(['lease.txt']);
    expect(await names('flight OR rent')).toHaveLength(2);
    expect(await names('flight march')).toEqual(['trip-notes.txt']);
  });

  it('finds nothing for words that are nowhere, or only filler', async () => {
    expect(await names('passport')).toEqual([]);
    expect(await names('what is the')).toEqual([]);
    expect(await names('???')).toEqual([]);
  });

  it('finds facts by part of their name, and never hides them behind a wrong guess', async () => {
    expect(await fields('salary')).toEqual(['salary_floor']);
    expect(await fields('Home City')).toEqual(['home_city']);
    expect(await fields('minimum_pay')).toEqual(['home_city', 'salary_floor']);
  });
});

describe('query words', () => {
  it('drops punctuation, filler and repeats, and quotes every word', () => {
    expect(queryWords('What is my "Miete"? Miete, für Köln!')).toEqual(['miete', 'köln']);
    expect(anyOf(['near', 'and'])).toBe('"near" OR "and"');
  });
});
