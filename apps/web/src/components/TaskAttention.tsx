import { useState, type JSX } from 'react';
import type { AgentTask } from '@alter-ego/shared';
import { approveAgentTask, cancelAgentTask, settleAgentTask } from '../api/agent';
import { useCore } from '../core/CoreContext';
import { allowedNote, answerLabels, attentionOf, payloadLines } from './taskAttention';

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
      allowedNote(runner?.state === 'running' && !runner.onlyPlanned),
    );
  const cancel = (): Promise<void> => run(() => cancelAgentTask(task.id), 'Task cancelled.');
  const settle = (sent: boolean): Promise<void> =>
    run(() => settleAgentTask(task.id, sent), 'Thank you. It is settled.');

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
