import { useEffect, useMemo, useRef, useState } from 'react';
import type { JSX, KeyboardEvent } from 'react';
import type { AgentEvent } from '@alter-ego/shared';
import { sendAgentChat } from '../api/agent';
import { useSpokenReplies } from '../voice/useSpokenReplies';
import { VoiceDock } from '../voice/VoiceDock';
import { conversationOf, latestExchange } from './conversation';
import { EventRow } from './EventRow';
import { Icon } from './Icon';

const REPLY_LIMIT_MS = 90_000;

/** The one place to talk to the clone: the last exchange and a message box. */
export function Conversation({ events }: { events: AgentEvent[] }): JSX.Element {
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const log = useRef<HTMLDivElement | null>(null);
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const spoken = useSpokenReplies();

  const talk = useMemo(() => conversationOf(events), [events]);
  const latest = useMemo(() => latestExchange(talk), [talk]);
  const shown = all ? talk : latest;
  const earlier = talk.length - latest.length;
  const newest = talk[talk.length - 1]?.id;

  useEffect(() => {
    // The start of the newest message, so a long answer is read from the top.
    const el = log.current;
    const last = el?.lastElementChild;
    if (el && last) {
      el.scrollTop += last.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
    }
  }, [newest, all]);

  /** The clone answers through the event feed; waits for the reply after `sentId`. */
  const waitForReply = async (sentId: number): Promise<string> => {
    const deadline = Date.now() + REPLY_LIMIT_MS;
    while (Date.now() < deadline) {
      const reply = conversationOf(eventsRef.current).find(
        (e) => e.id > sentId && e.type === 'assistant',
      );
      if (reply) return reply.text;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return '';
  };

  const send = async (): Promise<void> => {
    const text = message.trim();
    if (!text || sending) return;
    setSending(true);
    setProblem(null);
    try {
      const sent = await sendAgentChat(text);
      setMessage('');
      void waitForReply(sent.id).then((reply) => spoken.speak(reply));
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
      return await waitForReply(sent.id);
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
      {earlier > 0 && (
        <button type="button" className="btn quiet talk-more" onClick={() => setAll(!all)}>
          {all ? 'Show only the latest' : 'Show earlier messages'}
        </button>
      )}
      {shown.length > 0 && (
        <div className="talk-log" ref={log} role="log" aria-live="polite">
          {shown.map((event) => (
            <EventRow key={event.id} event={event} />
          ))}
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
        />
        <VoiceDock
          compact
          disabled={sending}
          spoken={spoken}
          onSend={sendSpoken}
          onEdit={(text) =>
            setMessage((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text))
          }
        />
        <button
          type="submit"
          className="btn primary talk-send"
          disabled={!message.trim() || sending}
          aria-label={sending ? 'Sending' : 'Send'}
        >
          <Icon name="send" />
        </button>
      </form>
      {problem && (
        <p className="talk-problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
