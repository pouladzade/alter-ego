import { useEffect, useId, useState, type JSX } from 'react';
import type { AgentTask } from '@alter-ego/shared';
import {
  answerAgentQuestion,
  approveAgentTask,
  cancelAgentTask,
  declineAgentQuestion,
  holdAgentQuestion,
  settleAgentTask,
} from '../api/agent';
import { useCore } from '../core/CoreContext';
import { allowedNote, answerLabels, attentionOf, payloadLines, secondsLeft } from './taskAttention';

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * A task that waits for the owner: a rule asks first, a count is used up,
 * it is blocked, or its result is unclear. One small component for the board,
 * the Needs you screen and the expert's Activity tab.
 */
export function TaskAttention(props: {
  task: AgentTask;
  /** Called after the server accepted an answer. */
  onChanged?: () => void;
}): JSX.Element | null {
  const { task } = props;
  const { runner, refresh } = useCore();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const attention = attentionOf(task);

  const run = async (work: () => Promise<unknown>, done: string | null): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      setNote(done);
      await refresh();
      props.onChanged?.();
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
    }
  };
  const allow = (): Promise<void> =>
    run(
      () => approveAgentTask(task.id),
      // The owner's own words go out on the click.
      task.payload['askFirst'] === true
        ? 'Sending now.'
        : allowedNote(runner?.state === 'running' && !runner.onlyPlanned),
    );
  const cancel = (): Promise<void> => run(() => cancelAgentTask(task.id), 'Task cancelled.');
  const settle = (sent: boolean): Promise<void> =>
    run(() => settleAgentTask(task.id, sent), 'Thank you. It is settled.');

  if (attention?.kind === 'question') {
    return (
      <QuestionCard
        key={task.question?.id}
        text={attention.text}
        until={attention.until}
        typing={attention.typing}
        onHold={(typing) => holdAgentQuestion(task.id, typing).then(refresh, () => undefined)}
        busy={busy}
        problem={problem}
        onAnswer={(answer) =>
          run(() => answerAgentQuestion(task.id, answer), 'Sent as you wrote it.')
        }
        onDecline={() => run(() => declineAgentQuestion(task.id), 'Nothing is sent.')}
      />
    );
  }
  if (attention === null && note === null) return null;
  const lines = attention?.kind === 'ask' ? payloadLines(task) : [];
  const answers = answerLabels(task);

  return (
    <div className="task-attention" data-attention={attention?.kind ?? 'done'}>
      {attention?.kind === 'allowed' ? <p className="ta-allowed">You allowed this.</p> : null}
      {attention && 'sentence' in attention ? (
        <p className="ta-sentence">{attention.sentence}</p>
      ) : null}
      {attention?.kind === 'unclear' ? (
        <p className="ta-sentence">
          The final button was pressed, but the result was not seen. Check the site. It will not be
          sent again until you answer.
        </p>
      ) : null}
      {lines.length > 0 ? (
        <dl className="ta-payload" aria-label="What you would allow">
          {lines.map((line) => (
            <div key={line.label}>
              <dt>{line.label}</dt>
              <dd>{line.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div className="ta-actions">
        {attention?.kind === 'ask' ? (
          <>
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void allow()}
            >
              {answers.yes}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void cancel()}>
              {answers.no}
            </button>
          </>
        ) : null}
        {attention?.kind === 'limit' ? (
          <button type="button" className="btn quiet" disabled={busy} onClick={() => void allow()}>
            Do it today anyway
          </button>
        ) : null}
        {attention?.kind === 'blocked' ? (
          <button type="button" className="btn" disabled={busy} onClick={() => void cancel()}>
            Cancel task
          </button>
        ) : null}
        {attention?.kind === 'unclear' ? (
          <>
            <button type="button" className="btn" disabled={busy} onClick={() => void settle(true)}>
              It was sent
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void settle(false)}
            >
              It was not sent
            </button>
          </>
        ) : null}
        <span className="notice" role="status">
          {note ?? ''}
        </span>
      </div>
      {problem ? (
        <p className="error-block" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** Seconds left, read again every quarter second while the card is shown. */
function useSecondsLeft(until: string): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(tick);
  }, []);
  return secondsLeft(until, now);
}

/**
 * Someone asks what only the owner answers, such as whether they deal with a person or a program.
 * The owner's words go out exactly as written. Without an answer in time the clone says truthfully
 * that it is an AI. The question comes from a website, so it is shown as plain text.
 */
function QuestionCard(props: {
  text: string;
  until: string;
  /** The owner is writing: the clone waits for the answer. */
  typing: boolean;
  /** Tells the app the card is on screen (false) or the owner started typing (true). */
  onHold: (typing: boolean) => Promise<void>;
  busy: boolean;
  problem: string | null;
  onAnswer: (answer: string) => Promise<void>;
  onDecline: () => Promise<void>;
}): JSX.Element {
  const [answer, setAnswer] = useState('');
  const [typed, setTyped] = useState(false);
  const left = useSecondsLeft(props.until);
  const fieldId = useId();
  const over = left === 0;
  const { onHold } = props;
  // The short wait counts from when the question is on the screen, not from when it was asked.
  useEffect(() => {
    void onHold(false);
    // Once per question: the card is keyed by the question.
  }, []);
  return (
    <form
      className="task-attention ta-question"
      data-attention="question"
      onSubmit={(event) => {
        event.preventDefault();
        if (answer.trim() !== '') void props.onAnswer(answer);
      }}
    >
      <p className="ta-sentence">Someone asks:</p>
      <blockquote className="ta-asked">{props.text}</blockquote>
      <label className="ta-answer-label" htmlFor={fieldId}>
        Your answer, sent exactly as you write it
      </label>
      <textarea
        id={fieldId}
        className="ta-answer"
        rows={2}
        maxLength={4000}
        value={answer}
        disabled={props.busy || over}
        onChange={(event) => {
          setAnswer(event.target.value);
          if (!typed) {
            setTyped(true);
            void onHold(true);
          }
        }}
        autoFocus
      />
      <p className="ta-countdown" aria-live="polite">
        {over
          ? 'Time is up: your clone says it is an AI.'
          : props.typing || typed
            ? `Your clone waits for your answer (${Math.ceil(left / 60)} min left).`
            : `In ${left} s your clone says it is an AI. Start typing to stop the clock.`}
      </p>
      <div className="ta-actions">
        <button
          type="submit"
          className="btn primary"
          disabled={props.busy || over || answer.trim() === ''}
        >
          Send exactly this
        </button>
        <button
          type="button"
          className="btn"
          disabled={props.busy || over}
          onClick={() => void props.onDecline()}
        >
          Don't answer
        </button>
      </div>
      {props.problem ? (
        <p className="error-block" role="alert">
          {props.problem}
        </p>
      ) : null}
    </form>
  );
}
