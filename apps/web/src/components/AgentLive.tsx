import { useEffect, useMemo, useRef, useState } from 'react';
import type { AgentEvent } from '@alter-ego/shared';
import { sendAgentChat } from '../api/agent';
import { errorCount, isNearBottom, useAgentEvents } from './useAgentEvents';

function timeLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

type Filter = 'all' | 'errors';

/**
 * Live panel of the Agent board: a timeline of what the agent is doing (with
 * errors clearly visible) plus a chat box to talk to it. Events arrive over
 * the SSE stream, with a two-second polling fallback (see `useAgentEvents`).
 */
export function AgentLive() {
  const { events, streaming, error } = useAgentEvents();
  const [filter, setFilter] = useState<Filter>('all');
  const [atBottom, setAtBottom] = useState(true);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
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

  const send = async () => {
    const text = message.trim();
    if (!text || sending) {
      return;
    }
    setSending(true);
    setChatError(null);
    try {
      await sendAgentChat(text);
      setMessage('');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <section className="ag-card ag-live" aria-label="Live agent activity">
      <header className="ag-live-head">
        <h2 className="ag-h">Live</h2>
        {errors > 0 && (
          <span
            className="ag-live-errbadge"
            aria-label={`${errors} error${errors === 1 ? '' : 's'} shown`}
          >
            {errors}
          </span>
        )}
        <div className="ag-live-filters" role="group" aria-label="Timeline filter">
          <button
            type="button"
            className={filter === 'all' ? 'is-active' : ''}
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            All
          </button>
          <button
            type="button"
            className={filter === 'errors' ? 'is-active' : ''}
            aria-pressed={filter === 'errors'}
            onClick={() => setFilter('errors')}
          >
            Errors only
          </button>
        </div>
      </header>

      {!streaming && error && (
        <p className="ag-live-note" role="status">
          {error}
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
              <Row key={event.id} event={event} />
            ))}
          </div>
        )}
        {visible.length > 0 && !atBottom && (
          <button type="button" className="ag-live-jump" onClick={jumpToLatest}>
            Jump to latest
          </button>
        )}
      </div>

      <form
        className="ag-live-chat"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label htmlFor="ag-live-message">Message the agent</label>
        <textarea
          id="ag-live-message"
          rows={3}
          value={message}
          placeholder="Ask or direct the agent here."
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="ag-live-chat-foot">
          <span className="ag-help">Enter sends. Shift+Enter adds a new line.</span>
          <button
            type="submit"
            className="ag-primary ag-live-send"
            disabled={!message.trim() || sending}
          >
            {sending ? 'Sending…' : 'Send'}
          </button>
        </div>
        {chatError && (
          <p className="ag-live-chat-error" role="alert">
            {chatError}
          </p>
        )}
      </form>
    </section>
  );
}

/* -------------------------------- timeline -------------------------------- */

function Row({ event }: { event: AgentEvent }) {
  const time = timeLabel(event.at);
  switch (event.type) {
    case 'owner':
      return (
        <div className="ag-lv-row lv-owner">
          <div className="ag-lv-bubble">
            <p className="ag-lv-text">{event.text}</p>
            <p className="ag-lv-time">{time}</p>
          </div>
        </div>
      );
    case 'assistant':
      return (
        <div className="ag-lv-row lv-assistant">
          <div className="ag-lv-bubble">
            <p className="ag-lv-text">{event.text}</p>
            <p className="ag-lv-time">{time}</p>
          </div>
        </div>
      );
    case 'tool':
      return (
        <div className="ag-lv-row lv-tool">
          <details className="ag-lv-detail">
            <summary>
              <span className="ag-lv-toolname">{event.text}</span>
              <span className="ag-lv-time">{time}</span>
            </summary>
            {event.data !== null && (
              <pre className="ag-lv-pre">{JSON.stringify(event.data, null, 2)}</pre>
            )}
          </details>
        </div>
      );
    case 'tool_result':
      return (
        <div className="ag-lv-row lv-result">
          <details className="ag-lv-detail">
            <summary>
              <span className="ag-lv-resulttext">{event.text}</span>
              <span className="ag-lv-time">{time}</span>
            </summary>
            {event.data !== null && (
              <pre className="ag-lv-pre">{JSON.stringify(event.data, null, 2)}</pre>
            )}
          </details>
        </div>
      );
    case 'status':
      return (
        <div className="ag-lv-row lv-status">
          <span className="ag-lv-statusline">{event.text}</span>
        </div>
      );
    case 'error':
      return (
        <div className="ag-lv-row lv-error" role="alert">
          <p className="ag-lv-errtext">{event.text}</p>
          <p className="ag-lv-time">{time}</p>
        </div>
      );
    default:
      return null;
  }
}
