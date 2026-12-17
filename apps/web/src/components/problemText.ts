import type { ProblemSource, ProblemView } from '@alter-ego/shared';

export const SOURCE_WORDS: Readonly<Record<ProblemSource, string>> = {
  server: 'Server',
  page: 'Page',
  agent: 'Expert at work',
};

export type ProblemFilter = 'all' | ProblemSource;

export function shownProblems(all: readonly ProblemView[], filter: ProblemFilter): ProblemView[] {
  return all.filter((p) => filter === 'all' || p.source === filter);
}

/** Text to paste for whoever fixes it. */
export function problemReport(list: readonly ProblemView[]): string {
  return list
    .map((p) =>
      [
        `[${SOURCE_WORDS[p.source]}] ${p.message}`,
        `${p.count} time${p.count === 1 ? '' : 's'}, first ${p.firstAt}, last ${p.lastAt}${p.where === null ? '' : `, in ${p.where}`}`,
        ...(p.detail === null ? [] : [p.detail]),
      ].join('\n'),
    )
    .join('\n\n');
}
