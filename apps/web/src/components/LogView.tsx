import { useCallback, useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';
import type { LogEntry, LogLevel, LogSource } from '@alter-ego/shared';
import { LOG_SOURCES } from '@alter-ego/shared';
import { fetchLog } from '../api/logs';
import type { LogQueryInput } from '../api/logs';
import { errorText } from '../experts/useLoad';
import {
  LEVEL_CHIP,
  LEVEL_CHOICES,
  LEVEL_WORDS,
  SOURCE_WORDS,
  detailsOf,
  duration,
  keyOf,
  logReport,
  mergeNewer,
  timeOf,
} from './logText';

const PERIODS: readonly (readonly [number, string])[] = [
  [1, 'Last hour'],
  [24, 'Last 24 hours'],
  [168, 'Last 7 days'],
  [336, 'Last 14 days'],
];
const FOLLOW_MS = 3000;
const PAGE = 300;

/** Everything the app did and noticed, newest first, to look into what went wrong or was slow. */
export function LogView(): JSX.Element {
  const [level, setLevel] = useState<LogLevel>('info');
  const [source, setSource] = useState<LogSource | ''>('');
  const [typed, setTyped] = useState('');
  const [words, setWords] = useState('');
  const [hours, setHours] = useState(24);
  const [follow, setFollow] = useState(true);
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const shown = useRef<LogEntry[]>([]);
  shown.current = entries ?? [];

  // Typing waits for a short pause before it asks.
  useEffect(() => {
    const wait = setTimeout(() => setWords(typed.trim()), 400);
    return () => clearTimeout(wait);
  }, [typed]);

  const query = useCallback(
    (extra: Partial<LogQueryInput>): LogQueryInput => ({
      level,
      ...(source === '' ? {} : { source: [source] }),
      ...(words === '' ? {} : { q: words }),
      since: new Date(Date.now() - hours * 3_600_000).toISOString(),
      limit: PAGE,
      ...extra,
    }),
    [level, source, words, hours],
  );

  const load = useCallback(() => {
    setProblem(null);
    fetchLog(query({})).then(
      (page) => {
        setEntries(page.entries);
        setMore(page.more);
      },
      (error: unknown) => setProblem(errorText(error)),
    );
  }, [query]);

  useEffect(load, [load]);

  useEffect(() => {
    if (!follow) return undefined;
    const tick = setInterval(() => {
      const newest = shown.current[0]?.at;
      // One second back: what was written in the same second as the newest is not lost.
      const since =
        newest === undefined ? undefined : new Date(Date.parse(newest) - 1000).toISOString();
      fetchLog(query(since === undefined ? {} : { since })).then(
        (page) => setEntries((before) => mergeNewer(before ?? [], page.entries)),
        () => undefined,
      );
    }, FOLLOW_MS);
    return () => clearInterval(tick);
  }, [follow, query]);

  const older = (): void => {
    const last = shown.current.at(-1);
    if (!last) return;
    fetchLog(query({ before: last.at })).then(
      (page) => {
        setEntries((before) => [...(before ?? []), ...page.entries]);
        setMore(page.more);
      },
      (error: unknown) => setNote(errorText(error)),
    );
  };

  const copy = (): void => {
    navigator.clipboard.writeText(logReport(shown.current)).then(
      () => setNote('Copied.'),
      () => setNote('It could not be copied.'),
    );
  };

  const toggle = (key: string): void =>
    setOpen((before) => {
      const next = new Set(before);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <div className="view">
      <div className="toolbar">
        <div className="filter" role="group" aria-label="Show">
          {LEVEL_CHOICES.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="btn"
              aria-pressed={level === id}
              onClick={() => setLevel(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="log-field">
          <span className="sr-only">From</span>
          <select value={source} onChange={(e) => setSource(e.target.value as LogSource | '')}>
            <option value="">All parts</option>
            {LOG_SOURCES.map((id) => (
              <option key={id} value={id}>
                {SOURCE_WORDS[id]}
              </option>
            ))}
          </select>
        </label>
        <label className="log-field">
          <span className="sr-only">Period</span>
          <select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            {PERIODS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <input
          type="search"
          className="log-search"
          placeholder="Search"
          aria-label="Search the log"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <button
          type="button"
          className="btn"
          aria-pressed={follow}
          onClick={() => setFollow(!follow)}
        >
          {follow ? 'Following' : 'Follow'}
        </button>
        <button type="button" className="btn" onClick={copy} disabled={!entries?.length}>
          Copy shown
        </button>
        <span className="muted" role="status">
          {note}
        </span>
      </div>

      <section className="panel">
        {problem !== null ? (
          <div className="error-block" role="alert">
            <p>The log could not be read. {problem}</p>
            <button type="button" className="btn" onClick={load}>
              Try again
            </button>
          </div>
        ) : entries === null ? (
          <p className="muted">Reading the log…</p>
        ) : entries.length === 0 ? (
          <p className="empty">Nothing in this period with these choices.</p>
        ) : (
          <ol className="log-list" aria-label="Log, newest first">
            {entries.map((entry) => {
              const key = keyOf(entry);
              const details = detailsOf(entry);
              const isOpen = open.has(key);
              return (
                <li key={key} className={`log-row log-${entry.level}`}>
                  <button
                    type="button"
                    className="log-line"
                    aria-expanded={details ? isOpen : undefined}
                    disabled={!details}
                    onClick={() => toggle(key)}
                  >
                    <time dateTime={entry.at} className="log-time">
                      {timeOf(entry.at)}
                    </time>
                    <span className={`chip ${LEVEL_CHIP[entry.level]}`}>
                      {LEVEL_WORDS[entry.level]}
                    </span>
                    <span className="log-where">
                      {SOURCE_WORDS[entry.source] ?? entry.source} · {entry.area}
                    </span>
                    <span className="log-message">{entry.message}</span>
                    <span className="log-ms">{duration(entry.ms)}</span>
                  </button>
                  {isOpen && details && (
                    <pre className="ag-lv-pre">{JSON.stringify(details, null, 2)}</pre>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {more && (
          <button type="button" className="btn log-older" onClick={older}>
            Show older
          </button>
        )}
      </section>
      <p className="muted">
        This stays on your computer and is deleted after 14 days. Email addresses, keys and the ends
        of web addresses are taken out. What was said and written is in Activity, not here.
      </p>
    </div>
  );
}
