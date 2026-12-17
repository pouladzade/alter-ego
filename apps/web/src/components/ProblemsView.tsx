import { useState } from 'react';
import type { JSX } from 'react';
import type { ProblemView } from '@alter-ego/shared';
import { fetchProblems, markProblemsSeen } from '../api/problems';
import { Failure, Loading } from '../experts/ExpertTabs';
import { errorText, useLoad } from '../experts/useLoad';
import { SOURCE_WORDS, problemReport, shownProblems } from './problemText';
import type { ProblemFilter } from './problemText';

const FILTERS: readonly (readonly [ProblemFilter, string])[] = [
  ['all', 'All'],
  ['agent', 'Experts'],
  ['server', 'Server'],
  ['page', 'Page'],
];

/** Everything that went wrong in the last two weeks, with a text to pass on. */
export function ProblemsView(): JSX.Element {
  const { result, reload, set } = useLoad(fetchProblems, 'problems');
  const [filter, setFilter] = useState<ProblemFilter>('all');
  const [note, setNote] = useState<string | null>(null);

  if (result.state === 'loading') return <Loading what="problems" />;
  if (result.state === 'error') return <Failure message={result.message} onRetry={reload} />;
  const shown = shownProblems(result.data, filter);

  const copy = (list: readonly ProblemView[]): void => {
    navigator.clipboard.writeText(problemReport(list)).then(
      () => setNote('Copied.'),
      () => setNote('It could not be copied.'),
    );
  };
  const seen = (): void => {
    markProblemsSeen().then(set, (error: unknown) => setNote(errorText(error)));
  };

  return (
    <div className="view">
      <div className="toolbar">
        <div className="filter" role="group" aria-label="Show problems of">
          {FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="btn"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="btn" onClick={reload}>
          Refresh
        </button>
        <button type="button" className="btn" onClick={() => copy(shown)} disabled={!shown.length}>
          Copy all
        </button>
        <button type="button" className="btn" onClick={seen} disabled={!shown.some((p) => p.fresh)}>
          Mark as seen
        </button>
        <span className="muted" role="status">
          {note}
        </span>
      </div>
      <section className="panel">
        {shown.length === 0 ? (
          <p className="empty">No problems in the last two weeks.</p>
        ) : (
          <ul className="list">
            {shown.map((problem) => (
              <li key={problem.id} className="list-row">
                <span className="row-title problem-message">{problem.message}</span>
                <span className="row-sub">
                  {problem.fresh && <span className="chip failed">New</span>}{' '}
                  {SOURCE_WORDS[problem.source]} · {problem.count}{' '}
                  {problem.count === 1 ? 'time' : 'times'} · last{' '}
                  <time dateTime={problem.lastAt}>{new Date(problem.lastAt).toLocaleString()}</time>
                  {problem.where === null ? '' : ` · ${problem.where}`}
                </span>
                {problem.detail !== null && (
                  <details>
                    <summary>Technical details</summary>
                    <pre className="ag-lv-pre">{problem.detail}</pre>
                  </details>
                )}
                <span>
                  <button type="button" className="btn" onClick={() => copy([problem])}>
                    Copy
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="muted">
        This stays on your computer. Email addresses, keys and the ends of web addresses are taken
        out before something is written down.
      </p>
    </div>
  );
}
