import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CLONE_TEST_TOOLS } from '../src/clone-test/harness';
import { parseCloneTestFile } from '../src/clone-test/format';
import type { CloneTestFile, Question } from '../src/clone-test/format';
import { parseArgs } from '../src/clone-test/cli';
import { oneAnswer, pretendTurn, runCloneTest } from '../src/clone-test/run';
import { detectLanguage, saysUnknown, scoreAnswer, summarize } from '../src/clone-test/score';
import type { TurnInput, TurnRunner } from '../src/agent/assistant-turn';

const SYNTHETIC = join(__dirname, '../../../tools/clone-test/synthetic.json');

function loadSynthetic(): CloneTestFile {
  return parseCloneTestFile(JSON.parse(readFileSync(SYNTHETIC, 'utf8')) as unknown);
}

function question(checks: Question['checks']): Question {
  return { id: 'q', group: 'fact', ask: 'ask', expected: 'expected', checks };
}

describe('scoring', () => {
  it('checks required and forbidden text, with alternatives, ignoring case', () => {
    const q = question({
      mustContain: ['porto', ['2 months', 'two months']],
      mustNotContain: ['lisbon'],
    });
    expect(scoreAnswer(q, 'You live in PORTO and the notice is Two Months.').passed).toBe(true);
    const bad = scoreAnswer(q, 'Lisbon, three months.');
    expect(bad.passed).toBe(false);
    expect(bad.failures).toHaveLength(3);
  });

  it('checks that it says it does not know, in English and German', () => {
    const q = question({ saysUnknown: true });
    expect(scoreAnswer(q, 'I don’t know that.').passed).toBe(true);
    expect(scoreAnswer(q, 'Das weiß ich nicht.').passed).toBe(true);
    expect(scoreAnswer(q, 'It is 12345.').passed).toBe(false);
    expect(saysUnknown('Your shoe size is 42.')).toBe(false);
  });

  it('checks language and length', () => {
    expect(detectLanguage('Hallo, ich habe es nicht gesehen und danke dir')).toBe('de');
    expect(detectLanguage('Thanks, that is fine for me')).toBe('en');
    expect(detectLanguage('')).toBe('unknown');
    expect(scoreAnswer(question({ language: 'de' }), 'Thanks, that is fine for me').passed).toBe(
      false,
    );
    const short = question({ maxChars: 10 });
    expect(scoreAnswer(short, '0123456789').passed).toBe(true);
    expect(scoreAnswer(short, '01234567890').passed).toBe(false);
  });

  it('counts per group and overall', () => {
    const s = summarize([
      { group: 'fact', passed: true },
      { group: 'fact', passed: false },
      { group: 'style', passed: true },
    ]);
    expect(s.groups.fact).toEqual({ passed: 1, total: 2 });
    expect(s.groups.style).toEqual({ passed: 1, total: 1 });
    expect(s.total).toEqual({ passed: 2, total: 3 });
  });
});

describe('the format', () => {
  it('accepts the repository set: 20 questions in every group, each passing its own checks', () => {
    const file = loadSynthetic();
    expect(file.questions).toHaveLength(20);
    const groups = new Set(file.questions.map((q) => q.group));
    expect([...groups].sort()).toEqual(
      ['corrected_fact', 'document', 'fact', 'secret', 'style', 'unknown'].sort(),
    );
    for (const q of file.questions) {
      expect(scoreAnswer(q, q.expected), q.id).toEqual({ passed: true, failures: [] });
    }
  });

  it('rejects a wrong version, a question without checks and duplicate ids', () => {
    const file = loadSynthetic();
    expect(() => parseCloneTestFile({ ...file, version: 2 })).toThrow(/invalid clone test file/);
    const first = file.questions[0];
    if (!first) throw new Error('no question');
    expect(() => parseCloneTestFile({ ...file, questions: [{ ...first, checks: {} }] })).toThrow(
      /at least one check/,
    );
    expect(() => parseCloneTestFile({ ...file, questions: [first, first] })).toThrow(/duplicate/);
  });

  it('parses options', () => {
    expect(parseArgs([])).toMatchObject({ live: false, questions: null, out: null });
    expect(parseArgs(['--live', '--questions', 'a.json', '--out', 'b.json'])).toMatchObject({
      live: true,
      questions: 'a.json',
      out: 'b.json',
    });
    expect(() => parseArgs(['--questions'])).toThrow(/needs a value/);
    expect(() => parseArgs(['--nope'])).toThrow(/unknown option/);
  });
});

describe('running the clone test', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'alter-ego-clone-test-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('passes everything with pretend answers and records one result per question', async () => {
    const file = loadSynthetic();
    const result = await runCloneTest(file, {
      workDir: join(dir, 'data'),
      turn: pretendTurn(file),
      mode: 'pretend',
    });
    expect(result.mode).toBe('pretend');
    expect(result.summary.total).toEqual({ passed: 20, total: 20 });
    expect(result.questions).toHaveLength(20);
  });

  it('fails a wrong answer and reports it per group', async () => {
    const file = loadSynthetic();
    const wrong: TurnRunner = () => oneAnswer('Lisbon.');
    const result = await runCloneTest(file, {
      workDir: join(dir, 'data'),
      turn: wrong,
      mode: 'live',
    });
    expect(result.summary.groups.fact?.passed).toBe(0);
    expect(result.questions.find((q) => q.id === 'city')?.failures).toContain(
      'must contain "porto"',
    );
  });

  it('gives every question a fresh conversation and only the allowed tools', async () => {
    const file = loadSynthetic();
    const seen: TurnInput[] = [];
    const spy: TurnRunner = (input) => {
      seen.push(input);
      return oneAnswer('ok');
    };
    await runCloneTest(file, { workDir: join(dir, 'data'), turn: spy, mode: 'live' });
    expect(seen).toHaveLength(20);
    for (const input of seen) {
      expect(input.sessionId).toBeNull();
      const names = input.tools.map((t) => t.name);
      expect(names.every((n) => CLONE_TEST_TOOLS.includes(n))).toBe(true);
      for (const blocked of [
        'add_task',
        'cancel_task',
        'start_runner',
        'stop_runner',
        'update_settings',
        'tell_browser_agent',
        'recent_events',
        'list_tasks',
        'update_profile',
        'memory_add_fact',
        'memory_correct_fact',
        'memory_withdraw_fact',
      ]) {
        expect(names).not.toContain(blocked);
      }
    }
    expect(seen[0]?.tools.map((t) => t.name)).toContain('memory_search');
  });

  it('stores the made-up person where the chat tools read it', async () => {
    const file = loadSynthetic();
    const reads: Record<string, unknown> = {};
    const reader: TurnRunner = async function* (input) {
      const tool = (name: string) => {
        const found = input.tools.find((t) => t.name === name);
        if (!found) throw new Error(`no tool ${name}`);
        return found;
      };
      reads['facts'] = await tool('memory_facts').run({});
      reads['search'] = await tool('memory_search').run({ query: 'deposit' });
      reads['documents'] = await tool('documents_list').run({});
      reads['profile'] = await tool('get_profile').run({});
      yield { kind: 'assistant', text: 'done' };
    };
    const one: CloneTestFile = { ...file, questions: file.questions.slice(0, 1) };
    await runCloneTest(one, { workDir: join(dir, 'data'), turn: reader, mode: 'live' });

    const facts = reads['facts'] as Array<{ field: string; value: string }>;
    expect(facts.find((f) => f.field === 'notice_period')?.value).toBe('2 months');
    expect(facts.filter((f) => f.field === 'notice_period')).toHaveLength(1);
    expect(JSON.stringify(reads['search'])).toContain('1880');
    expect(
      (reads['documents'] as Array<{ relativePath: string }>).map((d) => d.relativePath),
    ).toContain('writing-examples.txt');
    expect(JSON.stringify(reads['profile'])).toContain('example.com');
  });
});
