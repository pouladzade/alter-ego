import { describe, expect, it } from 'vitest';
import type { CreateAgentTaskInput } from '@alter-ego/shared';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  AgentEventRepository,
  AgentTaskRepository,
  AppMetaRepository,
  AuditRepository,
  EffectLedgerRepository,
  FollowUpRepository,
  ScheduleRepository,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { AgentService } from '../src/agent/agent.service';
import type { NextStep } from '../src/agent/assistant.service';
import { createExpertLimits } from '../src/experts/expert-limits';
import { ReportsService } from '../src/reports/reports.service';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};
const READ: CreateAgentTaskInput = {
  kind: 'gmail_read',
  payload: { query: 'invoice', maxResults: 5 },
};
const apply = (id: number): CreateAgentTaskInput => ({
  kind: 'linkedin_apply',
  payload: {
    jobUrl: `https://www.linkedin.com/jobs/view/${id}/`,
    title: 'Developer',
    company: 'Example GmbH',
    answers: {},
  },
});

function setup() {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const time = { now: new Date() };
  const clock = () => time.now;
  const tasks = new AgentTaskRepository(db);
  const agent = new AgentService(
    tasks,
    new AgentEventRepository(db),
    new AuditRepository(db),
    new EffectLedgerRepository(db),
    createExpertLimits(db, clock),
    clock,
  );
  agent.updateSettings(OWNER, { pacingSeconds: 0 });
  const runner = {
    state: 'idle' as 'idle' | 'running',
    stops: 0,
    status: () => ({ state: runner.state, taskId: null }),
  };
  const next: NextStep[] = [];
  const assistant = { busy: false, goOn: (_ctx: unknown, step: NextStep) => void next.push(step) };
  const followUps = new FollowUpRepository(db);
  const schedules = new ScheduleRepository(db);
  const reports = new ReportsService(
    tasks,
    followUps,
    schedules,
    new AppMetaRepository(db),
    agent,
    runner,
    assistant,
    clock,
  );
  const notes: string[] = [];
  reports.connectDesktop((text) => notes.push(text));
  const run = (id: string, error?: string): void => {
    expect(agent.claim(new Set([id])).task?.id).toBe(id);
    if (error === undefined) agent.complete(id, { summary: `Result of ${id.slice(-3)}.` });
    else agent.fail(id, error, false);
  };
  const said = () => agent.listEvents(OWNER).filter((e) => e.type === 'assistant');
  return { time, agent, runner, assistant, next, followUps, schedules, reports, notes, run, said };
}

describe('telling the owner how work ended', () => {
  it('says it once in the chat, and on the desktop without any content', () => {
    const t = setup();
    const task = t.agent.create(OWNER, READ);
    t.reports.tick();
    expect(t.said()).toHaveLength(0);
    t.run(task.id);
    t.reports.tick();
    t.reports.tick();
    expect(t.said().map((e) => e.text)).toEqual([
      `**Read email** is done. Result of ${task.id.slice(-3)}.`,
    ]);
    expect(t.said()[0]?.data).toEqual({ source: 'report', taskIds: [task.id] });
    expect(t.notes).toEqual(['1 done']);
  });

  it('puts work that belongs together into one message, with what still waits and why', () => {
    const t = setup();
    t.agent.updateSettings(OWNER, { dailyCap: 2 });
    const [a, b, c] = [1, 2, 3].map((n) => t.agent.create(OWNER, apply(n)).id) as [
      string,
      string,
      string,
    ];
    t.runner.state = 'running';
    t.run(a);
    t.reports.tick();
    expect(t.said()).toHaveLength(0);
    t.run(b, 'the form could not be opened');
    t.agent.updateSettings(OWNER, { dailyCap: 1 });
    t.runner.state = 'idle';
    t.reports.tick();
    expect(t.said()).toHaveLength(1);
    const text = t.said()[0]?.text ?? '';
    expect(text).toContain('**1 of 2 tasks worked, 1 did not.**');
    expect(text).toContain('It did not work: The form could not be opened.');
    expect(text).toContain('- ✓ Apply: Developer, Example GmbH: Result of');
    expect(text).toContain('One more waits.');
    expect(t.agent.find(OWNER, c)?.status).toBe('queued');
    expect(t.notes).toEqual(['1 done, 1 did not work']);
  });

  it('does not stay silent for long while other work goes on', () => {
    const t = setup();
    t.run(t.agent.create(OWNER, READ).id);
    t.runner.state = 'running';
    t.reports.tick();
    expect(t.said()).toHaveLength(0);
    t.time.now = new Date(Date.now() + 11 * 60_000);
    t.reports.tick();
    expect(t.said()).toHaveLength(1);
  });

  it('says when it was planned, and nothing after the owner pressed Stop', () => {
    const t = setup();
    const at = new Date().toISOString();
    const plan = t.schedules.create(
      {
        expert: 'email',
        task: 'read',
        input: {},
        when: { kind: 'hours', every: 6 },
        nextAt: at,
      },
      at,
    );
    const planned = t.agent.create(OWNER, READ);
    t.schedules.noteStarted(plan.id, planned.id);
    t.run(planned.id);
    t.run(t.agent.create(OWNER, READ).id, 'stopped by the owner');
    t.reports.tick();
    expect(t.said().map((e) => e.text)).toEqual([
      `**Read email**, as planned. Result of ${planned.id.slice(-3)}.`,
    ]);
  });

  it('stays off the desktop when the owner does not want it', () => {
    const t = setup();
    expect(t.reports.desktopOn(OWNER)).toBe(true);
    t.reports.setDesktop(OWNER, false);
    t.run(t.agent.create(OWNER, READ).id);
    t.reports.tick();
    expect(t.said()).toHaveLength(1);
    expect(t.notes).toEqual([]);
  });
});

describe('going on after the tasks', () => {
  const follow = (t: ReturnType<typeof setup>, taskIds: string[]) =>
    t.followUps.add({ taskIds, what: 'Apply to 5 of them.', step: 1 }, new Date().toISOString());

  it('gives the clone its next step once all tasks have ended, and only then', () => {
    const t = setup();
    const [a, b] = [t.agent.create(OWNER, READ).id, t.agent.create(OWNER, READ).id];
    follow(t, [a, b]);
    t.run(a);
    t.reports.tick();
    expect(t.next).toHaveLength(0);
    t.run(b, 'no connection');
    t.reports.tick();
    t.reports.tick();
    expect(t.next).toEqual([
      {
        what: 'Apply to 5 of them.',
        step: 1,
        tasks: [
          { id: a, title: 'Read email', state: 'succeeded' },
          { id: b, title: 'Read email', state: 'failed' },
        ],
      },
    ]);
    // The clone tells it itself, so there is no second report.
    expect(t.said()).toHaveLength(0);
  });

  it('waits while autopilot is off or an answer is being written', () => {
    const t = setup();
    const { id } = t.agent.create(OWNER, READ);
    follow(t, [id]);
    t.run(id);
    t.agent.updateSettings(OWNER, { paused: true });
    t.reports.tick();
    t.agent.updateSettings(OWNER, { paused: false });
    t.assistant.busy = true;
    const other = t.agent.create(OWNER, READ).id;
    t.run(other);
    t.reports.tick();
    expect(t.next).toHaveLength(0);
    expect(t.said()).toHaveLength(0);
    t.assistant.busy = false;
    t.reports.tick();
    expect(t.next).toHaveLength(1);
  });

  it('does not wait until tomorrow for what a limit holds back', () => {
    const t = setup();
    const [a, b] = [1, 2].map((n) => t.agent.create(OWNER, apply(n)).id) as [string, string];
    follow(t, [a, b]);
    t.run(a);
    t.agent.updateSettings(OWNER, { dailyCap: 1 });
    t.reports.tick();
    expect(t.next[0]?.tasks[1]?.state).toMatch(/^waits: /);
  });

  it('ends with Stop, and with tasks that were cancelled', () => {
    const t = setup();
    const stopped = t.agent.create(OWNER, READ).id;
    follow(t, [stopped]);
    t.runner.stops = 1;
    t.reports.tick();
    const cancelled = t.agent.create(OWNER, READ).id;
    follow(t, [cancelled]);
    t.agent.cancel(OWNER, cancelled);
    t.reports.tick();
    expect(t.followUps.waiting()).toEqual([]);
    t.run(stopped);
    t.reports.tick();
    expect(t.next).toHaveLength(0);
  });
});
