import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentEvent, AgentTask } from '@alter-ego/shared';
import { cancelAgentTask, createAgentTask, fetchAgentEvents, settleAgentTask } from '../api/agent';
import { EventRow } from './EventRow';
import {
  assumedAnswers,
  eventCost,
  formatDuration,
  KIND_LABEL,
  resultCards,
  resultRows,
  resultSummary,
  taskRerunInput,
  taskTitle,
} from './taskDetail';

const EVENT_LIMIT = 200;
const POLL_MS = 2000;

interface TaskDetailProps {
  task: AgentTask;
  onClose: () => void;
  onChanged: () => void;
}

/** Local rendering of an ISO timestamp; empty when missing or malformed. */
function localTime(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

/** True for http(s) URLs; payload and result data are untrusted. */
function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

/** Readable text for an untrusted result field; empty when unusable. */
function displayText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

/** Pretty JSON for the collapsed raw result; empty when unrenderable. */
function rawJson(result: Record<string, unknown>): string {
  try {
    return JSON.stringify(result, null, 2);
  } catch {
    return '';
  }
}

/** The apply payload's extra answers as clean text pairs. */
function answerRecord(value: unknown): Record<string, string> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const text = displayText(entry);
    if (text !== '') out[key] = text;
  }
  return out;
}

/** Common card fields shown first; everything else renders as small text. */
const COMMON_FIELDS = [
  'title',
  'company',
  'location',
  'link',
  'from',
  'subject',
  'date',
  'note',
] as const;

function ResultCard({ item }: { item: Record<string, unknown> }) {
  const common: Array<{ key: string; value: string }> = [];
  const seen = new Set<string>();
  for (const key of COMMON_FIELDS) {
    const text = displayText(item[key]);
    if (text === '') continue;
    common.push({ key, value: text });
    seen.add(key);
  }
  const extra = Object.entries(item)
    .filter(([key]) => !seen.has(key))
    .map(([key, value]) => ({ key, value: displayText(value) }))
    .filter((row) => row.value !== '');
  return (
    <div className="ag-rcard">
      {common.map((field) => (
        <div key={field.key}>
          <span className="ag-rcard-field">{field.key}</span>
          <span className="ag-rcard-value">
            {field.key === 'link' && isHttpUrl(field.value) ? (
              <a href={field.value} target="_blank" rel="noopener noreferrer">
                {field.value}
              </a>
            ) : (
              field.value
            )}
          </span>
        </div>
      ))}
      {extra.map((field) => (
        <p className="ag-rcard-extra" key={field.key}>
          <strong>{field.key}</strong> {field.value}
        </p>
      ))}
    </div>
  );
}

/** The "What was asked" block, per kind; null when the payload is empty. */
function Asked({ task }: { task: AgentTask }) {
  const p = task.payload;
  switch (task.kind) {
    case 'linkedin_apply': {
      const url = displayText(p['jobUrl']);
      const title = displayText(p['title']);
      const company = displayText(p['company']);
      const entries = Object.entries(answerRecord(p['answers']));
      if (!url && !title && !company && entries.length === 0) return null;
      return (
        <section className="ag-sec">
          <h3 className="ag-sec-h">What was asked</h3>
          <dl className="ag-kv">
            {url !== '' && (
              <div className="ag-kv-row">
                <dt>Job link</dt>
                <dd>
                  {isHttpUrl(url) ? (
                    <a href={url} target="_blank" rel="noopener noreferrer">
                      {url}
                    </a>
                  ) : (
                    url
                  )}
                </dd>
              </div>
            )}
            {title !== '' && (
              <div className="ag-kv-row">
                <dt>Title</dt>
                <dd>{title}</dd>
              </div>
            )}
            {company !== '' && (
              <div className="ag-kv-row">
                <dt>Company</dt>
                <dd>{company}</dd>
              </div>
            )}
          </dl>
          {entries.length > 0 && (
            <table className="ag-table">
              <thead>
                <tr>
                  <th>Question</th>
                  <th>Your answer</th>
                </tr>
              </thead>
              <tbody>
                {entries.map(([question, answer]) => (
                  <tr key={question}>
                    <td>{question}</td>
                    <td>{answer}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      );
    }
    case 'gmail_send': {
      const to = displayText(p['to']);
      const subject = displayText(p['subject']);
      const body = displayText(p['body']);
      if (!to && !subject && !body) return null;
      return (
        <section className="ag-sec">
          <h3 className="ag-sec-h">What was asked</h3>
          <dl className="ag-kv">
            {to !== '' && (
              <div className="ag-kv-row">
                <dt>To</dt>
                <dd>{to}</dd>
              </div>
            )}
            {subject !== '' && (
              <div className="ag-kv-row">
                <dt>Subject</dt>
                <dd>{subject}</dd>
              </div>
            )}
            {body !== '' && (
              <div className="ag-kv-row">
                <dt>Message</dt>
                <dd>{body}</dd>
              </div>
            )}
          </dl>
        </section>
      );
    }
    case 'linkedin_search': {
      const keywords = displayText(p['keywords']);
      const location = displayText(p['location']);
      const easy =
        typeof p['easyApplyOnly'] === 'boolean' ? (p['easyApplyOnly'] ? 'Yes' : 'No') : '';
      if (!keywords && !location && easy === '') return null;
      return (
        <section className="ag-sec">
          <h3 className="ag-sec-h">What was asked</h3>
          <dl className="ag-kv">
            {keywords !== '' && (
              <div className="ag-kv-row">
                <dt>Keywords</dt>
                <dd>{keywords}</dd>
              </div>
            )}
            {location !== '' && (
              <div className="ag-kv-row">
                <dt>Location</dt>
                <dd>{location}</dd>
              </div>
            )}
            {easy !== '' && (
              <div className="ag-kv-row">
                <dt>Easy Apply only</dt>
                <dd>{easy}</dd>
              </div>
            )}
          </dl>
        </section>
      );
    }
    case 'gmail_read': {
      const query = displayText(p['query']);
      const max = typeof p['maxResults'] === 'number' ? String(p['maxResults']) : '';
      if (!query && max === '') return null;
      return (
        <section className="ag-sec">
          <h3 className="ag-sec-h">What was asked</h3>
          <dl className="ag-kv">
            {query !== '' && (
              <div className="ag-kv-row">
                <dt>Query</dt>
                <dd>{query}</dd>
              </div>
            )}
            {max !== '' && (
              <div className="ag-kv-row">
                <dt>Max messages</dt>
                <dd>{max}</dd>
              </div>
            )}
          </dl>
        </section>
      );
    }
  }
}

/**
 * Right-hand drawer with everything known about one task: identity, timing,
 * what was asked, the result, errors, the activity timeline and the cost.
 * While the task runs the activity list polls every two seconds.
 */
export function TaskDetail({ task, onClose, onChanged }: TaskDetailProps) {
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const lastIdRef = useRef(0);
  const running = task.status === 'running';

  const close = useCallback(() => {
    const strip = document.querySelector<HTMLElement>(`[data-task-strip="${CSS.escape(task.id)}"]`);
    onClose();
    strip?.focus();
  }, [task.id, onClose]);

  // Escape closes the drawer; the strip gets focus back in `close`.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  // Focus moves to Close when the drawer opens.
  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  // Activity timeline: one full load, then two-second polling with `afterId`
  // while the task runs. A status change (finish/cancel) reloads once more and
  // stops. Cleanup clears the pending timer when the drawer closes.
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const record = (fresh: AgentEvent[]) => {
      if (fresh.length === 0) return;
      let max = lastIdRef.current;
      for (const event of fresh) {
        if (event.id > max) max = event.id;
      }
      lastIdRef.current = max;
      setEvents((prev) => {
        const known = new Set(prev.map((event) => event.id));
        const extra = fresh.filter((event) => !known.has(event.id));
        return extra.length === 0 ? prev : [...prev, ...extra];
      });
    };

    const load = async (afterId: number, replace: boolean) => {
      let fresh: AgentEvent[];
      try {
        fresh = await fetchAgentEvents(afterId, { taskId: task.id, limit: EVENT_LIMIT });
      } catch {
        // A failed poll is silent; the next tick (or the parent refresh) retries.
        fresh = [];
      }
      if (disposed) return;
      if (replace) {
        lastIdRef.current = 0;
        setEvents(fresh);
        for (const event of fresh) {
          if (event.id > lastIdRef.current) lastIdRef.current = event.id;
        }
      } else {
        record(fresh);
      }
      if (disposed || !running) return;
      timer = setTimeout(() => void load(lastIdRef.current, false), POLL_MS);
    };

    void load(0, true);
    return () => {
      disposed = true;
      if (timer !== null) clearTimeout(timer);
    };
  }, [task.id, running]);

  const copyId = () => {
    const board = navigator.clipboard;
    if (!board) return;
    void board
      .writeText(task.id)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => setCopied(false));
  };

  const runAgain = async () => {
    const input = taskRerunInput(task);
    if (input === null) return;
    setBusy(true);
    setActionError(null);
    try {
      await createAgentTask(input);
      onChanged();
      close();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    setActionError(null);
    try {
      await cancelAgentTask(task.id);
      onChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const settle = async (sent: boolean) => {
    setBusy(true);
    setActionError(null);
    try {
      await settleAgentTask(task.id, sent);
      onChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const label = KIND_LABEL[task.kind];
  const title = taskTitle(task) || label.name;
  const duration = formatDuration(task.startedAt, task.finishedAt);
  const timingRows = [
    { label: 'Created', value: localTime(task.createdAt) },
    { label: 'Started', value: localTime(task.startedAt) },
    { label: 'Finished', value: localTime(task.finishedAt) },
  ].filter((row) => row.value !== '');

  const summary = resultSummary(task.result);
  const assumed = assumedAnswers(task.result);
  const cards = resultCards(task.result);
  const rows = resultRows(task.result);
  const cost = eventCost(events);
  const errorEvents = events.filter((event) => event.type === 'error');
  const hasResult = task.result !== null && Object.keys(task.result).length > 0;
  const raw = task.result === null ? '' : rawJson(task.result);
  const unclear = task.effectState === 'unknown';
  const canRerun =
    !unclear &&
    (task.status === 'failed' || task.status === 'cancelled') &&
    taskRerunInput(task) !== null;

  return (
    <div className="ag-drawer-veil">
      <div className="ag-drawer" role="dialog" aria-modal="true" aria-labelledby="ag-drawer-title">
        <header className="ag-drawer-head">
          <div className="ag-drawer-head-main">
            <p className="ag-drawer-kind">{label.name}</p>
            <h2 id="ag-drawer-title" className="ag-drawer-title">
              {title}
            </h2>
            <p className="ag-drawer-meta">
              <span className={`ag-chip st-${task.status}`}>{task.status}</span>
              <span className="ag-id">{task.id}</span>
              <button type="button" className="ag-copy" onClick={copyId}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="ag-drawer-close"
            onClick={close}
            aria-label="Close task details"
          >
            ✕
          </button>
        </header>

        <div className="ag-drawer-body">
          <section className="ag-sec">
            <h3 className="ag-sec-h">Timing</h3>
            <dl className="ag-kv">
              {timingRows.map((row) => (
                <div className="ag-kv-row" key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
              {duration !== '' && (
                <div className="ag-kv-row">
                  <dt>Duration</dt>
                  <dd>{duration}</dd>
                </div>
              )}
            </dl>
          </section>

          {unclear && (
            <section className="ag-sec">
              <h3 className="ag-sec-h">Was it sent?</h3>
              <p className="ag-note">
                The final button was pressed, but the result was not seen. Please check the site. It
                will not be sent again until you answer.
              </p>
              <div className="ag-actions">
                <button
                  type="button"
                  className="ag-ghost"
                  disabled={busy}
                  onClick={() => void settle(true)}
                >
                  It was sent
                </button>
                <button
                  type="button"
                  className="ag-ghost"
                  disabled={busy}
                  onClick={() => void settle(false)}
                >
                  It was not sent
                </button>
                {actionError && (
                  <p className="ag-action-error" role="alert">
                    {actionError}
                  </p>
                )}
              </div>
            </section>
          )}

          <Asked task={task} />

          {hasResult && (
            <section className="ag-sec">
              <h3 className="ag-sec-h">Result</h3>
              {summary !== '' && <p className="ag-summary">{summary}</p>}
              {assumed.length > 0 && (
                <div className="ag-assumed">
                  <h4 className="ag-sub-h">Answers the agent chose itself</h4>
                  <p className="ag-note">Check these. They were not in your profile.</p>
                  <table className="ag-table">
                    <thead>
                      <tr>
                        <th>Question</th>
                        <th>Answer</th>
                      </tr>
                    </thead>
                    <tbody>
                      {assumed.map((pair, index) => (
                        <tr key={index}>
                          <td>{pair.question}</td>
                          <td>{pair.answer}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {cards.map((group) => (
                <div className="ag-cards" key={group.key}>
                  <h4 className="ag-sub-h">{group.key}</h4>
                  {group.items.map((item, index) => (
                    <ResultCard item={item} key={index} />
                  ))}
                </div>
              ))}
              {rows.length > 0 && (
                <dl className="ag-kv">
                  {rows.map((row) => (
                    <div className="ag-kv-row" key={row.key}>
                      <dt>{row.key}</dt>
                      <dd>{row.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {raw !== '' && (
                <details className="ag-raw">
                  <summary>Raw result</summary>
                  <pre>{raw}</pre>
                </details>
              )}
            </section>
          )}

          {task.status === 'failed' && task.error && (
            <section className="ag-sec">
              <h3 className="ag-sec-h">Error</h3>
              <pre className="ag-err">{task.error}</pre>
              {errorEvents.length > 0 && (
                <div className="ag-err-events">
                  {errorEvents.map((event) => (
                    <EventRow key={event.id} event={event} />
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="ag-sec">
            <h3 className="ag-sec-h">Activity</h3>
            {events.length === 0 ? (
              <p className="ag-empty">
                {running
                  ? 'No activity recorded yet. Updates every two seconds while the task runs.'
                  : 'No activity recorded for this task.'}
              </p>
            ) : (
              <div className="ag-activity" role="log" aria-live="polite" aria-label="Task activity">
                {events.map((event) => (
                  <EventRow key={event.id} event={event} />
                ))}
              </div>
            )}
          </section>

          {cost > 0 && <p className="ag-cost">Model cost (estimate) ${cost.toFixed(2)}</p>}

          {(canRerun || task.status === 'queued') && (
            <div className="ag-actions">
              {canRerun && (
                <button
                  type="button"
                  className="ag-primary"
                  disabled={busy}
                  onClick={() => void runAgain()}
                >
                  {busy ? 'Running…' : 'Run again'}
                </button>
              )}
              {task.status === 'queued' && (
                <button
                  type="button"
                  className="ag-ghost"
                  disabled={busy}
                  onClick={() => void cancel()}
                >
                  {busy ? 'Cancelling…' : 'Cancel'}
                </button>
              )}
              {actionError && (
                <p className="ag-action-error" role="alert">
                  {actionError}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
