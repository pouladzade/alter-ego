import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentTask, AgentTaskKind } from '@alter-ego/shared';
import {
  AgentEventRepository,
  AgentTaskRepository,
  AppMetaRepository,
  AuditRepository,
  EffectLedgerRepository,
  OwnerCredentialRepository,
  allMigrations,
  openDatabase,
  runMigrations,
} from '@alter-ego/storage';
import type { ScryptOptions } from '@alter-ego/storage';
import { BrowserGate } from '../src/agent/browser-gate/browser-gate';
import {
  SecretMasker,
  findLogin,
  loginsFor,
  pageMatchesSite,
  parsePlaceholder,
  siteHost,
} from '../src/agent/browser-gate/secret-fill';
import type { SecretPart, TaskSecrets } from '../src/agent/browser-gate/secret-fill';
import { gateHooks } from '../src/agent/agent-session';
import type { AgentSession, SessionEvent, SessionFactory } from '../src/agent/agent-session';
import { buildTaskPrompt, loginsPart } from '../src/agent/agent-prompt';
import { AgentRunner } from '../src/agent/agent.runner';
import { AgentService } from '../src/agent/agent.service';
import { createExpertBriefs } from '../src/experts/expert-briefs';
import { createExpertLimits } from '../src/experts/expert-limits';
import { SecretsService } from '../src/secrets/secrets.service';
import { hashPassphrase } from '../src/auth/password';
import type { AuthorizationContext } from '../src/authorization/authorization-context';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};
const PASSWORD = 'Made-up pass 7731!';
const USERNAME = 'made.up.user@example.test';
const LOGIN_PAGE = 'https://www.linkedin.com/login';

const folders: string[] = [];
afterEach(() => {
  folders.splice(0).forEach((f) => rmSync(f, { recursive: true, force: true }));
  vi.restoreAllMocks();
});

describe('the site of a saved login', () => {
  it('matches its own host, a subdomain and www', () => {
    expect(pageMatchesSite('https://linkedin.com/login', 'linkedin.com')).toBe(true);
    expect(pageMatchesSite('https://www.linkedin.com/login', 'https://linkedin.com')).toBe(true);
    expect(pageMatchesSite('https://de.linkedin.com/', 'www.linkedin.com')).toBe(true);
    expect(
      pageMatchesSite('https://accounts.example.com/x', 'https://accounts.example.com/login'),
    ).toBe(true);
  });

  it('refuses another host, look-alikes and plain http', () => {
    expect(pageMatchesSite('https://example.org/', 'example.com')).toBe(false);
    expect(pageMatchesSite('https://example.com.evil.io/', 'example.com')).toBe(false);
    expect(pageMatchesSite('https://evilexample.com/', 'example.com')).toBe(false);
    expect(pageMatchesSite('http://example.com/', 'example.com')).toBe(false);
    expect(pageMatchesSite('https://example.com@evil.io/', 'example.com')).toBe(false);
    expect(pageMatchesSite('https://user:pw@example.com/', 'example.com')).toBe(false);
    expect(pageMatchesSite('https://www.example.com/', 'accounts.example.com')).toBe(false);
  });

  it('never matches a site without a real host', () => {
    expect(siteHost('com')).toBeNull();
    expect(siteHost('')).toBeNull();
    expect(siteHost('WWW.Example.COM/path')).toBe('example.com');
    expect(pageMatchesSite('https://anything.com/', 'com')).toBe(false);
  });

  it('lists only the logins of the task hosts for the prompt', () => {
    const names = [
      { name: 'LinkedIn', site: 'linkedin.com' },
      { name: 'Bank', site: 'https://bank.example' },
    ];
    expect(loginsFor(names, ['www.linkedin.com'])).toEqual([names[0]]);
    expect(loginsFor(names, ['mail.google.com'])).toEqual([]);
    const prompt = loginsPart(loginsFor(names, ['linkedin.com']));
    expect(prompt).toContain('LinkedIn (linkedin.com)');
    expect(prompt).not.toContain('Bank');
  });
});

describe('placeholders', () => {
  it('reads both forms, and only a placeholder alone', () => {
    expect(parsePlaceholder('{{secret:LinkedIn}}')).toEqual({ name: 'LinkedIn', part: 'secret' });
    expect(parsePlaceholder(' {{secret: My bank |username}} ')).toEqual({
      name: 'My bank',
      part: 'username',
    });
    expect(parsePlaceholder('hello {{secret:LinkedIn}}')).toBeNull();
    expect(parsePlaceholder('{{secret:a}}{{secret:b}}')).toBeNull();
  });

  it('finds a name case-insensitively and exactly, never an ambiguous one', () => {
    const names = [
      { name: 'LinkedIn', site: 'linkedin.com' },
      { name: 'Mail', site: 'a.example' },
      { name: 'mail', site: 'b.example' },
    ];
    expect(findLogin(names, 'linkedin')).toEqual(names[0]);
    expect(findLogin(names, 'Linked')).toBeNull();
    expect(findLogin(names, 'MAIL')).toBe('ambiguous');
  });
});

describe('the masker', () => {
  it('hides a value in a string, in MCP content and with spaces put in', () => {
    const masker = new SecretMasker();
    expect(masker.mask('nothing filled')).toBe('nothing filled');
    masker.add('LinkedIn', 'secret', PASSWORD);
    masker.add('LinkedIn', 'username', USERNAME);
    expect(masker.maskText(`fill('${PASSWORD}')`)).toBe("fill('{{secret:LinkedIn}}')");
    const content = [{ type: 'text', text: `user ${USERNAME} and ${PASSWORD}` }];
    expect(JSON.stringify(masker.mask(content))).not.toContain(PASSWORD);
    expect(masker.mask(content)).toEqual([
      { type: 'text', text: 'user {{secret:LinkedIn|username}} and {{secret:LinkedIn}}' },
    ]);
    expect(masker.maskText('M a d e - u p  p a s s\n7731!')).toBe('{{secret:LinkedIn}}');
    expect(masker.maskText('nothing here')).toBe('nothing here');
  });

  it('hides a value written in code, in a link and in HTML', () => {
    const masker = new SecretMasker();
    const value = `it's "quoted" & <b>`;
    masker.add('Odd', 'secret', value);
    for (const form of [
      `fill('it\\'s "quoted" & <b>')`,
      `"it's \\"quoted\\" & <b>"`,
      encodeURIComponent(value),
      'it&#39;s &quot;quoted&quot; &amp; &lt;b&gt;',
    ]) {
      expect(masker.maskText(form)).not.toMatch(/quoted/);
    }
  });

  it('hides a value cut off at the end of a text', () => {
    const masker = new SecretMasker();
    masker.add('LinkedIn', 'secret', PASSWORD);
    const cut = `typed ${PASSWORD}`.slice(0, 14);
    expect(masker.maskText(cut)).toBe('typed {{secret:LinkedIn}}');
  });
});

/* -------------------------------------------------------------------------- */

const LOGIN_FORM = [
  '- main [ref=e1]:',
  '  - textbox "Email or phone" [ref=e2]',
  '  - textbox "Password" [ref=e3]',
  '  - searchbox "Search" [ref=e4]',
  '  - textbox "Message" [ref=e5]',
  '  - button "Sign in" [ref=e6] [cursor=pointer]',
];

function fakeVault(names = [{ name: 'LinkedIn', site: 'linkedin.com' }]) {
  const state = {
    open: true,
    values: { secret: PASSWORD, username: USERNAME } as Record<string, string>,
  };
  const fills: { name: string; host: string; allowed: boolean; reason: string }[] = [];
  const secrets: TaskSecrets = {
    names: () => names,
    isOpen: () => state.open,
    valueOf: (_name: string, part: SecretPart) =>
      state.open ? (state.values[part] ?? null) : null,
    recordFill: (fill) => fills.push(fill),
  };
  return { secrets, state, fills };
}

function gateFor(kind: AgentTaskKind, secrets: TaskSecrets | null) {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-fill-test-'));
  folders.push(dir);
  mkdirSync(join(dir, 'pages'));
  const payload: Record<string, unknown> =
    kind === 'gmail_send' ? { to: 'a@b.example', subject: 'Hi', body: 'Hello' } : {};
  const gate = new BrowserGate(
    {
      task: { id: 't1', kind, status: 'running', payload } as AgentTask,
      halted: () => null,
      permit: () => ({ ok: true }),
      release: () => undefined,
    },
    dir,
    [],
    [],
    secrets,
  );
  let n = 0;
  const page = (address: string, lines = LOGIN_FORM): void => {
    n += 1;
    writeFileSync(join(dir, 'pages', `${n}.yml`), lines.join('\n'));
    gate.after('mcp__playwright__browser_snapshot', {}, [
      { type: 'text', text: `- Page URL: ${address}\n- [Snapshot](pages/${n}.yml)` },
    ]);
  };
  const type = (target: string, text: string, more: Record<string, unknown> = {}) =>
    gate.before('mcp__playwright__browser_type', { target, element: 'field', text, ...more }, 'c');
  return { gate, page, type, dir };
}

describe('the gate fills a saved login', () => {
  it('puts the value in on its own site, and records the fill', () => {
    const vault = fakeVault();
    const { gate, page, type } = gateFor('linkedin_search', vault.secrets);
    page(LOGIN_PAGE);
    const user = type('e2', '{{secret:LinkedIn|username}}');
    const pass = type('e3', '{{secret:linkedin}}');
    expect(user).toEqual({
      allow: true,
      input: { target: 'e2', element: 'field', text: USERNAME },
    });
    expect(pass.allow && pass.input?.['text']).toBe(PASSWORD);
    expect(vault.fills.map((f) => [f.name, f.host, f.allowed])).toEqual([
      ['LinkedIn', 'www.linkedin.com', true],
      ['LinkedIn', 'www.linkedin.com', true],
    ]);
    expect(JSON.stringify(vault.fills)).not.toContain(PASSWORD);
    expect(gate.masker.size).toBe(2);
  });

  it('fills in browser_fill_form, field by field', () => {
    const vault = fakeVault();
    const { gate, page } = gateFor('linkedin_search', vault.secrets);
    page(LOGIN_PAGE);
    const verdict = gate.before('mcp__playwright__browser_fill_form', {
      fields: [
        { target: 'e2', name: 'Email', type: 'textbox', value: '{{secret:LinkedIn|username}}' },
        { target: 'e3', name: 'Password', type: 'textbox', value: '{{secret:LinkedIn}}' },
      ],
    });
    expect(verdict.allow && verdict.input?.['fields']).toEqual([
      { target: 'e2', name: 'Email', type: 'textbox', value: USERNAME },
      { target: 'e3', name: 'Password', type: 'textbox', value: PASSWORD },
    ]);
  });

  it('refuses another site, a locked vault, an unknown name and a short value', () => {
    const vault = fakeVault([{ name: 'LinkedIn', site: 'other.example' }]);
    const { page, type } = gateFor('linkedin_search', vault.secrets);
    page(LOGIN_PAGE);
    expect(type('e3', '{{secret:LinkedIn}}')).toEqual({
      allow: false,
      reason: 'LinkedIn belongs to other.example, not to this page.',
    });
    expect(type('e3', '{{secret:Nobody}}')).toMatchObject({
      reason: 'There is no saved login called Nobody for a site.',
    });

    const locked = fakeVault();
    locked.state.open = false;
    const second = gateFor('linkedin_search', locked.secrets);
    second.page(LOGIN_PAGE);
    expect(second.type('e3', '{{secret:LinkedIn}}')).toMatchObject({
      reason: 'The vault is locked. Your Master opens it under Settings, Passwords and secrets.',
    });

    const short = fakeVault();
    short.state.values['secret'] = '12345';
    const third = gateFor('linkedin_search', short.secrets);
    third.page(LOGIN_PAGE);
    expect(third.type('e3', '{{secret:LinkedIn}}')).toMatchObject({
      reason: 'This value is too short to hide; your Master types it.',
    });
    expect(vault.fills.every((f) => !f.allowed)).toBe(true);
    expect(short.fills.map((f) => f.allowed)).toEqual([false]);
  });

  it('puts a login only into its own field, never into a search box or a message', () => {
    const vault = fakeVault();
    const { page, type } = gateFor('gmail_send', vault.secrets);
    page('https://mail.google.com/mail/u/0/');
    const mailVault = vault.secrets.names();
    mailVault[0] = { name: 'LinkedIn', site: 'google.com' };
    expect(type('e4', '{{secret:LinkedIn}}').allow).toBe(false);
    expect(type('e5', '{{secret:LinkedIn}}').allow).toBe(false);
    expect(type('e2', '{{secret:LinkedIn}}').allow).toBe(false);
    expect(type('e3', '{{secret:LinkedIn|username}}').allow).toBe(false);
    expect(type('e3', 'my {{secret:LinkedIn}}')).toMatchObject({ allow: false });
  });

  it('never presses Enter with a login, and refuses a placeholder in any other tool', () => {
    const { gate, page, type } = gateFor('linkedin_search', fakeVault().secrets);
    page(LOGIN_PAGE);
    expect(type('e3', '{{secret:LinkedIn}}', { submit: true }).allow).toBe(false);
    for (const [tool, input] of [
      [
        'mcp__playwright__browser_navigate',
        { url: 'https://www.linkedin.com/?q={{secret:LinkedIn}}' },
      ],
      ['mcp__playwright__browser_select_option', { target: 'e2', values: ['{{secret:LinkedIn}}'] }],
      ['mcp__alterego__report_task_result', { ok: true, summary: '{{secret:LinkedIn}}' }],
      ['mcp__alterego__ask_master', { question: '{{secret:LinkedIn}}' }],
      ['Read', { file_path: '{{secret:LinkedIn}}' }],
    ] as const) {
      expect(gate.before(tool, input as Record<string, unknown>)).toEqual({
        allow: false,
        reason:
          'A saved login is typed only with browser_type or browser_fill_form, alone in its own field.',
      });
    }
  });

  it('refuses Grep after a fill, and allows it before', () => {
    const { gate, page, type, dir } = gateFor('linkedin_search', fakeVault().secrets);
    page(LOGIN_PAGE);
    const grep = () => gate.before('Grep', { pattern: 'x', path: join(dir, 'pages') });
    expect(grep().allow).toBe(true);
    expect(type('e3', '{{secret:LinkedIn}}').allow).toBe(true);
    expect(grep()).toEqual({ allow: false, reason: 'Read the page file instead.' });
  });

  it('is not available without a vault', () => {
    const { page, type } = gateFor('linkedin_search', null);
    page(LOGIN_PAGE);
    expect(type('e3', '{{secret:LinkedIn}}')).toMatchObject({ allow: false });
  });

  it('hides the value in what the model reads back after the step', async () => {
    const { gate, page, type } = gateFor('linkedin_search', fakeVault().secrets);
    page(LOGIN_PAGE);
    type('e3', '{{secret:LinkedIn}}');
    const hooks = gateHooks(gate, new Set());
    const after = hooks.PostToolUse[0]?.hooks[0];
    const output = await after?.(
      {
        hook_event_name: 'PostToolUse',
        tool_name: 'mcp__playwright__browser_type',
        tool_input: { target: 'e3', text: PASSWORD },
        tool_response: [
          { type: 'text', text: `### Ran Playwright code\nawait page.fill('${PASSWORD}');` },
        ],
        tool_use_id: 'c',
        session_id: 's',
        transcript_path: '',
        cwd: '',
      },
      'c',
      { signal: new AbortController().signal },
    );
    const shown = JSON.stringify(output);
    expect(shown).not.toContain(PASSWORD);
    expect(shown).toContain('{{secret:LinkedIn}}');
  });
});

/* -------------------------------------------------------------------------- */

describe('a whole task that fills a login', () => {
  it('leaves the value in no event, no audit row and no log line', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'alter-ego-fill-run-'));
    folders.push(dir);
    const db = openDatabase(join(dir, 'alter-ego.sqlite'));
    runMigrations(db, allMigrations);
    const audit = new AuditRepository(db);
    const credentials = new OwnerCredentialRepository(db);
    const { hash, salt } = hashPassphrase('made-up passphrase');
    credentials.create(hash, salt);
    const small: ScryptOptions = { n: 1024, r: 8, p: 1 };
    const vault = new SecretsService(db, dir, credentials, audit, small);
    await vault.setup(OWNER, 'made-up passphrase');
    vault.create(OWNER, {
      name: 'LinkedIn',
      site: 'https://www.linkedin.com',
      username: USERNAME,
      secret: PASSWORD,
    });

    const service = new AgentService(
      new AgentTaskRepository(db),
      new AgentEventRepository(db),
      audit,
      new EffectLedgerRepository(db),
      createExpertLimits(db, () => new Date()),
      () => new Date(),
    );
    const written: string[] = [];
    const capture = (chunk: unknown): boolean => {
      written.push(String(chunk));
      return true;
    };
    vi.spyOn(process.stdout, 'write').mockImplementation(capture);
    vi.spyOn(process.stderr, 'write').mockImplementation(capture);

    let prompt = '';
    const factory: SessionFactory = (request) => {
      prompt = request.prompt;
      const work = mkdtempSync(join(tmpdir(), 'alter-ego-fill-session-'));
      folders.push(work);
      mkdirSync(join(work, 'pages'));
      const gate = new BrowserGate(request.guard, work, [], [], request.secrets, request.masker);
      const queue: SessionEvent[] = [];
      const session: AgentSession = {
        events: (async function* () {
          await Promise.resolve();
          writeFileSync(join(work, 'pages', '1.yml'), LOGIN_FORM.join('\n'));
          gate.after('mcp__playwright__browser_snapshot', {}, [
            { type: 'text', text: `- Page URL: ${LOGIN_PAGE}\n- [Snapshot](pages/1.yml)` },
          ]);
          const typed = gate.before(
            'mcp__playwright__browser_type',
            { target: 'e3', element: 'Password', text: '{{secret:LinkedIn}}' },
            'c1',
          );
          const value = typed.allow ? String(typed.input?.['text']) : 'refused';
          queue.push(
            { kind: 'tool', name: 'mcp__playwright__browser_type', input: { text: value } },
            { kind: 'tool_result', summary: `await page.fill('${value}')`, isError: false },
            { kind: 'tool_result', summary: `cut short: ${value}`.slice(0, 15), isError: false },
            { kind: 'assistant', text: `The field now holds ${value}.` },
            { kind: 'error', message: `locator.fill failed for ${value}` },
          );
          request.onReport({
            ok: true,
            summary: `Signed in with ${value}`,
            warning: false,
            details: { value },
          });
          yield* queue;
        })(),
        send: () => undefined,
        stop: () => Promise.resolve(),
      };
      return session;
    };

    const briefs = createExpertBriefs(db, () => new Date());
    const runner = new AgentRunner(
      service,
      briefs,
      factory,
      new AppMetaRepository(db),
      null,
      null,
      vault,
    );
    service.create(OWNER, {
      kind: 'linkedin_search',
      payload: { keywords: 'developer', location: 'Berlin', easyApplyOnly: true },
    });
    runner.start(OWNER);
    const end = Date.now() + 3000;
    while (runner.status(OWNER).state !== 'idle' && Date.now() < end) {
      await new Promise((r) => setTimeout(r, 10));
    }
    vi.restoreAllMocks();

    expect(prompt).toContain('Saved logins you may use, each only on its own site: LinkedIn');
    expect(prompt).not.toContain(PASSWORD);
    const events = db.prepare('SELECT * FROM agent_event').all();
    const audits = db.prepare('SELECT * FROM audit_log').all();
    const tasks = db.prepare('SELECT * FROM agent_task').all();
    for (const rows of [events, audits]) {
      const text = JSON.stringify(rows);
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toContain('Made-up pass');
    }
    expect(JSON.stringify(events)).toContain(
      'Filled the saved login LinkedIn on www.linkedin.com.',
    );
    expect(
      (audits as { action: string; decision: string }[]).some(
        (a) => a.action === 'secrets.fill' && a.decision === 'allow',
      ),
    ).toBe(true);
    expect(written.join('')).not.toContain(PASSWORD);
    // The report is the model's own words; it never saw the value, but the summary is masked too.
    expect(JSON.stringify(tasks)).not.toContain(PASSWORD);
    db.close();
  });
});

describe('the prompt of a task', () => {
  it('names the logins of the task sites only', () => {
    const brief = {
      expert: 'x',
      instructions: 'Do it.',
      sites: ['linkedin.com'],
      follows: false,
      title: 'T',
      confirm: 'Done.',
      input: [],
      settings: [],
      result: [],
      rules: [],
      usesProfile: false,
    };
    const with_ = buildTaskPrompt('t', brief, '', [], undefined, 'I am me.', [
      { name: 'LinkedIn', site: 'linkedin.com' },
    ]);
    expect(with_).toContain('LinkedIn (linkedin.com)');
    expect(buildTaskPrompt('t', brief, '', [], undefined, 'I am me.')).not.toContain(
      'Saved logins',
    );
  });
});
