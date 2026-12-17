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
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { AgentService } from '../src/agent/agent.service';
import { createExpertLimits } from '../src/experts/expert-limits';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

function job(url: string): CreateAgentTaskInput {
  return { kind: 'linkedin_apply', payload: { jobUrl: url, answers: {} } };
}
const JOB = job('https://www.linkedin.com/jobs/view/100/');
function mail(body: string): CreateAgentTaskInput {
  return { kind: 'gmail_send', payload: { to: 'hr@example.test', subject: 'Hello', body } };
}

function setup() {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const clock = { now: new Date('2026-12-15T10:00:00.000Z') };
  const ledger = new EffectLedgerRepository(db);
  const service = new AgentService(
    new AgentTaskRepository(db),
    new AgentEventRepository(db),
    new AuditRepository(db),
    ledger,
    createExpertLimits(db, () => clock.now),
    () => clock.now,
  );
  const advance = (seconds: number): void => {
    clock.now = new Date(clock.now.getTime() + seconds * 1000);
  };
  const begin = (input: CreateAgentTaskInput): string => {
    const id = service.create(OWNER, input).id;
    expect(service.claim().task?.id).toBe(id);
    return id;
  };
  const state = (id: string) => service.list(OWNER).find((t) => t.id === id)?.effectState;
  return { service, ledger, advance, begin, state };
}

describe('effect ledger', () => {
  it('writes the action down before it happens and confirms it afterwards', () => {
    const f = setup();
    const id = f.begin(JOB);
    expect(f.state(id)).toBeUndefined();
    expect(f.service.permit(id)).toEqual({ ok: true });
    expect(f.state(id)).toBe('reserved');
    f.service.complete(id, {});
    expect(f.state(id)).toBe('confirmed');
  });

  it('refuses the same job again, in every form of its address', () => {
    const f = setup();
    const id = f.begin(JOB);
    f.service.permit(id);
    for (const url of [
      'https://www.linkedin.com/jobs/view/100/',
      'https://www.linkedin.com/jobs/view/100?trk=mail',
      'https://de.linkedin.com/jobs/view/developer-at-example-100/',
      'https://www.linkedin.com/jobs/search/?currentJobId=100',
    ]) {
      expect(() => f.service.create(OWNER, job(url))).toThrow(/waiting in the queue or running/);
    }
    f.service.complete(id, {});
    expect(() => f.service.create(OWNER, JOB)).toThrow(/already sent on 2026-12-15/);
  });

  it('sends two different emails to one person, but not the identical one twice', () => {
    const f = setup();
    const id = f.begin(mail('First'));
    f.service.permit(id);
    f.service.complete(id, {});
    expect(() => f.service.create(OWNER, mail('First'))).toThrow(/already sent/);
    expect(f.service.create(OWNER, mail('Second')).status).toBe('queued');
  });

  it('keeps an unseen result unclear and asks the owner instead of repeating it', () => {
    const f = setup();
    const id = f.begin(JOB);
    f.service.permit(id);
    f.service.fail(id, 'not in the Applied list', false);
    expect(f.state(id)).toBe('unknown');
    expect(() => f.service.create(OWNER, JOB)).toThrow(/unclear/);

    expect(f.service.settle(OWNER, id, false).effectState).toBe('failed');
    expect(f.service.create(OWNER, JOB).status).toBe('queued');
    expect(() => f.service.settle(OWNER, id, true)).toThrow(/only an unclear/);
  });

  it('only the owner settles an unclear result', () => {
    const f = setup();
    const id = f.begin(JOB);
    f.service.permit(id);
    f.service.fail(id, 'x', false);
    expect(() => f.service.settle({ ...OWNER, principal: 'worker' }, id, false)).toThrow();
  });

  it('turns an open permit into unclear after a crash', () => {
    const f = setup();
    const id = f.begin(JOB);
    f.service.permit(id);
    expect(f.service.recoverInterrupted()).toEqual([]);
    expect(f.state(id)).toBe('unknown');
  });

  it('counts failed and unclear attempts against the daily limit', () => {
    const f = setup();
    f.service.updateSettings(OWNER, { dailyCap: 1, pacingSeconds: 0 });
    const id = f.begin(JOB);
    f.service.permit(id);
    f.service.fail(id, 'x', false);
    f.service.settle(OWNER, id, false);
    f.service.create(OWNER, job('https://www.linkedin.com/jobs/view/101/'));
    expect(f.service.claim()).toMatchObject({ task: null, blocked: 'daily_cap' });
  });

  it('checks limits and autopilot again at the moment of sending', () => {
    const f = setup();
    const first = f.begin(JOB);
    f.service.permit(first);
    f.service.complete(first, {});
    f.advance(61);
    const second = f.begin(job('https://www.linkedin.com/jobs/view/101/'));

    f.service.updateSettings(OWNER, { pacingSeconds: 120 });
    expect(f.service.permit(second)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/Wait 59 seconds/) as string,
    });
    f.service.updateSettings(OWNER, { pacingSeconds: 0, dailyCap: 1 });
    expect(f.service.permit(second)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/daily_cap/) as string,
    });
    f.service.updateSettings(OWNER, { dailyCap: 20, paused: true });
    expect(f.service.permit(second)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/Autopilot is off/) as string,
    });
    f.service.updateSettings(OWNER, { paused: false });
    expect(f.service.permit(second)).toEqual({ ok: true });
  });

  it('lets one task press its own button again while the form is open, at most three times', () => {
    const f = setup();
    const id = f.begin(JOB);
    expect([1, 2, 3].map(() => f.service.permit(id).ok)).toEqual([true, true, true]);
    expect(f.service.permit(id).ok).toBe(false);
    expect(f.ledger.timesSince('2026-12-15').length).toBe(1);
  });

  it('gives no permit to reading, finished or unknown tasks', () => {
    const f = setup();
    const id = f.begin({ kind: 'gmail_read', payload: { query: 'x', maxResults: 5 } });
    expect(f.service.permit(id).ok).toBe(false);
    f.service.complete(id, {});
    const sent = f.begin(JOB);
    f.service.complete(sent, {});
    expect(f.service.permit(sent).ok).toBe(false);
    expect(f.service.permit('nothing').ok).toBe(false);
  });

  it('frees the place when the click certainly did not happen', () => {
    const f = setup();
    const id = f.begin(JOB);
    f.service.permit(id);
    f.service.release(id, 'button gone');
    expect(f.state(id)).toBe('failed');
    expect(f.service.permit(id).ok).toBe(false); // the pause between two attempts still holds
    f.advance(61);
    expect(f.service.permit(id).ok).toBe(true);
  });

  it('counts a success that was reported without a permit', () => {
    const f = setup();
    const id = f.begin(JOB);
    f.service.complete(id, {});
    expect(f.state(id)).toBe('confirmed');
    expect(() => f.service.create(OWNER, JOB)).toThrow(/already sent/);
  });
});
