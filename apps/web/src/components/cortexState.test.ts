import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '@alter-ego/shared';
import type { RunnerStatus } from '../api/agent';
import { cortexState, domainForTool } from './cortexState';

function event(overrides: Partial<AgentEvent>): AgentEvent {
  return {
    id: 1,
    taskId: null,
    at: '2026-12-16T10:00:00.000Z',
    type: 'status',
    text: 'step',
    data: null,
    ...overrides,
  };
}

const running: RunnerStatus = { state: 'running', taskId: 't1' };

describe('domainForTool', () => {
  it('maps browser tools to mail-jobs and assistant tools to their domain', () => {
    expect(domainForTool('playwright__browser_navigate')).toBe('mail-jobs');
    expect(domainForTool('memory_add_fact')).toBe('memory');
    expect(domainForTool('documents_list')).toBe('documents');
    expect(domainForTool('cases_list')).toBe('cases');
    expect(domainForTool('list_tasks')).toBe('activity');
    expect(domainForTool('tell_browser_agent')).toBe('chat');
  });

  it('returns null for unknown or empty tool names', () => {
    expect(domainForTool('something_else')).toBeNull();
    expect(domainForTool('')).toBeNull();
    expect(domainForTool('   ')).toBeNull();
  });
});

describe('cortexState', () => {
  it('reports disconnected when the runner status is unavailable', () => {
    expect(cortexState([], null)).toEqual({ kind: 'disconnected', domain: null, detail: '' });
  });

  it('reports the runner states directly when idle or stopping', () => {
    expect(cortexState([], { state: 'idle', taskId: null })).toEqual({
      kind: 'idle',
      domain: null,
      detail: '',
    });
    expect(
      cortexState([event({ type: 'tool', text: 'memory_facts' })], {
        state: 'stopping',
        taskId: 't1',
      }),
    ).toEqual({
      kind: 'stopping',
      domain: null,
      detail: '',
    });
  });

  it('lights no pathway when there are no events', () => {
    expect(cortexState([], running)).toEqual({ kind: 'running', domain: null, detail: '' });
  });

  it('lights a tool pathway toward the mapped domain', () => {
    const snapshot = cortexState(
      [event({ type: 'tool', text: 'documents_list', taskId: 't1' })],
      running,
    );
    expect(snapshot).toEqual({ kind: 'tool-call', domain: 'documents', detail: 'documents_list' });
  });

  it('does not light a pathway for an unknown tool', () => {
    const snapshot = cortexState(
      [event({ type: 'tool', text: 'mystery_tool', taskId: 't1' })],
      running,
    );
    expect(snapshot).toEqual({ kind: 'tool-call', domain: null, detail: 'mystery_tool' });
  });

  it('shows a tool-result trace on the last known tool domain', () => {
    const events = [
      event({ id: 1, type: 'tool', text: 'memory_search', taskId: 't1' }),
      event({ id: 2, type: 'tool_result', text: '3 facts', taskId: 't1' }),
    ];
    expect(cortexState(events, running)).toEqual({
      kind: 'tool-result',
      domain: 'memory',
      detail: '3 facts',
    });
  });

  it('keeps an error marker on the last known tool domain', () => {
    const events = [
      event({ id: 1, type: 'tool', text: 'playwright__browser_click', taskId: 't1' }),
      event({ id: 2, type: 'error', text: 'CAPTCHA shown', taskId: 't1' }),
    ];
    expect(cortexState(events, running)).toEqual({
      kind: 'error',
      domain: 'mail-jobs',
      detail: 'CAPTCHA shown',
    });
  });

  it('ignores events from other tasks', () => {
    const events = [event({ id: 1, type: 'tool', text: 'memory_search', taskId: 'other' })];
    expect(cortexState(events, running)).toEqual({ kind: 'running', domain: null, detail: '' });
  });
});
