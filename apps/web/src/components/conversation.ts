import type { AgentEvent } from '@alter-ego/shared';

/**
 * The talk between the owner and the clone, out of the full event feed. Steps of
 * a task, failed tool calls and messages passed on to the browser are work, not
 * conversation; only the end of the assistant itself is shown as an error.
 */
export function conversationOf(events: readonly AgentEvent[]): AgentEvent[] {
  return events.filter(
    (event) =>
      event.taskId === null &&
      (event.type === 'assistant' ||
        (event.type === 'owner' && event.data?.['relay'] !== true) ||
        (event.type === 'error' && event.text.startsWith('Assistant '))),
  );
}

/** The newest question and everything after it; all that Home shows until the owner asks for more. */
export function latestExchange(talk: readonly AgentEvent[]): AgentEvent[] {
  for (let i = talk.length - 1; i >= 0; i--) {
    if (talk[i]?.type === 'owner') return talk.slice(i);
  }
  return talk.slice(-1);
}
