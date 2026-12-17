import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import type { CreateAgentTaskInput } from '@alter-ego/shared';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  AgentEventRepository,
  AgentTaskRepository,
  AuditRepository,
  EffectLedgerRepository,
  ExpertRepository,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { AgentService } from '../src/agent/agent.service';
import { createExpertBriefs } from '../src/experts/expert-briefs';
import { createExpertLimits } from '../src/experts/expert-limits';
import { AgentRunner } from '../src/agent/agent.runner';
import { buildTaskPrompt } from '../src/agent/agent-prompt';
import type {
  AgentSession,
  SessionEvent,
  SessionFactory,
  SessionRequest,
} from '../src/agent/agent-session';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};
const READ: CreateAgentTaskInput = {
  kind: 'gmail_read',
  payload: { query: 'from:hosting-support', maxResults: 5 },
};
const APPLY: CreateAgentTaskInput = {
  kind: 'linkedin_apply',
  payload: {
    jobUrl: 'https://www.linkedin.com/jobs/view/1/',
    answers: { 'work permit': 'Example Work Permit' },
  },
};

/** A session driven by a script: each step runs when the session is read. */
function scripted(
  steps: (api: { emit: (e: SessionEvent) => void; sent: string[] }) => Promise<void> | void,
) {
  const sent: string[] = [];
  const queue: SessionEvent[] = [];
  let wake: (() => void) | null = null;
  let done = false;
  let stopped = false;
  const emit = (e: SessionEvent): void => {
    queue.push(e);
    wake?.();
  };
  const session: AgentSession = {
    events: (async function* () {
      void Promise.resolve(steps({ emit, sent })).finally(() => {
        done = true;
        wake?.();
      });
      for (;;) {
        const next = queue.shift();
        if (next) {
          yield next;
          continue;
        }
        if (done) return;
        await new Promise<void>((r) => {
          wake = r;
        });
      }
    })(),
    send: (t) => sent.push(t),
    stop: () => {
      stopped = true;
      done = true;
      wake?.();
      return Promise.resolve();
    },
  };
  return { session, sent, wasStopped: () => stopped };
}

function setup(factory: (onReport: (r: ReportArg) => void, prompt: string) => AgentSession) {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const service = new AgentService(
    new AgentTaskRepository(db),
    new AgentEventRepository(db),
    new AuditRepository(db),
    new EffectLedgerRepository(db),
    createExpertLimits(db, () => new Date()),
    () => new Date(),
  );
  const prompts: string[] = [];
  const guards: SessionRequest['guard'][] = [];
  const sessionFactory: SessionFactory = (req) => {
    prompts.push(req.prompt);
    guards.push(req.guard);
    return factory(req.onReport, req.prompt);
  };
  const briefs = createExpertBriefs(db, () => new Date());
  const runner = new AgentRunner(service, briefs, sessionFactory);
  const prompt = (input: CreateAgentTaskInput, profile?: string): string => {
    const task = service.create(OWNER, input);
    return buildTaskPrompt(task.id, briefs.brief(task), profile);
  };
  return { db, service, runner, prompts, guards, prompt };
}
type ReportArg = Parameters<Parameters<SessionFactory>[0]['onReport']>[0];

async function until(check: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('buildTaskPrompt', () => {
  const idle = () => scripted(() => undefined).session;

  it('takes the work of an application from the expert file', () => {
    const prompt = setup(idle).prompt(APPLY);
    expect(prompt).toContain(
      readFileSync(join(__dirname, '../../../experts/jobs/content/instructions.md'), 'utf8').trim(),
    );
    expect(prompt).toContain('Your task now: Apply to a job');
    expect(prompt).toContain('Link to the job: https://www.linkedin.com/jobs/view/1/');
    expect(prompt).toContain('Answers for this job:\n- work permit = Example Work Permit');
    expect(prompt).toContain("Done means: The job is in LinkedIn's Applied list.");
    expect(prompt).toContain('/my-items/saved-jobs/?cardType=APPLIED');
    expect(prompt).toContain(
      '- assumed (a JSON list of objects, each with question, answer): Answers it chose itself',
    );
  });

  it('puts the rules of the core last, for every kind of task', () => {
    const f = setup(idle);
    const mail: CreateAgentTaskInput = {
      kind: 'gmail_send',
      payload: { to: 'a@b.example', subject: 'Hello', body: 'First line\nSecond line' },
    };
    const search: CreateAgentTaskInput = {
      kind: 'linkedin_search',
      payload: { keywords: 'developer', location: 'Berlin', easyApplyOnly: true },
    };
    for (const input of [APPLY, READ, mail, search]) {
      const prompt = f.prompt(input, 'city = Berlin');
      const rules = prompt.slice(prompt.indexOf('Rules that always apply'));
      expect(rules).toContain('Never invent');
      expect(rules).toContain('warning=true');
      expect(rules).toContain('report_task_result exactly once');
      expect(rules).not.toContain('city = Berlin');
      expect(prompt).toContain('read only');
    }
  });

  it('gives an email to the agent word for word', () => {
    const prompt = setup(idle).prompt({
      kind: 'gmail_send',
      payload: { to: 'a@b.example', subject: 'Hello', body: 'First line\nSecond line' },
    });
    expect(prompt).toContain('use no others:\n- https://mail.google.com/');
    expect(prompt).toContain('To: a@b.example\nSubject: Hello\nMessage:\nFirst line\nSecond line');
  });

  it('adds the owner profile when one is set', () => {
    expect(setup(idle).prompt(APPLY, 'work permit = Example Work Permit')).toContain(
      'About the owner (standing answers, use for forms):\nwork permit = Example Work Permit',
    );
    expect(setup(idle).prompt(APPLY)).not.toContain('About the owner');
  });

  it('adds only the settings the owner has saved', () => {
    const f = setup(idle);
    expect(f.prompt(READ)).not.toContain('What the owner prefers');
    new ExpertRepository(f.db).saveSettings(
      'jobs',
      { avoid: ['Example Ltd'], note: '' },
      new Date().toISOString(),
    );
    const prompt = f.prompt(APPLY);
    expect(prompt).toContain('What the owner prefers:\nCompanies to leave out:\n- Example Ltd');
    expect(prompt).not.toContain('What a good job looks like');
  });
});

describe('AgentRunner', () => {
  it('runs a task to success and records the steps', async () => {
    const { service, runner } = setup(
      (onReport) =>
        scripted(({ emit }) => {
          emit({ kind: 'assistant', text: 'Looking at the inbox.' });
          emit({ kind: 'tool', name: 'mcp__playwright__browser_navigate', input: { url: 'x' } });
          emit({ kind: 'tool_result', summary: 'ok', isError: false });
          onReport({ ok: true, summary: 'Found 2 mails', warning: false, details: { count: 2 } });
          emit({ kind: 'result', ok: true, text: 'done', costUsd: 0.01 });
        }).session,
    );
    const task = service.create(OWNER, READ);
    runner.start(OWNER);
    await until(() => runner.status(OWNER).state === 'idle');

    const done = service.list(OWNER).find((t) => t.id === task.id);
    expect(done?.status).toBe('succeeded');
    expect(done?.result).toMatchObject({ summary: 'Found 2 mails', count: 2 });
    const types = service.listEvents(OWNER).map((e) => e.type);
    expect(types).toContain('assistant');
    expect(types).toContain('tool');
    expect(types).toContain('tool_result');
  });

  it('fails the task when the agent ends without reporting', async () => {
    const { service, runner } = setup(
      () =>
        scripted(({ emit }) => emit({ kind: 'result', ok: true, text: 'bye', costUsd: 0 })).session,
    );
    const task = service.create(OWNER, READ);
    runner.start(OWNER);
    await until(() => runner.status(OWNER).state === 'idle');
    const done = service.list(OWNER).find((t) => t.id === task.id);
    expect(done?.status).toBe('failed');
    expect(done?.error).toContain('without reporting');
    expect(service.listEvents(OWNER).some((e) => e.type === 'error')).toBe(true);
  });

  it('pauses autopilot when the agent reports a site warning', async () => {
    const { service, runner } = setup(
      (onReport) =>
        scripted(() => {
          onReport({ ok: false, summary: 'CAPTCHA shown', warning: true, details: {} });
        }).session,
    );
    service.create(OWNER, READ);
    runner.start(OWNER);
    await until(() => runner.status(OWNER).state === 'idle');
    expect(service.getSettings(OWNER).paused).toBe(true);
  });

  it('fails the task when the session cannot start', async () => {
    const { service, runner } = setup(() => {
      throw new Error('Claude Code was not found');
    });
    const task = service.create(OWNER, READ);
    runner.start(OWNER);
    await until(() => runner.status(OWNER).state === 'idle');
    const done = service.list(OWNER).find((t) => t.id === task.id);
    expect(done?.status).toBe('failed');
    expect(done?.error).toContain('Claude Code was not found');
  });

  it('relays owner chat messages into the running session', async () => {
    const box: { handle: ReturnType<typeof scripted> | null } = { handle: null };
    const gate: { release: (() => void) | null } = { release: null };
    const { service, runner } = setup((onReport) => {
      box.handle = scripted(async () => {
        await new Promise<void>((r) => {
          gate.release = r;
        });
        onReport({ ok: true, summary: 'done', warning: false, details: {} });
      });
      return box.handle.session;
    });
    service.create(OWNER, READ);
    runner.start(OWNER);
    await until(() => box.handle !== null && gate.release !== null);
    service.recordEvent('owner', 'To the browser agent: please also check spam', {
      data: { relay: true, text: 'please also check spam' },
    });
    service.chat(OWNER, 'a private note that must not be relayed');
    await until(() => (box.handle?.sent.length ?? 0) > 0);
    expect(box.handle?.sent).toEqual(['please also check spam']);
    gate.release?.();
    await until(() => runner.status(OWNER).state === 'idle');
  });

  it('stop interrupts the session and fails the running task', async () => {
    const box: { handle: ReturnType<typeof scripted> | null } = { handle: null };
    const { service, runner } = setup(() => {
      box.handle = scripted(() => new Promise<void>(() => undefined));
      return box.handle.session;
    });
    const task = service.create(OWNER, READ);
    runner.start(OWNER);
    await until(() => box.handle !== null && runner.status(OWNER).taskId === task.id);
    await runner.stop(OWNER);
    await until(() => runner.status(OWNER).state === 'idle');
    expect(box.handle?.wasStopped()).toBe(true);
    const done = service.list(OWNER).find((t) => t.id === task.id);
    expect(done?.status).toBe('failed');
    expect(done?.error).toContain('stopped by the owner');
  });

  it('refuses every further step once Stop was pressed, without asking who pressed it', async () => {
    const { service, runner, guards } = setup(
      () => scripted(() => new Promise<void>(() => undefined)).session,
    );
    service.create(OWNER, APPLY);
    runner.start(OWNER);
    await until(() => runner.status(OWNER).taskId !== null);
    expect(guards[0]?.halted()).toBeNull();
    const stopping = runner.stopNow();
    expect(guards[0]?.halted()).toContain('pressed Stop');
    await stopping;
    await until(() => runner.status(OWNER).state === 'idle');
    expect(guards[0]?.permit().ok).toBe(false);
  });

  it('does only what was planned and leaves the rest of the queue alone', async () => {
    const { service, runner } = setup((onReport) => {
      return scripted(() => onReport({ ok: true, summary: 'Read.', warning: false, details: {} }))
        .session;
    });
    const apply = service.create(OWNER, APPLY);
    const planned = service.create(OWNER, READ);
    expect(runner.startOnly(OWNER, [planned.id]).onlyPlanned).toBe(true);
    await until(() => runner.status(OWNER).state === 'idle');
    const status = (id: string) => service.list(OWNER).find((t) => t.id === id)?.status;
    expect(status(planned.id)).toBe('succeeded');
    expect(status(apply.id)).toBe('queued');
    expect(runner.status(OWNER).onlyPlanned).toBeUndefined();
  });

  it('takes more planned work on the way, and everything once the owner presses Start', async () => {
    const reports: (() => void)[] = [];
    const { service, runner } = setup((onReport) => {
      return scripted(
        () =>
          new Promise<void>((done) => {
            reports.push(() => {
              onReport({ ok: true, summary: 'Read.', warning: false, details: {} });
              done();
            });
          }),
      ).session;
    });
    const [first, second, other] = [1, 2, 3].map(() => service.create(OWNER, READ).id);
    runner.startOnly(OWNER, [first ?? '']);
    await until(() => reports.length === 1);
    runner.startOnly(OWNER, [second ?? '']);
    reports[0]?.();
    await until(() => reports.length === 2);
    expect(runner.status(OWNER)).toEqual({ state: 'running', taskId: second, onlyPlanned: true });
    expect(runner.start(OWNER)).toEqual({ state: 'running', taskId: second });
    reports[1]?.();
    await until(() => reports.length === 3);
    expect(runner.status(OWNER).taskId).toBe(other);
    reports[2]?.();
    await until(() => runner.status(OWNER).state === 'idle');
  });

  it('refuses to start twice and rejects non-owners', async () => {
    const { service, runner } = setup(
      () => scripted(() => new Promise<void>(() => undefined)).session,
    );
    service.create(OWNER, READ);
    runner.start(OWNER);
    expect(() => runner.start(OWNER)).toThrow(/already/);
    const stranger = { ...OWNER, principal: 'agent' } as unknown as AuthorizationContext;
    expect(() => runner.status(stranger)).toThrow();
    await runner.stop(OWNER);
    await until(() => runner.status(OWNER).state === 'idle');
  });

  it('marks tasks left running by a previous process as failed on startup', () => {
    const { service, runner } = setup(() => scripted(() => undefined).session);
    const task = service.create(OWNER, READ);
    service.claim();
    runner.onModuleInit();
    const after = service.list(OWNER).find((t) => t.id === task.id);
    expect(after?.status).toBe('failed');
    expect(after?.error).toContain('restarted');
  });
});
