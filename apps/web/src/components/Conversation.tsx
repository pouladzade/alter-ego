import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { JSX, KeyboardEvent } from 'react';
import type { AgentEvent } from '@alter-ego/shared';
import { sendAgentChat, startNewConversation } from '../api/agent';
import { useCore } from '../core/CoreContext';
import { useSpokenReplies } from '../voice/useSpokenReplies';
import { VoiceDock } from '../voice/VoiceDock';
import { conversationOf, dayLabel, latestExchangeStart } from './conversation';
import { EventRow } from './EventRow';
import { TaskAttention } from './TaskAttention';
import { askingTasks, questionTasks } from './taskAttention';
import { taskKindName, taskTitle } from './taskDetail';

const REPLY_LIMIT_MS = 90_000;
/** Messages shown at first, and added with each "Show older messages". */
const PAGE = 60;

/** The one place to talk to the clone: the whole conversation and a message box. */
export function Conversation({
  events,
  presses,
  latestOnly = false,
}: {
  events: AgentEvent[];
  /** Presses of the key to talk, in the small window on the desktop. */
  presses?: number;
  /** Home: only the owner's last message and what followed, earlier ones one click away. */
  latestOnly?: boolean;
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
  const start = latestExchangeStart(talk);
  const lastAsked = talk[start]?.id;
  const [earlierOpen, setEarlierOpen] = useState(false);
  // A new message from the owner starts a new exchange: the earlier ones fold again.
  useLayoutEffect(() => setEarlierOpen(false), [lastAsked]);
  const folded = latestOnly && !earlierOpen && start > 0;
  const shown = folded ? talk.slice(start) : talk.slice(-count);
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

  const [starting, setStarting] = useState(false);
  const startOver = async (): Promise<void> => {
    setStarting(true);
    setProblem(null);
    try {
      await startNewConversation();
      setCount(PAGE);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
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
          {folded ? (
            <button
              type="button"
              className="btn quiet talk-more"
              onClick={() => setEarlierOpen(true)}
            >
              Earlier messages
            </button>
          ) : (
            talk.length > shown.length && (
              <button
                type="button"
                className="btn quiet talk-more"
                onClick={() => setCount((n) => n + PAGE)}
              >
                Show older messages
              </button>
            )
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
      <WaitingForYou />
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
      <div className="talk-foot">
        <p className="talk-hint">Press Ctrl+Alt+Space anywhere to talk.</p>
        {talk.length > 0 && (
          <button
            type="button"
            className="btn talk-new"
            disabled={starting}
            onClick={() => void startOver()}
            data-tip="The clone forgets this chat. What it saved in Memory stays."
          >
            New conversation
          </button>
        )}
      </div>
      {problem && (
        <p className="talk-problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}

/**
 * Work that waits for the owner's yes, right above the message box: the full draft and
 * the two answers. The owner's click is the approval; the chat cannot give it.
 */
function WaitingForYou(): JSX.Element | null {
  const { tasks } = useCore();
  const waiting = askingTasks(tasks);
  const asked = questionTasks(tasks);
  if (waiting.length === 0 && asked.length === 0) return null;
  return (
    <section className="talk-waiting" aria-label="Waiting for you">
      {asked.map((task) => (
        <article key={task.id} className="talk-waiting-card" data-question="">
          <h2 className="talk-waiting-title">Asks you: {taskTitle(task) || taskKindName(task)}</h2>
          <TaskAttention task={task} />
        </article>
      ))}
      {waiting.map((task) => (
        <article key={task.id} className="talk-waiting-card">
          <h2 className="talk-waiting-title">
            Waiting for your yes: {taskTitle(task) || taskKindName(task)}
          </h2>
          <TaskAttention task={task} />
        </article>
      ))}
    </section>
  );
}
