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
  VaultRepository,
  VaultStore,
  allMigrations,
  openDatabase,
  runMigrations,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { buildTaskPrompt } from '../src/agent/agent-prompt';
import { layOut } from '../src/agent/agent-session';
import { AgentService } from '../src/agent/agent.service';
import { BrowserGate } from '../src/agent/browser-gate/browser-gate';
import { Trail, isOpenWebsite, tabsIn } from '../src/agent/browser-gate/trail';
import { isApply, isSecretField, needsAccount } from '../src/agent/browser-gate/action-words';
import { DocumentsService } from '../src/documents/documents.service';
import { createExpertBriefs } from '../src/experts/expert-briefs';
import { createExpertLimits } from '../src/experts/expert-limits';

/*
 * An application on the website of a company: the task follows the link of a job and
 * gives the CV the owner chose to one website. Services and gate are the real ones;
 * the pages, the job and the CV are made up.
 */
const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};
const JOB = 'https://www.linkedin.com/jobs/view/4001/';
const CAREERS = 'https://careers.example-gmbh.com/jobs/7';
const FORM = 'https://apply.form-service.com/example/7';

const folders: string[] = [];
afterEach(() => {
  folders.splice(0).forEach((f) => rmSync(f, { recursive: true, force: true }));
});
function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-company-'));
  folders.push(dir);
  return dir;
}

async function setup(link = JOB, choose = true) {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const at = '2026-12-17T08:00:00.000Z';
  const store = new VaultStore(folder());
  const documents = new DocumentsService(new VaultRepository(db), store);
  const cv = await documents.upload(OWNER, {
    fileName: 'example-cv.txt',
    mimeType: 'text/plain',
    content: Buffer.from('Made-up CV'),
  });
  const records = new ExpertRepository(db);
  records.ensure('jobs', true, at);
  if (choose) records.saveSettings('jobs', { cv: cv.vaultFileId }, at);
  const limits = createExpertLimits(db, () => new Date(at));
  const service = new AgentService(
    new AgentTaskRepository(db),
    new AgentEventRepository(db),
    new AuditRepository(db),
    new EffectLedgerRepository(db),
    limits,
    () => new Date(at),
  );
  service.updateSettings(OWNER, { pacingSeconds: 0 });
  const payload = { expert: 'jobs', task: 'apply-company', input: { job_url: link } };
  const briefs = createExpertBriefs(db, () => new Date(at), store);
  const ledger = (): { target: string; site: string; state: string }[] =>
    db.prepare('SELECT target, site, state FROM effect_ledger ORDER BY rowid').all() as never;
  return { db, documents, cv, service, limits, payload, briefs, ledger, records, at };
}

async function running(link = JOB) {
  const base = await setup(link);
  base.service.create(OWNER, { kind: 'expert_task', payload: base.payload });
  const { task } = base.service.claim();
  if (!task) throw new Error('expected a task');
  const dir = folder();
  mkdirSync(join(dir, 'pages'));
  const gate = new BrowserGate(
    {
      task,
      plan: base.service.plan(task),
      halted: () => null,
      permit: (seen) => base.service.permit(task.id, seen),
      release: (note) => base.service.release(task.id, note),
      givesFile: (file, site) => base.service.givesFile(task, file, site),
    },
    dir,
    [],
    layOut(dir, await base.briefs.files(task)),
  );
  let n = 0;
  /** What the browser tool answers after a step: the open page, and the tabs when there are several. */
  const page = (address: string, lines: string[], tabs: string[] = [], current = 0): void => {
    n += 1;
    writeFileSync(join(dir, 'pages', `${n}.yml`), lines.join('\n'));
    const list = tabs.map((t, i) => `- ${i}:${i === current ? ' (current)' : ''} [T](${t})`);
    const open = tabs.length > 1 ? `### Open tabs\n${list.join('\n')}\n` : '';
    gate.after('mcp__playwright__browser_click', {}, [
      {
        type: 'text',
        text: `${open}### Page\n- Page URL: ${address}\n### Snapshot\n- [Snapshot](pages/${n}.yml)`,
      },
    ]);
  };
  const step = (tool: string, input: Record<string, unknown>) =>
    gate.before(`mcp__playwright__browser_${tool}`, input, `c${n}`);
  const use = (tool: string, input: Record<string, unknown>): string => {
    const verdict = step(tool, input);
    return verdict.allow ? '' : verdict.reason;
  };
  const click = (target: string): string => use('click', { target });
  return { ...base, task, dir, page, step, use, click };
}

const JOB_PAGE = [
  '- button "Apply to Developer (m/w/d) at Example GmbH on company website" [ref=e1]: Apply',
  '- button "Easy Apply" [ref=e2]',
  '- button "Submit application" [ref=e3]',
  '- link "Company" [ref=e4]:',
  '  - /url: https://www.linkedin.com/company/example',
];
const CAREERS_PAGE = [
  '- button "Reject all" [ref=e1]',
  '- link "Apply now" [ref=e2]:',
  `  - /url: ${FORM}`,
  '- link "Follow us" [ref=e3]:',
  '  - /url: https://www.instagram.com/example',
  '- link "Mail us" [ref=e4]:',
  '  - /url: mailto:hr@example-gmbh.com',
];
const FORM_PAGE = [
  '- button "Upload CV" [ref=e1]',
  '- textbox "Full name" [ref=e2]',
  '- textbox "City" [ref=e3]',
  '- textbox "Password" [ref=e4]',
  '- button "Create account" [ref=e5]',
  '- button "Apply with LinkedIn" [ref=e6]',
  '- checkbox "I have read the privacy notice" [ref=e7]',
  '- button "Apply" [ref=e8]',
];

describe('an application on the website of a company', () => {
  it('follows the job to the form, gives only the chosen CV, and sends once', async () => {
    const t = await running();
    expect(t.use('navigate', { url: JOB })).toBe('');
    t.page(JOB, JOB_PAGE, ['https://bank.example-bank.com/', JOB], 1);
    expect(t.click('e1')).toBe('');
    // "Apply" opened a new tab at the end; the one before it is the owner's.
    const tabs = ['https://bank.example-bank.com/', JOB, CAREERS];
    t.page('https://bank.example-bank.com/', JOB_PAGE, tabs, 0);
    expect(t.click('e1')).toContain('not on a website the link of this task leads to');
    t.page(CAREERS, CAREERS_PAGE, tabs, 2);
    expect(t.click('e1')).toBe('');
    expect(t.click('e2')).toBe('');
    t.page(FORM, FORM_PAGE, tabs, 2);

    expect(t.use('file_upload', { paths: ['/etc/passwd'] })).toContain('"example-cv.txt"');
    const given = t.step('file_upload', { paths: ['example-cv.txt'] });
    expect(given).toEqual({
      allow: true,
      input: { paths: [join(t.dir, 'files', 'example-cv.txt')] },
    });
    expect(t.use('type', { target: 'e2', text: 'Test Person' })).toBe('');
    expect(t.use('type', { target: 'e3', text: 'Berlin', submit: true })).not.toBe('');
    expect(t.click('e7')).toBe('');
    expect(t.ledger()).toEqual([]);
    expect(t.click('e8')).toBe('');
    t.service.complete(t.task.id, {});
    expect(t.ledger()).toEqual([
      { target: 'linkedin:job:4001', site: 'apply.form-service.com', state: 'confirmed' },
    ]);
    expect(t.service.listEvents(OWNER, { limit: 50 }).map((e) => e.text)).toContain(
      'Gives "example-cv.txt" to apply.form-service.com.',
    );
    // The same job again, in either way, is a repeat.
    for (const input of [
      { kind: 'expert_task' as const, payload: t.payload },
      { kind: 'linkedin_apply' as const, payload: { jobUrl: JOB, answers: {} } },
    ]) {
      expect(() => t.service.create(OWNER, input)).toThrow('already sent');
    }
  });

  it('makes no account, types no password, and sends nothing on LinkedIn', async () => {
    const t = await running();
    t.use('navigate', { url: JOB });
    t.page(JOB, JOB_PAGE);
    expect(t.click('e2')).toBe('');
    expect(t.click('e3')).toContain('another task of this expert');
    expect(t.use('file_upload', { paths: ['example-cv.txt'] })).toContain('Files go only to');
    t.page(FORM, FORM_PAGE);
    expect(t.click('e5')).toContain('wants an account');
    expect(t.click('e6')).toContain('wants an account');
    expect(t.use('type', { target: 'e4', text: 'secret' })).toContain('never typed');
    expect(t.ledger()).toEqual([]);
  });

  it('opens only what a page of the task links to', async () => {
    const t = await running();
    expect(t.use('navigate', { url: CAREERS })).toContain('No page of this task links');
    t.use('navigate', { url: JOB });
    t.page(CAREERS, CAREERS_PAGE);
    expect(t.use('navigate', { url: FORM })).toBe('');
    expect(t.click('e3')).not.toBe('');
    expect(t.click('e4')).not.toBe('');
    for (const url of [
      'https://somewhere-else.com/',
      'https://mail.google.com/mail/u/0/',
      'http://careers.example-gmbh.com/',
      'https://127.0.0.1/',
      'https://www.linkedin.com/safety/go/?url=https%3A%2F%2Fsomewhere-else.com%2F',
      'javascript:alert(1)',
    ]) {
      expect([url, t.use('navigate', { url })]).not.toEqual([url, '']);
    }
  });

  it('gives the files to one website only', async () => {
    const t = await running(CAREERS);
    t.use('navigate', { url: CAREERS });
    t.page(CAREERS, CAREERS_PAGE);
    expect(t.use('file_upload', { paths: ['example-cv.txt'] })).toBe('');
    t.page(FORM, FORM_PAGE);
    expect(t.use('file_upload', { paths: ['example-cv.txt'] })).toContain('one website only');
    expect(t.use('file_upload', {})).toBe('');
  });

  it('counts an application that the first button already sent', async () => {
    const t = await running(`${CAREERS}?utm_source=x#top`);
    t.service.complete(t.task.id, {});
    expect(t.ledger()).toMatchObject([
      { target: `jobs:apply-company:${CAREERS}`, state: 'confirmed' },
    ]);
  });

  it('needs a chosen CV that still exists, and tells the agent its name, not its id', async () => {
    const without = await setup(JOB, false);
    const verdict = without.limits.judge('expert_task', without.payload, new Date(without.at));
    expect(verdict).toMatchObject({ decision: 'refuse' });
    expect(verdict.sentence).toBe(
      'No file is chosen for "Your CV". Choose it on the page of Jobs, under Settings.',
    );

    const t = await setup();
    const item = { kind: 'expert_task' as const, payload: t.payload };
    const files = await t.briefs.files(item);
    const prompt = buildTaskPrompt('t', t.briefs.brief(item), '', files);
    expect(prompt).toContain('"example-cv.txt" (Your CV)');
    expect(prompt).not.toContain(t.cv.vaultFileId);
    expect(prompt).not.toContain('use no others');
    t.documents.delete(OWNER, t.cv.vaultFileId);
    await expect(t.briefs.files(item)).rejects.toThrow('Your CV');
    expect(t.limits.judge('expert_task', t.payload, new Date(t.at)).decision).toBe('refuse');
    // The other tasks of the expert need no file.
    expect(await t.briefs.files({ kind: 'linkedin_search', payload: {} })).toEqual([]);
  });
});

describe('the words and places of a followed task', () => {
  it.each([
    ['apply to senior developer (m/w/d) at example gmbh on company website', true],
    ['jetzt online bewerben', true],
    ['zur bewerbung', true],
    ['apply', true],
    ['bewerbung absenden', false],
    ['submit application', false],
    ['next', false],
  ])('"%s" opens a form: %s', (label, opens) => expect(isApply(label)).toBe(opens));

  it('knows accounts and secret fields, and not the questions that mention them', () => {
    expect(
      ['sign in', 'create an account', 'registrieren', 'continue with google'].filter(
        (l) => !needsAccount(l),
      ),
    ).toEqual([]);
    expect(
      [
        'sign up for nothing at all in this very long sentence of words',
        'apply',
        'continue',
      ].filter(needsAccount),
    ).toEqual([]);
    expect(isSecretField('confirm password')).toBe(true);
    expect(isSecretField('do you have experience with password managers?')).toBe(false);
  });

  it.each([
    ['https://jobs.example.com/a', true],
    ['https://www.amazon.jobs/en', true],
    ['https://www.amazon.de/', false],
    ['https://accounts.google.com/x', false],
    ['https://login.example.com/', false],
    ['https://user@jobs.example.com/', false],
    ['https://jobs.example.com:8443/', false],
    ['https://192.168.0.1/', false],
    ['https://router.local/', false],
    ['https://localhost/', false],
    ['file:///etc/passwd', false],
  ])('%s is open to it: %s', (address, open) => expect(isOpenWebsite(address)).toBe(open));

  it('keeps the owner’s tabs apart when tabs are closed', () => {
    const trail = new Trail(CAREERS, []);
    trail.opened(CAREERS);
    trail.arrived(CAREERS, { count: 3, current: 1 });
    trail.closing(0, 1);
    trail.arrived('https://private-page.com/', { count: 2, current: 1 });
    expect(trail.includes('https://private-page.com/')).toBe(false);
    trail.arrived(FORM, { count: 3, current: 2 });
    expect(trail.includes(FORM)).toBe(true);
    expect(tabsIn('- Page URL: x\n### Snapshot\n- 0: (current) [a](b)')).toEqual({
      count: 1,
      current: 0,
    });
  });
});
