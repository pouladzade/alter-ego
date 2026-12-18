import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { JSX, KeyboardEvent } from 'react';
import type { AgentEvent } from '@alter-ego/shared';
import { sendAgentChat } from '../api/agent';
import { useCore } from '../core/CoreContext';
import { useSpokenReplies } from '../voice/useSpokenReplies';
import { VoiceDock } from '../voice/VoiceDock';
import { conversationOf, dayLabel } from './conversation';
import { EventRow } from './EventRow';

const REPLY_LIMIT_MS = 90_000;
/** Messages shown at first, and added with each "Show older messages". */
const PAGE = 60;

/** The one place to talk to the clone: the whole conversation and a message box. */
export function Conversation({
  events,
  presses,
}: {
  events: AgentEvent[];
  /** Presses of the key to talk, in the small window on the desktop. */
  presses?: number;
}): JSX.Element {
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [count, setCount] = useState(PAGE);
  const log = useRef<HTMLDivElement | null>(null);
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const spoken = useSpokenReplies();
  const { allRead } = useCore();

  const talk = useMemo(() => conversationOf(events), [events]);
  const shown = talk.slice(-count);
  const newest = talk[talk.length - 1]?.id;

  useLayoutEffect(() => {
    // The start of the newest message, so a long answer is read from the top.
    const el = log.current;
    const last = el?.lastElementChild;
    if (el && last) {
      el.scrollTop += last.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
    }
  }, [newest]);

  /** The clone answers through the event feed; waits for the reply after `sentId`. */
  const waitForReply = async (sentId: number): Promise<void> => {
    const deadline = Date.now() + REPLY_LIMIT_MS;
    while (Date.now() < deadline) {
      if (conversationOf(eventsRef.current).some((e) => e.id > sentId && e.type === 'assistant')) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  };

  const send = async (): Promise<void> => {
    const text = message.trim();
    if (sending) return;
    // Send with nothing written leads to the box, instead of looking switched off.
    if (!text) {
      document.getElementById('talk-message')?.focus();
      return;
    }
    setSending(true);
    setProblem(null);
    spoken.prepare();
    try {
      await sendAgentChat(text);
      setMessage('');
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  const sendSpoken = async (text: string): Promise<string> => {
    setProblem(null);
    try {
      const sent = await sendAgentChat(text, 'voice');
      await waitForReply(sent.id);
      // Hands-free listens again after this. The app itself reads every message.
      await allRead();
      return '';
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
      throw err;
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <section className="talk" aria-label="Conversation">
      {shown.length > 0 && (
        <div className="talk-log" ref={log} role="log" aria-live="polite" tabIndex={0}>
          {talk.length > shown.length && (
            <button
              type="button"
              className="btn quiet talk-more"
              onClick={() => setCount((n) => n + PAGE)}
            >
              Show older messages
            </button>
          )}
          {shown.map((event, i) => {
            const day = dayLabel(event.at);
            const before = shown[i - 1];
            const newDay = before ? dayLabel(before.at) !== day : day !== 'Today';
            return (
              <Fragment key={event.id}>
                {newDay && <p className="talk-day">{day}</p>}
                <EventRow event={event} />
              </Fragment>
            );
          })}
        </div>
      )}
      <form
        className="talk-form"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label className="sr-only" htmlFor="talk-message">
          Message to your clone
        </label>
        <textarea
          id="talk-message"
          rows={1}
          value={message}
          placeholder="Ask or tell your clone anything"
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={onKeyDown}
          onFocus={spoken.prepare}
        />
        <VoiceDock
          compact
          {...(presses === undefined ? {} : { presses })}
          disabled={sending}
          spoken={spoken}
          onSend={sendSpoken}
          onEdit={(text) =>
            setMessage((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text))
          }
        />
        <button type="submit" className="btn primary talk-send" disabled={sending}>
          {sending ? 'Sending' : 'Send'}
        </button>
      </form>
      <p className="talk-hint">Press Ctrl+Alt+Space anywhere to talk.</p>
      {problem && (
        <p className="talk-problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
