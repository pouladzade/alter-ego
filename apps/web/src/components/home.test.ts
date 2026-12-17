import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '@alter-ego/shared';
import { conversationOf, latestExchange } from './conversation';
import { MAX_SPOTS, spotsFor, STAGE_H, STAGE_W } from './orbit';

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

describe('latestExchange', () => {
  it('starts at the newest question', () => {
    const talk = [
      event({ type: 'owner', text: 'a' }),
      event({ type: 'assistant', text: 'b' }),
      event({ type: 'owner', text: 'c' }),
      event({ type: 'assistant', text: 'd' }),
    ];
    expect(latestExchange(talk).map((e) => e.text)).toEqual(['c', 'd']);
    expect(latestExchange([])).toEqual([]);
  });
});

describe('spotsFor', () => {
  it('puts two experts left and right of the core', () => {
    const [first, second] = spotsFor(2);
    expect(first?.[0]).toBeLessThan(STAGE_W / 2);
    expect(second?.[0]).toBeGreaterThan(STAGE_W / 2);
    expect(first?.[1]).toBe(second?.[1]);
  });

  it('keeps every place on the stage and apart for any number of experts', () => {
    expect(spotsFor(0)).toEqual([]);
    for (let count = 1; count <= MAX_SPOTS; count++) {
      const spots = spotsFor(count);
      expect(new Set(spots.map(String)).size).toBe(count);
      for (const [x, y] of spots) {
        expect(x).toBeGreaterThan(60);
        expect(x).toBeLessThan(STAGE_W - 60);
        expect(y).toBeGreaterThan(20);
        expect(y).toBeLessThan(STAGE_H - 20);
      }
    }
  });
});
