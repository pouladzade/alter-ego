import { useEffect, useMemo, useRef, useState } from 'react';
import type { AgentEvent } from '@alter-ego/shared';
import { sendAgentChat } from '../api/agent';
import { useSpokenReplies } from '../voice/useSpokenReplies';
import { VoiceDock } from '../voice/VoiceDock';
import { EventRow } from './EventRow';
import { errorCount, isNearBottom } from './useAgentEvents';

type Filter = 'all' | 'errors';

interface AgentLiveProps {
  events: AgentEvent[];
  streaming: boolean;
  feedError: string | null;
}

/**
 * Live panel of the Agent board: a timeline of what the agent is doing (with
 * errors clearly visible) plus a chat box to talk to it. Events arrive from the
 * shared event feed owned by the board (see `useAgentEvents`).
 */
export function AgentLive({ events, streaming, feedError }: AgentLiveProps) {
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

  const eventsRef = useRef(events);
  eventsRef.current = events;
  const spoken = useSpokenReplies();

  /** The agent answers through the event feed; wait (up to 90 seconds) for the reply after `sentId`. */
  const waitForReply = async (sentId: number): Promise<string> => {
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const reply = eventsRef.current.find((e) => e.id > sentId && e.type === 'assistant');
      if (reply) return reply.text;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return '';
  };

  const send = async () => {
    const text = message.trim();
    if (!text || sending) {
      return;
    }
    setSending(true);
    setChatError(null);
    try {
      const sent = await sendAgentChat(text);
      setMessage('');
      // Typed messages are read aloud too when "Read replies aloud" is on.
      if (spoken.enabled) void waitForReply(sent.id).then((reply) => spoken.speak(reply));
    } catch (err) {
      setChatError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  /**
   * Sends a spoken message. The agent answers later through the event feed, so
   * this waits (up to 90 seconds) for the next assistant event and returns its text.
   */
  const sendSpoken = async (text: string): Promise<string> => {
    setChatError(null);
    let sent;
    try {
      sent = await sendAgentChat(text, 'voice');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : String(err));
      throw err;
    }
    return waitForReply(sent.id);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <section className="panel live" aria-label="Live agent activity">
      <div className="live-top">
        <div className="panel-heading">
          <h2>Live</h2>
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
          <button type="submit" className="btn primary" disabled={!message.trim() || sending}>
            {sending ? 'Sending…' : 'Send'}
          </button>
        </div>
        <VoiceDock
          disabled={sending}
          spoken={spoken}
          onSend={sendSpoken}
          onEdit={(text) =>
            setMessage((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text))
          }
        />
        {chatError && (
          <p className="ag-live-chat-error" role="alert">
            {chatError}
          </p>
        )}
      </form>
    </section>
  );
}
