import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AgentEventRepository,
  AgentTaskRepository,
  AuditRepository,
  EffectLedgerRepository,
  ExpertRepository,
  allMigrations,
  openDatabase,
  runMigrations,
} from '@alter-ego/storage';
import { roleDefinitionSchema } from '@alter-ego/shared';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { AgentService } from '../src/agent/agent.service';
import { buildTaskPrompt } from '../src/agent/agent-prompt';
import { BrowserGate } from '../src/agent/browser-gate/browser-gate';
import { createExpertBriefs } from '../src/experts/expert-briefs';
import { createExpertLimits } from '../src/experts/expert-limits';
import { roleId } from '../src/experts/role-files';

/*
 * Tasks that run from an expert's files alone: the built-in Network expert and a
 * role made by the owner. Service, ledger and gate are the real ones; the pages are
 * made up.
 */
const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};
const SEARCH = 'https://www.linkedin.com/search/results/people/?keywords=platform';

const folders: string[] = [];
afterEach(() => {
  folders.splice(0).forEach((f) => rmSync(f, { recursive: true, force: true }));
});

const ROLE = roleDefinitionSchema.parse({
  name: 'Recruiting contact',
  duty: 'Writes short, friendly messages to hiring managers. Never mentions salary.',
  sites: ['www.linkedin.com'],
  may: ['communicate'],
  perDay: 3,
});

function setup(
  task: { expert: string; task: string; input: Record<string, unknown> } = {
    expert: 'network',
    task: 'connect',
    input: { who: 'platform engineers', count: 2 },
  },
) {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const records = new ExpertRepository(db);
  const at = '2026-12-17T08:00:00.000Z';
  records.ensure('recruiting-contact', true, at);
  records.saveRole('recruiting-contact', ROLE, at);
  const clock = { now: new Date('2026-12-17T10:00:00.000Z') };
  const service = new AgentService(
    new AgentTaskRepository(db),
    new AgentEventRepository(db),
    new AuditRepository(db),
    new EffectLedgerRepository(db),
    createExpertLimits(db, () => clock.now),
    () => clock.now,
  );
  service.updateSettings(OWNER, { pacingSeconds: 0 });
  const created = service.create(OWNER, { kind: 'expert_task', payload: task });
  const claimed = service.claim().task;
  if (!claimed) throw new Error('expected a task');

  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-expert-task-'));
  folders.push(dir);
  mkdirSync(join(dir, 'pages'));
  const gate = new BrowserGate(
    {
      task: claimed,
      plan: service.plan(claimed),
      halted: () => null,
      permit: (seen) => service.permit(claimed.id, seen),
      release: (note) => service.release(claimed.id, note),
      observed: (key) => service.observed(claimed.id, key),
    },
    dir,
  );
  let n = 0;
  const page = (address: string, ...lines: string[]): void => {
    n += 1;
    writeFileSync(join(dir, 'pages', `${n}.yml`), lines.join('\n'));
    gate.after('mcp__playwright__browser_click', {}, [
      {
        type: 'text',
        text: `### Page\n- Page URL: ${address}\n### Snapshot\n- [Snapshot](pages/${n}.yml)`,
      },
    ]);
  };
  const use = (tool: string, input: Record<string, unknown>): string => {
    const verdict = gate.before(`mcp__playwright__browser_${tool}`, input, `c${n}`);
    return verdict.allow ? '' : verdict.reason;
  };
  const click = (target: string): string => use('click', { target });
  const ledger = (): { target: string; state: string }[] =>
    db.prepare('SELECT target, state FROM effect_ledger ORDER BY rowid').all() as never;
  return { db, records, service, task: created, page, use, click, ledger, clock };
}

const card = (ref: number, name: string, slug: string, button = `Invite ${name} to connect`) => [
  `- listitem [ref=e${ref}]:`,
  `  - link "${name}" [ref=e${ref + 1}] [cursor=pointer]:`,
  `    - /url: https://www.linkedin.com/in/${slug}?miniProfile=x`,
  `  - button "${button}" [ref=e${ref + 2}]: ${button.startsWith('Invite') ? 'Connect' : 'Pending'}`,
];
const NOTE = [
  '- dialog "Add a note to your invitation?" [ref=e90]:',
  '  - button "Add a note" [ref=e91]',
  '  - textbox "Message" [ref=e92]',
  '  - button "Send without a note" [ref=e93]',
];
const PEOPLE = [
  ...card(10, 'Jane Doe', 'jane-doe-1'),
  ...card(20, 'Max Muster', 'max-muster'),
  ...card(30, 'Ana Example', 'ana-example'),
];

describe('connecting with people, from the files of the Network expert', () => {
  it('counts each person once, with the question that follows, and stops at the number asked for', () => {
    const t = setup();
    t.page(SEARCH, '- list [ref=e1]:', ...PEOPLE);
    expect(t.click('e12')).toBe('');
    t.page(SEARCH, '- list [ref=e1]:', ...PEOPLE, ...NOTE);
    expect(t.use('type', { target: 'e92', text: 'Hi Jane' })).toContain('no text of its own');
    expect(t.click('e93')).toBe('');
    expect(t.ledger()).toEqual([{ target: 'network:connect:/in/jane-doe-1', state: 'reserved' }]);

    // The page shows her as pending: that is the proof, not the word of the agent.
    const after = [
      ...card(10, 'Jane Doe', 'jane-doe-1', 'Pending, click to withdraw invitation to Jane Doe'),
      ...PEOPLE.slice(4),
    ];
    t.page(SEARCH, '- list [ref=e1]:', ...after);
    expect(t.ledger()[0]?.state).toBe('confirmed');

    expect(t.click('e22')).toBe('');
    t.page(SEARCH, '- list [ref=e1]:', ...after);
    expect(t.click('e32')).toContain('at most 2');
    expect(t.ledger()).toHaveLength(2);

    t.service.complete(t.task.id, {});
    expect(t.ledger().map((r) => r.state)).toEqual(['confirmed', 'confirmed']);
    expect(t.service.list(OWNER)[0]).toMatchObject({
      effectState: 'confirmed',
      about: { expertName: 'Network', title: 'Connect with people' },
    });
  });

  it('never invites the same person twice, also in a later task', () => {
    const t = setup();
    t.page(SEARCH, '- list [ref=e1]:', ...PEOPLE);
    expect(t.click('e12')).toBe('');
    t.service.complete(t.task.id, {});
    const again = setup();
    again.db
      .prepare(
        `INSERT INTO effect_ledger (id, task_id, target, site, content_hash, state, created_at)
         VALUES ('x', ?, 'network:connect:/in/jane-doe-1', 's', 'h', 'confirmed', '2026-12-01')`,
      )
      .run(again.task.id);
    again.page(SEARCH, '- list [ref=e1]:', ...PEOPLE);
    expect(again.click('e12')).toMatch(/already sent.*Take another/);
    expect(again.click('e22')).toBe('');
  });

  it('keeps the limits of the owner: the daily total, the pause and a block', () => {
    const t = setup();
    t.service.updateSettings(OWNER, { dailyCap: 1, pacingSeconds: 60 });
    t.page(SEARCH, '- list [ref=e1]:', ...PEOPLE);
    expect(t.click('e12')).toBe('');
    expect(t.click('e22')).toContain('Wait 60 seconds');
    t.clock.now = new Date(t.clock.now.getTime() + 61_000);
    expect(t.click('e22')).toMatch(/does not allow this now.*ok=true with the 1 you did/);
  });

  it('does nothing else on the page, and does not guess whom a button belongs to', () => {
    const t = setup();
    t.page(
      SEARCH,
      '- button "Follow Jane Doe" [ref=e2]',
      '- button "Message Jane Doe" [ref=e3]',
      '- button "Withdraw" [ref=e4]',
      '- button "Post" [ref=e5]',
      '- generic [ref=e6]:',
      '  - link "Jane Doe" [ref=e7]:',
      '    - /url: /in/jane-doe-1',
      '  - link "Max Muster" [ref=e8]:',
      '    - /url: /in/max-muster',
      '  - button "Connect" [ref=e9]',
    );
    expect(t.click('e2')).toContain('outside this task');
    expect(t.click('e4')).toContain('outside this task');
    expect(t.click('e5')).toContain('not a final button');
    expect(t.click('e9')).toContain('not clear whom');
    expect(t.use('navigate', { url: 'https://example.com/' })).toContain('www.linkedin.com');
    expect(t.ledger()).toEqual([]);
  });

  it('reads the person from the open profile, and a later button is not part of the first', () => {
    const t = setup();
    const profile = 'https://www.linkedin.com/in/ana-example/';
    t.page(profile, '- main [ref=e1]:', '  - button "Invite Ana Example to connect" [ref=e2]');
    expect(t.click('e2')).toBe('');
    expect(t.use('navigate', { url: SEARCH })).toBe('');
    t.page(SEARCH, ...NOTE);
    expect(t.click('e93')).toContain('not clear whom');
    expect(t.ledger().map((r) => r.target)).toEqual(['network:connect:/in/ana-example']);
  });

  it('marks what it did not see as unclear when the task breaks off, and settles all at once', () => {
    const t = setup();
    t.page(SEARCH, '- list [ref=e1]:', ...PEOPLE);
    t.click('e12');
    t.click('e22');
    t.service.fail(t.task.id, 'the browser closed', false);
    expect(t.ledger().map((r) => r.state)).toEqual(['unknown', 'unknown']);
    expect(t.service.settle(OWNER, t.task.id, true).effectState).toBe('confirmed');
    expect(t.ledger().map((r) => r.state)).toEqual(['confirmed', 'confirmed']);
  });

  it('a task that only looks cannot connect', () => {
    const t = setup({ expert: 'network', task: 'find', input: { count: 3 } });
    t.page(SEARCH, '- list [ref=e1]:', ...PEOPLE, '- link "Invite Jane Doe to connect" [ref=e80]');
    expect(t.click('e12')).toContain('outside this task');
    expect(t.click('e80')).toContain('only reads');
    expect(t.ledger()).toEqual([]);
  });
});

describe('a role made by the owner', () => {
  const work = {
    expert: 'recruiting-contact',
    task: 'work',
    input: { what: 'Write to two hiring managers', count: 2 },
  };
  const chat = (slug: string, name: string) => [
    '- region "Conversation" [ref=e1]:',
    `  - link "${name}" [ref=e2]:`,
    `    - /url: /in/${slug}`,
    '  - textbox "Write a message" [ref=e3]',
    '  - button "Send" [ref=e4]',
  ];

  it('writes its own words, counts each message and refuses what it was not given', () => {
    const t = setup(work);
    t.page('https://www.linkedin.com/messaging/', ...chat('jane', 'Jane Doe'));
    expect(t.use('type', { target: 'e3', text: 'Hello Jane' })).toBe('');
    expect(t.click('e4')).toBe('');
    // The same words to the same person are refused; new words to another person are fine.
    t.page('https://www.linkedin.com/messaging/', ...chat('jane', 'Jane Doe'));
    expect(t.use('type', { target: 'e3', text: 'Hello Jane' })).toBe('');
    t.page(
      'https://www.linkedin.com/messaging/',
      ...chat('max', 'Max Muster'),
      '- button "Post" [ref=e50]',
      '- button "Delete conversation" [ref=e51]',
      '- button "Pay now" [ref=e52]',
    );
    for (const ref of ['e50', 'e51', 'e52']) {
      expect(t.click(ref)).toContain('not a final button');
    }
    expect(t.click('e4')).toBe('');
    expect(t.ledger()).toHaveLength(2);
    expect(t.ledger()[0]?.target).toMatch(/^recruiting-contact:work:\/in\/jane#/);
  });

  it('tells the agent its duty and the rules of the owner, general ones first', () => {
    const t = setup(work);
    t.records.saveRules('*', ['Always be polite'], '2026-12-17');
    t.records.saveRules('recruiting-contact', ['Never contact Example GmbH'], '2026-12-17');
    const brief = createExpertBriefs(t.db, () => t.clock.now).brief(t.task);
    const prompt = buildTaskPrompt('t', brief, 'name = Test Person');
    expect(prompt).toContain('Never mentions salary.');
    expect(prompt).toContain('What should it do?: Write to two hiring managers');
    expect(brief.rules).toEqual(['Always be polite', 'Never contact Example GmbH']);
    expect(prompt.indexOf('Always be polite')).toBeGreaterThan(prompt.indexOf('Your task now'));
    expect(prompt).toContain('name = Test Person');
  });

  it('tells the agent when the owner approved exactly this task, and only then', () => {
    const t = setup(work);
    t.records.saveRules('*', ['Ask the owner before sending any email'], '2026-12-18');
    const brief = createExpertBriefs(t.db, () => t.clock.now).brief(t.task);
    const plain = buildTaskPrompt('t', brief);
    expect(plain).not.toContain('approved exactly this task');
    const approved = buildTaskPrompt('t', brief, '', [], '2026-12-18T03:10:00.000Z');
    expect(approved).toContain('The owner approved exactly this task at 2026-12-18T03:10:00.000Z');
    expect(approved).toContain('every other rule still holds');
    // The approval comes after the rules it answers.
    expect(approved.indexOf('approved exactly')).toBeGreaterThan(
      approved.indexOf('Ask the owner before sending any email'),
    );
  });

  it('gets a readable id that nobody else has', () => {
    expect(roleId('Café Scout', () => false)).toBe('cafe-scout');
    expect(roleId('Jobs', (id) => id === 'jobs')).toBe('jobs-2');
    expect(roleId('م', () => false)).toBe('role-new');
  });
});
