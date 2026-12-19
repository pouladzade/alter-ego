import { describe, expect, it } from 'vitest';
import type { AgentEvent, AgentTask } from '@alter-ego/shared';
import type { RunnerStatus } from '../api/agent';
import { coreState, FAILURE_WINDOW_MS, REPLY_WAIT_MS, toolWords } from './cortexState';
import type { CoreInput } from './cortexState';

const NOW = Date.parse('2026-12-17T12:00:00.000Z');

function event(overrides: Partial<AgentEvent>): AgentEvent {
  return {
    id: 1,
    taskId: null,
    at: new Date(NOW - 1000).toISOString(),
    type: 'status',
    text: 'step',
    data: null,
    ...overrides,
  };
}

function task(overrides: Partial<AgentTask>): AgentTask {
  return {
    id: 't1',
    kind: 'linkedin_search',
    status: 'succeeded',
    payload: {},
    result: null,
    error: null,
    createdAt: new Date(NOW - 60_000).toISOString(),
    startedAt: null,
    finishedAt: new Date(NOW - 30_000).toISOString(),
    ...overrides,
  };
}

const idle: RunnerStatus = { state: 'idle', taskId: null };
const running: RunnerStatus = { state: 'running', taskId: 't1' };

function input(overrides: Partial<CoreInput> = {}): CoreInput {
  return {
    events: [],
    runner: idle,
    tasks: [],
    pendingApprovals: 0,
    stoppedReason: null,
    worker: null,
    voice: null,
    now: NOW,
    ...overrides,
  };
}

describe('coreState', () => {
  it('is ready when connected and there is nothing to do', () => {
    const snapshot = coreState(input());
    expect(snapshot.mood).toBe('ready');
    expect(snapshot.label).toBe('Ready');
    expect(snapshot.waiting).toBe(0);
  });

  it('is not connected when the runner status is unavailable, even while the microphone is on', () => {
    expect(coreState(input({ runner: null })).mood).toBe('offline');
    expect(coreState(input({ runner: null, voice: 'listening' })).mood).toBe('offline');
    expect(coreState(input({ runner: null })).label).toBe('Not connected');
  });

  it('follows the voice code', () => {
    expect(coreState(input({ voice: 'listening' })).mood).toBe('listening');
    expect(coreState(input({ voice: 'speaking' })).mood).toBe('speaking');
    expect(coreState(input({ voice: 'listening', runner: running })).mood).toBe('listening');
  });

  it('says when it goes on by itself while it rests', () => {
    const until = new Date(NOW + 600_000).toISOString();
    const snapshot = coreState(
      input({ runner: { state: 'running', taskId: null, resting: { why: 'break', until } } }),
    );
    expect(snapshot.label).toBe('On a break');
    expect(snapshot.detail).toContain('Goes on by itself at');
    expect(snapshot.mood).toBe('ready');
  });

  it('leaves a failure behind once the owner starts a new conversation', () => {
    const failed = task({
      status: 'failed',
      error: 'Not sent.',
      finishedAt: new Date(NOW - 60_000).toISOString(),
    });
    expect(coreState(input({ tasks: [failed] })).mood).toBe('problem');
    const mark = event({
      type: 'status',
      text: 'New conversation.',
      data: { fresh: true },
      at: new Date(NOW - 30_000).toISOString(),
    });
    expect(coreState(input({ tasks: [failed], events: [mark] })).mood).toBe('ready');
  });

  it('puts a question to the owner before the work of the run', () => {
    const asked = task({
      status: 'running',
      question: { id: 'q', text: 'Human?', askedAt: '', until: '' },
    });
    const snapshot = coreState(
      input({
        runner: running,
        tasks: [asked],
        events: [event({ type: 'tool', text: 'memory_facts', taskId: 't1' })],
      }),
    );
    expect(snapshot.mood).toBe('needs');
    expect(snapshot.label).toBe('Asks you');
    expect(snapshot.waiting).toBe(1);
  });

  it('is working during a tool call and points at the area of the tool', () => {
    const snapshot = coreState(
      input({
        runner: running,
        events: [event({ type: 'tool', text: 'memory_facts', taskId: 't1' })],
      }),
    );
    expect(snapshot.mood).toBe('working');
    expect(snapshot.pathwayArea).toBe('knowledge');
    expect(snapshot.detail).toBe('Knowledge · Looking in memory');
    expect(snapshot.toolWords).toBe('Looking in memory');
  });

  it('points a browser tool at the experts area and a task tool at the control area', () => {
    const browser = coreState(
      input({
        runner: running,
        events: [event({ type: 'tool', text: 'playwright__browser_click', taskId: 't1' })],
      }),
    );
    expect(browser.pathwayArea).toBe('experts');
    const tasks = coreState(
      input({
        runner: running,
        events: [event({ type: 'tool', text: 'list_tasks', taskId: 't1' })],
      }),
    );
    expect(tasks.pathwayArea).toBe('control');
  });

  it('says that tasks wait for Start instead of claiming there is nothing to do', () => {
    expect(coreState(input({})).detail).toBe('Connected, nothing to do.');
    const waiting = coreState(input({ tasks: [task({ status: 'queued' })] }));
    expect(waiting.mood).toBe('ready');
    expect(waiting.detail).toBe('1 task waits. Press Start when you are ready.');
  });

  it('names the expert at work', () => {
    const snapshot = coreState(
      input({
        runner: running,
        worker: 'Jobs',
        events: [event({ type: 'tool', text: 'playwright__browser_click', taskId: 't1' })],
      }),
    );
    expect(snapshot.detail).toBe('Jobs · Clicking');
  });

  it('lights nothing for an unknown tool', () => {
    const snapshot = coreState(
      input({
        runner: running,
        events: [event({ type: 'tool', text: 'something_else', taskId: 't1' })],
      }),
    );
    expect(snapshot.mood).toBe('working');
    expect(snapshot.pathwayArea).toBeNull();
  });

  it('is thinking while a run waits for the next step', () => {
    expect(coreState(input({ runner: running })).mood).toBe('thinking');
    const afterResult = coreState(
      input({
        runner: running,
        events: [
          event({ id: 1, type: 'tool', text: 'memory_facts', taskId: 't1' }),
          event({ id: 2, type: 'tool_result', text: 'done', taskId: 't1' }),
        ],
      }),
    );
    expect(afterResult.mood).toBe('thinking');
  });

  it('is a problem when the run ends in an error', () => {
    const snapshot = coreState(
      input({
        runner: running,
        events: [event({ type: 'error', text: 'Chrome disconnected', taskId: 't1' })],
      }),
    );
    expect(snapshot.mood).toBe('problem');
    expect(snapshot.detail).toBe('Chrome disconnected');
  });

  it('shows the stop request in words and does not call it idle', () => {
    const snapshot = coreState(input({ runner: { state: 'stopping', taskId: 't1' } }));
    expect(snapshot.label).toBe('Stop requested');
    expect(snapshot.mood).toBe('working');
  });

  it('is thinking while a message to the agent has no answer yet, but not forever', () => {
    const asked = event({ type: 'owner', text: 'hello', at: new Date(NOW - 5_000).toISOString() });
    expect(coreState(input({ events: [asked] })).mood).toBe('thinking');
    const answered = event({ id: 2, type: 'assistant', text: 'hi' });
    expect(coreState(input({ events: [asked, answered] })).mood).toBe('ready');
    const old = event({ type: 'owner', at: new Date(NOW - REPLY_WAIT_MS - 1000).toISOString() });
    expect(coreState(input({ events: [old] })).mood).toBe('ready');
  });

  it('is a problem when the newest finished task failed recently', () => {
    const failed = task({ status: 'failed', error: 'Page did not load' });
    const snapshot = coreState(input({ tasks: [failed] }));
    expect(snapshot.mood).toBe('problem');
    expect(snapshot.detail).toBe('Page did not load');
  });

  it('forgets a failure after the window and after a later success', () => {
    const stale = task({
      status: 'failed',
      finishedAt: new Date(NOW - FAILURE_WINDOW_MS - 1000).toISOString(),
    });
    expect(coreState(input({ tasks: [stale] })).mood).toBe('ready');
    const failed = task({
      id: 'a',
      status: 'failed',
      finishedAt: new Date(NOW - 50_000).toISOString(),
    });
    const fixed = task({
      id: 'b',
      status: 'succeeded',
      finishedAt: new Date(NOW - 10_000).toISOString(),
    });
    expect(coreState(input({ tasks: [failed, fixed] })).mood).toBe('ready');
  });

  it('is a problem when the agent stopped itself with a reason', () => {
    const snapshot = coreState(input({ stoppedReason: 'The site showed a warning.' }));
    expect(snapshot.mood).toBe('problem');
    expect(snapshot.detail).toContain('warning');
  });

  it('needs you for pending approvals and unclear results, with a real count', () => {
    const unclear = task({ effectState: 'unknown' });
    const snapshot = coreState(input({ pendingApprovals: 2, tasks: [unclear] }));
    expect(snapshot.mood).toBe('needs');
    expect(snapshot.waiting).toBe(3);
    expect(snapshot.detail).toBe('Waiting for you: 2 approvals and 1 unclear result.');
    expect(coreState(input({ pendingApprovals: 1 })).detail).toBe('Waiting for you: 1 approval.');
  });

  it('counts tasks a rule holds until the owner says OK', () => {
    const asking = task({
      id: 'a',
      status: 'queued',
      finishedAt: null,
      held: { kind: 'ask', sentence: 'Asks first.' },
    });
    const limit = task({
      id: 'b',
      status: 'queued',
      finishedAt: null,
      held: { kind: 'limit', sentence: 'Used up.' },
    });
    const allowed = task({
      id: 'c',
      status: 'queued',
      finishedAt: null,
      held: { kind: 'ask', sentence: 'Asks first.' },
      approvedAt: new Date(NOW).toISOString(),
    });
    const snapshot = coreState(input({ tasks: [asking, limit, allowed], pendingApprovals: 1 }));
    expect(snapshot.waiting).toBe(2);
    expect(snapshot.mood).toBe('needs');
    expect(snapshot.detail).toBe('Waiting for you: 1 approval and 1 task to allow.');
  });

  it('shows no count when neither approvals nor tasks are known', () => {
    const snapshot = coreState(input({ pendingApprovals: null, tasks: null }));
    expect(snapshot.waiting).toBeNull();
    expect(snapshot.mood).toBe('ready');
  });

  it('keeps showing the live run while something waits', () => {
    const snapshot = coreState(input({ runner: running, pendingApprovals: 1 }));
    expect(snapshot.mood).toBe('thinking');
    expect(snapshot.waiting).toBe(1);
  });
});

describe('toolWords', () => {
  it('turns tool names into plain words', () => {
    expect(toolWords('playwright__browser_navigate')).toBe('Opening a page');
    expect(toolWords('playwright__browser_click')).toBe('Clicking');
    expect(toolWords('playwright__browser_fill_form')).toBe('Filling in a form');
    expect(toolWords('playwright__browser_type')).toBe('Filling in a form');
    expect(toolWords('playwright__browser_snapshot')).toBe('Reading the page');
    expect(toolWords('memory_search')).toBe('Looking in memory');
    expect(toolWords('documents_list')).toBe('Looking through documents');
  });

  it('says "Using a tool" for anything unknown and never shows a raw name', () => {
    for (const name of [
      'something_else',
      '',
      '  ',
      'playwright__browser_unheard_of',
      'mcp__x__y',
    ]) {
      expect(toolWords(name)).toBe('Using a tool');
    }
  });

  it('shows no raw tool name in the core text', () => {
    const snapshot = coreState(
      input({
        runner: running,
        events: [event({ type: 'tool', text: 'playwright__browser_navigate', taskId: 't1' })],
      }),
    );
    expect(snapshot.detail).toBe('Experts · Opening a page');
    expect(snapshot.detail).not.toContain('playwright');
  });
});
