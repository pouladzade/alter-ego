import { describe, expect, it } from 'vitest';
import type { ProblemView } from '@alter-ego/shared';
import { problemReport, shownProblems } from './problemText';

const problem = (more: Partial<ProblemView>): ProblemView => ({
  id: 'a',
  source: 'server',
  message: 'Error: disk full',
  detail: null,
  where: 'GET /api/documents',
  count: 2,
  firstAt: '2026-12-17T08:00:00.000Z',
  lastAt: '2026-12-17T09:00:00.000Z',
  fresh: true,
  ...more,
});

describe('problems', () => {
  it('can be narrowed to where they happened', () => {
    const all = [problem({}), problem({ id: 'b', source: 'page' })];
    expect(shownProblems(all, 'all')).toHaveLength(2);
    expect(shownProblems(all, 'page').map((p) => p.id)).toEqual(['b']);
  });

  it('become a text that says what, how often and where', () => {
    expect(problemReport([problem({ detail: 'at save (store.ts:1)' })])).toBe(
      '[Server] Error: disk full\n2 times, first 2026-12-17T08:00:00.000Z, last 2026-12-17T09:00:00.000Z, in GET /api/documents\nat save (store.ts:1)',
    );
  });
});
