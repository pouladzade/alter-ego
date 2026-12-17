import { useEffect, useMemo, useRef, useState } from 'react';
import type { AgentEvent } from '@alter-ego/shared';
import { EventRow } from './EventRow';
import { errorCount, isNearBottom } from './useAgentEvents';

type Filter = 'all' | 'errors';

interface ActivityLogProps {
  events: AgentEvent[];
  streaming: boolean;
  feedError: string | null;
}

/** Every step of the agent as it happens, with errors clearly visible. */
export function ActivityLog({ events, streaming, feedError }: ActivityLogProps) {
  const [filter, setFilter] = useState<Filter>('all');
  const [atBottom, setAtBottom] = useState(true);
  const logRef = useRef<HTMLDivElement | null>(null);

  const visible = useMemo(
    () => (filter === 'errors' ? events.filter((e) => e.type === 'error') : events),
    [events, filter],
  );
  const errors = errorCount(visible);

  const onScroll = () => {
    const el = logRef.current;
    if (el) {
      setAtBottom(isNearBottom(el));
    }
  };

  // Follow new rows unless the owner scrolled up.
  useEffect(() => {
    const el = logRef.current;
    if (el && atBottom) {
      el.scrollTop = el.scrollHeight;
    }
  }, [visible, atBottom]);

  const jumpToLatest = () => {
    const el = logRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
      setAtBottom(true);
    }
  };

  return (
    <section className="panel live" aria-label="Live agent activity">
      <div className="live-top">
        <div className="panel-heading">
          <h2>Every step</h2>
          {errors > 0 && (
            <span
              className="ag-live-errbadge"
              aria-label={`${errors} error${errors === 1 ? '' : 's'} shown`}
            >
              {errors}
            </span>
          )}
        </div>
        <div className="filter" role="group" aria-label="Filter activity">
          <button
            type="button"
            className="btn"
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            All
          </button>
          <button
            type="button"
            className="btn"
            aria-pressed={filter === 'errors'}
            onClick={() => setFilter('errors')}
          >
            Errors only
          </button>
        </div>
      </div>

      {!streaming && feedError && (
        <p className="ag-live-note" role="status">
          {feedError}
        </p>
      )}

      <div className="ag-live-scroll">
        {visible.length === 0 ? (
          <p className="ag-empty">
            {events.length === 0
              ? 'Nothing yet. When the agent starts, every step shows up here.'
              : 'No errors in the current window.'}
          </p>
        ) : (
          <div
            className="ag-live-log"
            ref={logRef}
            role="log"
            aria-live="polite"
            aria-label="Agent activity timeline"
            onScroll={onScroll}
          >
            {visible.map((event) => (
              <EventRow key={event.id} event={event} />
            ))}
          </div>
        )}
        {visible.length > 0 && !atBottom && (
          <button type="button" className="ag-live-jump" onClick={jumpToLatest}>
            Jump to latest
          </button>
        )}
      </div>
    </section>
  );
}
