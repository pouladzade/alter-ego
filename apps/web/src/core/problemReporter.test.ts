import { describe, expect, it } from 'vitest';
import type { PageProblem } from '@alter-ego/shared';
import { ProblemReporter } from './problemReporter';

function setup() {
  const sent: PageProblem[] = [];
  const server = { up: true };
  const reporter = new ProblemReporter(
    (problem) => {
      if (server.up) sent.push(problem);
      return Promise.resolve(server.up);
    },
    () => '#/control/tasks',
  );
  return { sent, server, reporter };
}

describe('ProblemReporter', () => {
  it('sends what happened and where, and the same thing only once', async () => {
    const { sent, reporter } = setup();
    reporter.report(new TypeError('x is undefined'));
    reporter.report(new TypeError('x is undefined'));
    reporter.report('ResizeObserver loop completed with undelivered notifications.');
    await reporter.flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      message: 'TypeError: x is undefined',
      where: '#/control/tasks',
    });
    expect(sent[0]?.detail).toContain('problemReporter.test');
  });

  it('keeps what could not be sent for later', async () => {
    const { sent, server, reporter } = setup();
    server.up = false;
    reporter.report(new Error('one'));
    reporter.report(new Error('two'));
    await reporter.flush();
    expect(sent).toHaveLength(0);
    server.up = true;
    await reporter.flush();
    expect(sent.map((p) => p.message)).toEqual(['Error: one', 'Error: two']);
  });
});
