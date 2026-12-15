import { describe, it, expect } from 'vitest';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  AgentEventRepository,
  AgentTaskRepository,
  AuditRepository,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { AgentService } from '../src/agent/agent.service';
import { AgentRunner } from '../src/agent/agent.runner';
import { AssistantService } from '../src/agent/assistant.service';
import { buildAssistantTools } from '../src/agent/assistant-tools';
import type { ToolSpec } from '../src/agent/assistant-tools';
import type { TurnEvent, TurnInput, TurnRunner } from '../src/agent/assistant-turn';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

function setup(turn: TurnRunner = async function* () {}) {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const agent = new AgentService(
    new AgentTaskRepository(db),
    new AgentEventRepository(db),
    new AuditRepository(db),
    () => new Date('2026-12-16T10:00:00.000Z'),
  );
  const runner = new AgentRunner(agent, () => {
    throw new Error('no browser in tests');
  });
  const assistant = new AssistantService(agent, runner, turn);
  const tools = buildAssistantTools(OWNER, agent, runner);
  const tool = (name: string): ToolSpec => {
    const found = tools.find((t) => t.name === name);
    if (!found) throw new Error(`no tool ${name}`);
    return found;
  };
  return { agent, runner, assistant, tool };
}

describe('assistant tools', () => {
  it('reads and updates the profile through the same service as the screen', async () => {
    const { agent, tool } = setup();
    expect(await tool('get_profile').run({})).toEqual({ profile: '' });
    await tool('update_profile').run({ profile: 'work permit = EU Blue Card' });
    expect(agent.getSettings(OWNER).profile).toBe('work permit = EU Blue Card');
    expect(await tool('get_profile').run({})).toEqual({ profile: 'work permit = EU Blue Card' });
  });

  it('queues, lists and cancels tasks and rejects invalid ones', async () => {
    const { agent, tool } = setup();
    const added = (await tool('add_task').run({
      kind: 'gmail_read',
      payload: { query: 'from:ionos', maxResults: 3 },
    })) as { id: string; status: string };
    expect(added.status).toBe('queued');
    expect(agent.list(OWNER)).toHaveLength(1);

    const listed = (await tool('list_tasks').run({ status: 'queued' })) as { id: string }[];
    expect(listed.map((t) => t.id)).toEqual([added.id]);

    await expect(
      Promise.resolve().then(() =>
        tool('add_task').run({
          kind: 'linkedin_apply',
          payload: { jobUrl: 'http://evil.example' },
        }),
      ),
    ).rejects.toThrow(/invalid task/);

    const cancelled = (await tool('cancel_task').run({ id: added.id })) as { status: string };
    expect(cancelled.status).toBe('cancelled');
  });

  it('changes limits and the autopilot switch but never exposes or touches the profile through them', async () => {
    const { agent, tool } = setup();
    agent.updateSettings(OWNER, { profile: 'secret = value' });
    const updated = (await tool('update_settings').run({ dailyCap: 5, paused: true })) as Record<
      string,
      unknown
    >;
    expect(updated['dailyCap']).toBe(5);
    expect(updated['paused']).toBe(true);
    expect('profile' in updated).toBe(false);
    expect('profile' in ((await tool('get_settings').run({})) as object)).toBe(false);
    expect(agent.getSettings(OWNER).profile).toBe('secret = value');
    await expect(
      Promise.resolve().then(() => tool('update_settings').run({ dailyCap: -1 })),
    ).rejects.toThrow(/invalid settings/);
  });

  it('shows recent events, optionally only errors', async () => {
    const { agent, tool } = setup();
    agent.recordEvent('status', 'started');
    agent.recordEvent('error', 'login expired');
    const all = (await tool('recent_events').run({})) as { type: string }[];
    expect(all.map((e) => e.type)).toEqual(['status', 'error']);
    const errors = (await tool('recent_events').run({ errorsOnly: true })) as { text: string }[];
    expect(errors.map((e) => e.text)).toEqual(['login expired']);
  });

  it('relays instructions to the browser agent only through tell_browser_agent', async () => {
    const { agent, tool } = setup();
    await tool('tell_browser_agent').run({ message: 'skip the cover letter' });
    const events = agent.listEvents(OWNER);
    expect(events.at(-1)?.data).toMatchObject({ relay: true, text: 'skip the cover letter' });
  });

  it('reports the runner state', async () => {
    const { tool } = setup();
    expect(await tool('runner_status').run({})).toEqual({ state: 'idle', taskId: null });
  });
});

describe('AssistantService', () => {
  it('records the owner message, answers from the model and logs tool calls', async () => {
    const turn: TurnRunner = async function* (input: TurnInput): AsyncGenerator<TurnEvent> {
      await Promise.resolve();
      yield { kind: 'session', id: 'sess-1' };
      yield { kind: 'tool', name: 'mcp__assistant__get_profile', input: {} };
      yield { kind: 'tool_result', summary: '{"profile":""}', isError: false };
      yield { kind: 'assistant', text: `You said: ${input.text}` };
      yield { kind: 'result', ok: true, text: 'ok', costUsd: 0.01 };
    };
    const { agent, assistant } = setup(turn);
    const sent = assistant.send(OWNER, 'what is my profile?');
    expect(sent.type).toBe('owner');
    await assistant.idle();
    const types = agent.listEvents(OWNER).map((e) => e.type);
    expect(types).toEqual(['owner', 'tool', 'tool_result', 'assistant']);
    const reply = agent.listEvents(OWNER).find((e) => e.type === 'assistant');
    expect(reply?.text).toBe('You said: what is my profile?');
    expect(reply?.data).toMatchObject({ source: 'assistant' });
    expect(agent.listEvents(OWNER).find((e) => e.type === 'tool')?.text).toBe('get_profile');
  });

  it('keeps one conversation across messages and runs turns one at a time', async () => {
    const seen: (string | null)[] = [];
    let running = 0;
    let overlap = false;
    const turn: TurnRunner = async function* (input) {
      running += 1;
      if (running > 1) overlap = true;
      seen.push(input.sessionId);
      yield { kind: 'session', id: 'sess-1' };
      await new Promise((r) => setTimeout(r, 20));
      yield { kind: 'assistant', text: 'done' };
      running -= 1;
    };
    const { assistant } = setup(turn);
    assistant.send(OWNER, 'one');
    assistant.send(OWNER, 'two');
    await assistant.idle();
    expect(seen).toEqual([null, 'sess-1']);
    expect(overlap).toBe(false);
  });

  it('shows a readable error when the model connection fails', async () => {
    const turn: TurnRunner = () => {
      throw new Error('Claude Code was not found');
    };
    const { agent, assistant } = setup(turn);
    assistant.send(OWNER, 'hello');
    await assistant.idle();
    const err = agent.listEvents(OWNER).find((e) => e.type === 'error');
    expect(err?.text).toContain('Claude Code was not found');
  });

  it('rejects non-owners', () => {
    const { assistant } = setup();
    const worker = { ...OWNER, principal: 'worker' } as unknown as AuthorizationContext;
    expect(() => assistant.send(worker, 'hi')).toThrow();
  });
});
