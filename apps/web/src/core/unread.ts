import { useEffect, useRef } from 'react';
import type { AgentEvent } from '@alter-ego/shared';
import { isTalk } from '../components/conversation';

/** What the clone said after the event the owner saw last. */
export function unreadCount(events: readonly AgentEvent[], seenId: number): number {
  return events.filter((e) => e.id > seenId && e.type === 'assistant' && isTalk(e)).length;
}

/** Shows in the title of the browser tab that the clone said something while the owner was away. */
export function useUnreadTitle(events: readonly AgentEvent[]): void {
  const seen = useRef<number | null>(null);
  const title = useRef(document.title);
  useEffect(() => {
    const update = (): void => {
      const last = events.at(-1)?.id;
      if (last !== undefined && (!document.hidden || seen.current === null)) seen.current = last;
      const count = seen.current === null ? 0 : unreadCount(events, seen.current);
      document.title = count === 0 ? title.current : `(${count}) ${title.current}`;
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, [events]);
}
