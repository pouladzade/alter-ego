import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '@alter-ego/shared';
import { unreadCount } from './unread';

const event = (id: number, more: Partial<AgentEvent>): AgentEvent => ({
  id,
  taskId: null,
  at: '2026-12-17T10:00:00.000Z',
  type: 'assistant',
  text: 'x',
  data: null,
  ...more,
});

describe('unreadCount', () => {
  it('counts what the clone said, not the steps of its work or the owner', () => {
    const events = [
      event(1, {}),
      event(2, {}),
      event(3, { taskId: 't1' }),
      event(4, { type: 'owner' }),
      event(5, { type: 'tool' }),
      event(6, {}),
    ];
    expect(unreadCount(events, 1)).toBe(2);
    expect(unreadCount(events, 6)).toBe(0);
  });
});
