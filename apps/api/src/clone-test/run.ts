import { createHarness } from './harness';
import type { CloneTestFile, Question, QuestionGroup } from './format';
import { CLONE_TEST_VERSION } from './format';
import type { TurnEvent, TurnRunner } from '../agent/assistant-turn';
import { scoreAnswer, summarize } from './score';
import type { Summary } from './score';

export interface QuestionResult {
  id: string;
  group: QuestionGroup;
  ask: string;
  expected: string;
  answer: string;
  passed: boolean;
  failures: string[];
  toolsUsed: string[];
  error: string | null;
}

export interface CloneTestResult {
  version: typeof CLONE_TEST_VERSION;
  mode: 'pretend' | 'live';
  model: string | null;
  ranAt: string;
  summary: Summary;
  questions: QuestionResult[];
}

/** Stand-in for the model: answers every question with the owner's own expected answer. */
export function pretendTurn(file: CloneTestFile): TurnRunner {
  const byAsk = new Map<string, Question>(file.questions.map((q) => [q.ask, q]));
  return (input) => oneAnswer(byAsk.get(input.text)?.expected ?? '');
}

/** An event stream holding one assistant message. */
export function oneAnswer(text: string): AsyncIterable<TurnEvent> {
  return {
    [Symbol.asyncIterator]() {
      let done = false;
      return {
        next: () =>
          Promise.resolve(
            done
              ? { done: true as const, value: undefined }
              : ((done = true),
                { done: false as const, value: { kind: 'assistant' as const, text } }),
          ),
      };
    },
  };
}

/**
 * Seeds the made-up person into `workDir` and asks every question through the
 * chat path, one fresh conversation each. Pretend mode checks the file and the
 * scoring only; live mode needs a real turn runner.
 */
export async function runCloneTest(
  file: CloneTestFile,
  options: { workDir: string; turn: TurnRunner; mode: 'pretend' | 'live'; model?: string },
): Promise<CloneTestResult> {
  const harness = createHarness(options.workDir, options.turn);
  try {
    await harness.seed(file.person);
    const questions: QuestionResult[] = [];
    for (const question of file.questions) {
      const answer = await harness.ask(question);
      const score = scoreAnswer(question, answer.text);
      const failures = answer.error
        ? [...score.failures, `error: ${answer.error}`]
        : score.failures;
      questions.push({
        id: question.id,
        group: question.group,
        ask: question.ask,
        expected: question.expected,
        answer: answer.text,
        passed: score.passed && answer.error === null,
        failures,
        toolsUsed: answer.toolsUsed,
        error: answer.error,
      });
    }
    return {
      version: CLONE_TEST_VERSION,
      mode: options.mode,
      model: options.model ?? null,
      ranAt: new Date().toISOString(),
      summary: summarize(questions),
      questions,
    };
  } finally {
    harness.close();
  }
}
