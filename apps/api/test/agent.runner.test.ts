import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, it, expect, vi } from 'vitest';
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
  ExpertRepository,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { AgentService } from '../src/agent/agent.service';
import { createExpertBriefs } from '../src/experts/expert-briefs';
import { createExpertLimits } from '../src/experts/expert-limits';
import { AgentRunner, nextMorning } from '../src/agent/agent.runner';
import {
  DECLINED_MESSAGE,
  QUESTION_TYPING_MS,
  QUESTION_WAIT_MS,
  answerMessage,
  buildTaskPrompt,
  noAnswerMessage,
} from '../src/agent/agent-prompt';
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

function setup(
  factory: (
    onReport: (r: ReportArg) => void,
    prompt: string,
    request: SessionRequest,
  ) => AgentSession,
  news?: {
    recordFinish: (taskId: string, seen: ReadonlySet<string>) => { added: number; skipped: number };
  },
) {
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
    return factory(req.onReport, req.prompt, req);
  };
  const briefs = createExpertBriefs(db, () => new Date());
  const meta = new AppMetaRepository(db);
  const newRunner = (): AgentRunner => new AgentRunner(service, briefs, sessionFactory, meta, news);
  const runner = newRunner();
  const prompt = (input: CreateAgentTaskInput, profile?: string): string => {
    const task = service.create(OWNER, input);
    return buildTaskPrompt(task.id, briefs.brief(task), profile);
  };
  return { db, service, runner, newRunner, prompts, guards, prompt };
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
    expect(prompt).toContain('Your task now: Apply on LinkedIn (Easy Apply)');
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

  it('is between tasks only when nothing is in hand, so an update never cuts one off', async () => {
    const seen: boolean[] = [];
    const { service, runner } = setup((onReport) => {
      seen.push(runner.betweenTasks);
      return scripted(() => {
        seen.push(runner.betweenTasks);
        onReport({ ok: true, summary: 'done', warning: false, details: {} });
      }).session;
    });
    service.create(OWNER, READ);
    expect(runner.betweenTasks).toBe(true);
    runner.start(OWNER);
    await until(() => runner.status(OWNER).state === 'idle');
    expect(seen).toEqual([false, false]);
    expect(runner.betweenTasks).toBe(true);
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

  it('starts a task again that a crash cut off, but only once', () => {
    const { service, newRunner } = setup(() => scripted(() => undefined).session);
    const task = service.create(OWNER, READ);
    const find = () => service.list(OWNER).find((t) => t.id === task.id);
    service.claim();
    newRunner().onModuleInit();
    expect(find()?.status).toBe('queued');
    service.claim();
    newRunner().onModuleInit();
    expect(find()?.status).toBe('failed');
    expect(find()?.error).toContain('restarted');
  });
});

describe('going on without being asked again', () => {
  afterEach(() => void vi.useRealTimers());
  const applyTo = (n: number): CreateAgentTaskInput => ({
    kind: 'linkedin_apply',
    payload: { jobUrl: `https://www.linkedin.com/jobs/view/${n}/`, answers: {} },
  });
  /** Every application goes out and is reported. */
  function applying() {
    const t = setup(
      (onReport) =>
        scripted(() => {
          expect(t.guards.at(-1)?.permit(undefined as never).ok).toBe(true);
          onReport({ ok: true, summary: 'Applied.', warning: false, details: {} });
        }).session,
    );
    const states = () =>
      t.service
        .list(OWNER)
        .map((task) => task.status)
        .reverse();
    return { ...t, states };
  }

  it('goes on after the break by itself, and reads during the break', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-17T10:00:00.000Z') });
    const t = applying();
    t.service.updateSettings(OWNER, { pacingSeconds: 60, breakAfter: 2, breakMinutes: 30 });
    for (const n of [1, 2, 3]) t.service.create(OWNER, applyTo(n));
    t.runner.start(OWNER);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.runner.status(OWNER).resting?.why).toBe('pause');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(t.states()).toEqual(['succeeded', 'succeeded', 'queued']);
    expect(t.runner.status(OWNER)).toMatchObject({ state: 'running', resting: { why: 'break' } });
    const notes = () => t.service.listEvents(OWNER).filter((e) => e.text.startsWith('On a break'));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(notes()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(25 * 60_000);
    expect(t.states()).toEqual(['succeeded', 'succeeded', 'succeeded']);
    expect(t.runner.status(OWNER)).toEqual({ state: 'idle', taskId: null });
  });

  it('goes on the next morning when the count of the day is used up, unless Stop was pressed', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-17T10:00:00.000Z') });
    const t = applying();
    t.service.updateSettings(OWNER, { pacingSeconds: 0, dailyCap: 1 });
    for (const n of [1, 2, 3]) t.service.create(OWNER, applyTo(n));
    t.runner.start(OWNER);
    await vi.advanceTimersByTimeAsync(1_000);
    t.runner.resume();
    expect(t.states()).toEqual(['succeeded', 'queued', 'queued']);
    expect(t.runner.status(OWNER).state).toBe('idle');
    vi.setSystemTime(nextMorning(new Date()).getTime() + 1);
    t.runner.resume();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(t.states()).toEqual(['succeeded', 'succeeded', 'queued']);
    await t.runner.stop(OWNER);
    vi.setSystemTime(nextMorning(new Date()).getTime() + 1);
    t.runner.resume();
    expect(t.runner.status(OWNER).state).toBe('idle');
  });

  it('means a morning after midnight UTC, never the night', () => {
    const now = new Date('2026-12-17T10:00:00.000Z');
    const next = nextMorning(now);
    expect(next.getHours()).toBe(8);
    expect(next.getTime()).toBeGreaterThanOrEqual(Date.parse('2026-12-18T00:00:00.000Z'));
    expect(next.getTime() - now.getTime()).toBeLessThan(48 * 3_600_000);
  });

  it('goes on after the app was closed, with the task that was cut off first', async () => {
    let calls = 0;
    const t = setup((onReport) => {
      calls += 1;
      return scripted(() => {
        if (calls === 1) return new Promise<void>(() => undefined);
        onReport({ ok: true, summary: 'Read.', warning: false, details: {} });
        return undefined;
      }).session;
    });
    const first = t.service.create(OWNER, READ);
    t.service.create(OWNER, { ...READ, payload: { query: 'other', maxResults: 1 } });
    t.runner.start(OWNER);
    await until(() => calls === 1 && t.runner.status(OWNER).taskId === first.id);
    await t.runner.beforeApplicationShutdown();
    expect(t.service.list(OWNER).map((task) => task.status)).toEqual(['queued', 'queued']);
    expect(t.runner.stops).toBe(0);
    const next = t.newRunner();
    next.onModuleInit();
    next.onApplicationBootstrap();
    await until(() => t.service.list(OWNER).every((task) => task.status === 'succeeded'));
    await next.beforeApplicationShutdown();
  });

  it('never repeats a task that may have sent something before the app was closed', async () => {
    const t = setup(() => {
      const s = scripted(() => new Promise<void>(() => undefined));
      return s.session;
    });
    t.service.create(OWNER, APPLY);
    t.runner.start(OWNER);
    await until(() => t.runner.status(OWNER).taskId !== null);
    t.guards[0]?.permit(undefined);
    await t.runner.beforeApplicationShutdown();
    expect(t.service.list(OWNER)[0]).toMatchObject({ status: 'failed', effectState: 'unknown' });
  });

  describe('a question only the owner answers', () => {
    const QUESTION = 'Are you a human or an AI?';
    const waiting: SessionEvent = { kind: 'result', ok: true, text: 'I wait.', costUsd: 0 };

    /** The agent asks, ends its turn, and reports once a message comes back. */
    function asking(replies: string[]) {
      let sent: string[] = [];
      const t = setup(
        (onReport, _prompt, request) =>
          scripted(async (api) => {
            sent = api.sent;
            replies.push(request.onAsk?.(QUESTION) ?? '');
            replies.push(request.onAsk?.('Twice?') ?? '');
            api.emit(waiting);
            await until(() => api.sent.length > 0, QUESTION_WAIT_MS + 3000);
            onReport({ ok: true, summary: 'Applied.', warning: false, details: {} });
            api.emit(waiting);
          }).session,
      );
      return { ...t, sent: () => sent };
    }

    it("gives the owner's exact words and goes on, without a reminder", async () => {
      const replies: string[] = [];
      const t = asking(replies);
      const task = t.service.create(OWNER, READ);
      t.runner.start(OWNER);
      await until(() => t.service.find(OWNER, task.id)?.question !== undefined);
      expect(t.service.find(OWNER, task.id)?.question?.text).toBe(QUESTION);
      expect(replies[1]).toContain('already waits');

      t.service.answerQuestion(OWNER, task.id, 'Yes, I am.  Exactly this.');
      await until(() => t.runner.status(OWNER).state === 'idle');
      expect(t.sent()).toEqual([answerMessage(QUESTION, 'Yes, I am.  Exactly this.')]);
      const done = t.service.find(OWNER, task.id);
      expect(done?.status).toBe('succeeded');
      expect(done?.question).toBeUndefined();
      expect(() => t.service.answerQuestion(OWNER, task.id, 'Again')).toThrow(/no question/);
    });

    it('sends nothing when the owner does not answer', async () => {
      const t = asking([]);
      const task = t.service.create(OWNER, READ);
      t.runner.start(OWNER);
      await until(() => t.service.find(OWNER, task.id)?.question !== undefined);
      t.service.declineQuestion(OWNER, task.id);
      await until(() => t.runner.status(OWNER).state === 'idle');
      expect(t.sent()).toEqual([DECLINED_MESSAGE]);
    });

    it(
      'counts from when the owner sees it, and waits while the owner types',
      async () => {
        const t = asking([]);
        const task = t.service.create(OWNER, READ);
        t.runner.start(OWNER);
        await until(() => t.service.find(OWNER, task.id)?.question !== undefined);
        const asked = Date.parse(t.service.find(OWNER, task.id)?.question?.until ?? '');
        await new Promise((r) => setTimeout(r, 1000));
        const seen = t.service.holdQuestion(OWNER, task.id, false).question;
        expect(Date.parse(seen?.until ?? '')).toBeGreaterThan(asked + 500);
        // Seeing it again gives no more time.
        expect(t.service.holdQuestion(OWNER, task.id, false).question?.until).toBe(seen?.until);
        const typing = t.service.holdQuestion(OWNER, task.id, true).question;
        expect(typing?.typing).toBe(true);
        expect(Date.parse(typing?.until ?? '') - Date.now()).toBeGreaterThan(
          QUESTION_TYPING_MS - 5000,
        );
        // Past the short wait, the question still waits for the owner.
        await new Promise((r) => setTimeout(r, QUESTION_WAIT_MS + 1000));
        expect(t.service.find(OWNER, task.id)?.question).toBeDefined();
        t.service.answerQuestion(OWNER, task.id, 'My own words.');
        await until(() => t.runner.status(OWNER).state === 'idle');
        expect(t.sent()).toEqual([answerMessage(QUESTION, 'My own words.')]);
      },
      QUESTION_WAIT_MS + 8000,
    );

    it(
      'says truthfully that it is an AI when no answer comes in time',
      async () => {
        const t = asking([]);
        const task = t.service.create(OWNER, READ);
        t.runner.start(OWNER);
        await until(() => t.runner.status(OWNER).state === 'idle', QUESTION_WAIT_MS + 4000);
        expect(t.sent()).toEqual([noAnswerMessage(QUESTION)]);
        expect(noAnswerMessage(QUESTION)).toContain('you are an AI working for your Master');
        expect(t.service.find(OWNER, task.id)?.status).toBe('succeeded');
        expect(t.service.listEvents(OWNER).map((e) => e.text)).toContain(
          'No answer in time: it says it is an AI.',
        );
      },
      QUESTION_WAIT_MS + 6000,
    );
  });

  it('tells an agent that stops too early to go on, twice at most', async () => {
    const result: SessionEvent = { kind: 'result', ok: true, text: 'I wait.', costUsd: 0 };
    let sent: string[] = [];
    const late = setup((onReport) => {
      const s = scripted(async (api) => {
        sent = api.sent;
        api.emit(result);
        await until(() => api.sent.length === 1);
        onReport({ ok: true, summary: 'Applied.', warning: false, details: {} });
        api.emit(result);
      });
      return s.session;
    });
    late.service.create(OWNER, READ);
    late.runner.start(OWNER);
    await until(() => late.runner.status(OWNER).state === 'idle');
    expect(late.service.list(OWNER)[0]?.status).toBe('succeeded');
    expect(sent).toHaveLength(1);

    const never = setup(
      () =>
        scripted((api) => {
          sent = api.sent;
          for (let n = 0; n < 4; n += 1) api.emit(result);
        }).session,
    );
    never.service.create(OWNER, READ);
    never.runner.start(OWNER);
    await until(() => never.runner.status(OWNER).state === 'idle');
    expect(never.service.list(OWNER)[0]?.status).toBe('failed');
    expect(sent).toHaveLength(2);
  });

  it('waits when the subscription is used up, instead of failing one task after another', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-17T10:00:00.000Z') });
    let calls = 0;
    const t = setup((onReport) => {
      calls += 1;
      return scripted(({ emit }) => {
        if (calls === 1) {
          emit({ kind: 'limit', until: Date.parse('2026-12-17T11:00:00.000Z') });
          emit({ kind: 'result', ok: false, text: "You've hit your limit", costUsd: 0 });
          return;
        }
        onReport({ ok: true, summary: 'Read.', warning: false, details: {} });
      }).session;
    });
    t.service.create(OWNER, READ);
    t.runner.start(OWNER);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(calls).toBe(1);
    expect(t.service.list(OWNER)[0]?.status).toBe('queued');
    expect(t.runner.status(OWNER).resting?.why).toBe('subscription');
    expect(t.service.listEvents(OWNER).filter((e) => e.type === 'assistant')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    expect(t.service.list(OWNER)[0]?.status).toBe('succeeded');
  });
});
