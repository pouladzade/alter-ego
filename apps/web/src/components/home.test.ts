import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '@alter-ego/shared';
import { conversationOf, dayLabel, latestExchangeStart } from './conversation';

let id = 0;
function event(overrides: Partial<AgentEvent>): AgentEvent {
  id += 1;
  return {
    id,
    taskId: null,
    at: '2026-12-17T10:00:00.000Z',
    type: 'status',
    text: 'text',
    data: null,
    ...overrides,
  };
}

describe('conversationOf', () => {
  it('starts after the last new conversation', () => {
    const talk = conversationOf([
      event({ type: 'owner', text: 'Old question' }),
      event({ type: 'status', text: 'New conversation.', data: { fresh: true } }),
      event({ type: 'assistant', text: 'Old reply that came late', taskId: 't1' }),
      event({ type: 'owner', text: 'New question' }),
    ]);
    expect(talk.map((e) => e.text)).toEqual(['New question']);
  });

  it('keeps the talk and leaves the work out', () => {
    const talk = conversationOf([
      event({ type: 'owner', text: 'Any new mail?' }),
      event({ type: 'tool', text: 'list_tasks' }),
      event({ type: 'error', text: 'A tool call failed' }),
      event({ type: 'owner', text: 'To the browser agent: wait', data: { relay: true } }),
      event({ type: 'assistant', text: 'Two messages.' }),
      event({ type: 'assistant', text: 'Opening the page', taskId: 't1' }),
      event({ type: 'error', text: 'Assistant failed: no connection' }),
    ]);
    expect(talk.map((e) => e.text)).toEqual([
      'Any new mail?',
      'Two messages.',
      'Assistant failed: no connection',
    ]);
  });
});

describe('dayLabel', () => {
  it('names today, yesterday and older days', () => {
    const now = new Date(2026, 11, 17, 9);
    expect(dayLabel(new Date(2026, 11, 17, 0, 5).toISOString(), now)).toBe('Today');
    expect(dayLabel(new Date(2026, 11, 16, 23, 55).toISOString(), now)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 11, 14, 12).toISOString(), now)).toContain('14');
  });
});

describe('latestExchangeStart', () => {
  it("starts at the owner's last message, so Home shows that and what followed", () => {
    const talk = [
      event({ id: 1, type: 'owner', text: 'Find jobs' }),
      event({ id: 2, type: 'assistant', text: 'Found 12' }),
      event({ id: 3, type: 'owner', text: 'Send the email' }),
      event({ id: 4, type: 'assistant', text: 'It waits for your yes' }),
      event({ id: 5, type: 'assistant', text: 'Sent' }),
    ];
    expect(latestExchangeStart(talk)).toBe(2);
    expect(latestExchangeStart(talk.slice(0, 2))).toBe(0);
    // Only answers so far, such as a report: nothing is folded away.
    expect(latestExchangeStart([event({ id: 9, type: 'assistant', text: 'Report' })])).toBe(0);
    expect(latestExchangeStart([])).toBe(0);
  });
});
