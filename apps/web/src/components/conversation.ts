import type { AgentEvent } from '@alter-ego/shared';

/**
 * The talk between the owner and the clone, out of the full event feed. Steps of
 * a task, failed tool calls and messages passed on to the browser are work, not
 * conversation; only the end of the assistant itself is shown as an error.
 */
export function conversationOf(events: readonly AgentEvent[]): AgentEvent[] {
  const fresh = freshStart(events);
  return events.filter((event) => event.id > fresh && isTalk(event));
}

/** Where the owner last started a new conversation; what came before is not shown. 0 when never. */
export function freshStart(events: readonly AgentEvent[]): number {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event?.type === 'status' && event.data?.['fresh'] === true) return event.id;
  }
  return 0;
}

/** Where the latest exchange starts: the owner's last message, or the start when there is none. */
export function latestExchangeStart(talk: readonly AgentEvent[]): number {
  for (let i = talk.length - 1; i >= 0; i -= 1) {
    if (talk[i]?.type === 'owner') return i;
  }
  return 0;
}

export function isTalk(event: AgentEvent): boolean {
  return (
    event.taskId === null &&
    (event.type === 'assistant' ||
      (event.type === 'owner' && event.data?.['relay'] !== true) ||
      (event.type === 'error' && event.text.startsWith('Assistant ')))
  );
}

/** "Today", "Yesterday" or the date, for the line between two days. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const day = new Date(iso);
  const start = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(now) - start(day)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return day.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}
