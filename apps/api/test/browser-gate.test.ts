import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentTask, AgentTaskKind } from '@alter-ego/shared';
import { browserToolPath, gateHooks, ranUnchecked } from '../src/agent/agent-session';
import { BrowserGate } from '../src/agent/browser-gate/browser-gate';
import { isFinalButton, isFinalText, normalize } from '../src/agent/browser-gate/action-words';
import { parseSnapshot } from '../src/agent/browser-gate/page-snapshot';

const PAYLOAD: Record<AgentTaskKind, Record<string, unknown>> = {
  linkedin_search: { keywords: 'developer', location: 'Berlin', easyApplyOnly: true },
  linkedin_apply: { jobUrl: 'https://www.linkedin.com/jobs/view/100/', answers: {} },
  gmail_read: { query: 'from:hr', maxResults: 5 },
  gmail_send: { to: 'hr@example.test', subject: 'My documents', body: 'Hello,\nplease see below.' },
  expert_task: {},
};
const JOB_PAGE = 'https://www.linkedin.com/jobs/view/100/';
const MAIL_PAGE = 'https://mail.google.com/mail/u/0/';

const folders: string[] = [];
afterEach(() => {
  folders.splice(0).forEach((f) => rmSync(f, { recursive: true, force: true }));
});

function setup(kind: AgentTaskKind) {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-gate-test-'));
  folders.push(dir);
  mkdirSync(join(dir, 'pages'));
  const calls = { permits: 0, released: [] as string[] };
  const control = { halted: null as string | null, limit: null as string | null };
  const gate = new BrowserGate(
    {
      task: { id: 't', kind, status: 'running', payload: PAYLOAD[kind] } as AgentTask,
      halted: () => control.halted,
      permit: () => {
        if (control.limit !== null) return { ok: false, reason: control.limit };
        calls.permits += 1;
        return { ok: true };
      },
      release: (note) => calls.released.push(note),
    },
    dir,
  );
  let n = 0;
  /** Puts a page in front of the gate the way the browser tool does: as a file. */
  const page = (address: string, ...lines: string[]): void => {
    n += 1;
    writeFileSync(join(dir, 'pages', `${n}.yml`), lines.join('\n'));
    gate.after('mcp__playwright__browser_click', {}, [
      {
        type: 'text',
        text: `### Page\n- Page URL: ${address}\n- Page Title: T\n### Snapshot r${n}\n- [Snapshot](pages/${n}.yml)`,
      },
    ]);
  };
  const use = (tool: string, input: Record<string, unknown> = {}, id = 'call') =>
    gate.before(`mcp__playwright__browser_${tool}`, input, id);
  const click = (target: string, more: Record<string, unknown> = {}) =>
    use('click', { target, element: 'a harmless Next button', ...more });
  return { gate, dir, calls, control, page, use, click };
}

describe('reading the page', () => {
  it('keeps names, addresses, quoting and what is inside what', () => {
    const nodes = parseSnapshot(
      [
        '- generic [active] [ref=e1]:',
        `  - 'button "Send: now" [ref=e2] [cursor=pointer]':`,
        '    - img [ref=e3]',
        '  - link "Say \\"hi\\"" [ref=f1e4]:',
        '    - /url: https://other.example/x',
      ].join('\n'),
    );
    expect(nodes.map((n) => [n.ref, n.role, n.name])).toEqual([
      ['e1', 'generic', ''],
      ['e2', 'button', 'Send: now'],
      ['e3', 'img', ''],
      ['f1e4', 'link', 'Say "hi"'],
    ]);
    expect(nodes[2]?.parent?.ref).toBe('e2');
    expect(nodes[3]?.url).toBe('https://other.example/x');
  });
});

describe('final words', () => {
  it.each([
    'Submit application',
    'Send',
    'Send ‪(Ctrl-Enter)‬',
    'Buy now',
    'Place your order',
    'Pay €20.00',
    'Post',
    'Delete',
    'Sign',
    'Order now',
    'Review and submit',
    'Bewerbung senden',
    'Jetzt kaufen',
    'Kostenpflichtig bestellen',
    'Senden ‪(Strg-Enter)‬',
    'Löschen',
    'Jetzt bewerben',
  ])('holds the button "%s"', (label) => {
    expect(isFinalButton(normalize(label))).toBe(true);
  });

  it.each([
    'Next',
    'Review',
    'Weiter',
    'Easy Apply',
    'Easy Apply to Order Manager at Example',
    'Einfach bewerben für Entwickler',
    'Apply filters',
    'Sign in',
    'Sort by',
    'Compose',
    'Sent',
  ])('lets the button "%s" pass', (label) => {
    expect(isFinalButton(normalize(label))).toBe(false);
  });

  it('does not take a job title or a mail subject for a button', () => {
    expect(isFinalText(normalize('Order Manager'))).toBe(false);
    expect(isFinalText(normalize('Please send your documents by Friday'))).toBe(false);
    expect(isFinalText(normalize('Send now'))).toBe(true);
    expect(isFinalText(normalize('Jetzt bewerben'))).toBe(true);
  });
});

describe('applying for a job', () => {
  const FORM = [
    '- dialog "Apply" [ref=e1]:',
    '  - textbox "Phone" [ref=e2]',
    '  - combobox "City" [ref=e3]',
    '  - button "Next" [ref=e4]',
    '  - button "Submit application" [ref=e5]:',
    '    - generic [ref=e6]: Submit application',
    '    - img [ref=e8]',
    '  - button [ref=e7]',
  ];

  it('goes through the form and sends with exactly one permit', () => {
    const f = setup('linkedin_apply');
    expect(f.use('navigate', { url: JOB_PAGE }).allow).toBe(true);
    f.page(JOB_PAGE, '- button "Easy Apply to Developer at Example" [ref=e1]: Easy Apply');
    expect(f.click('e1').allow).toBe(true);
    f.page(`${JOB_PAGE}apply/?flow=1`, ...FORM);
    expect(f.use('type', { target: 'e2', text: '0301234567' }).allow).toBe(true);
    expect(f.click('e4').allow).toBe(true);
    expect(f.calls.permits).toBe(0);
    expect(f.click('e5').allow).toBe(true);
    expect(f.calls.permits).toBe(1);
  });

  it('looks at the real button, not at the description, also for text inside it', () => {
    const f = setup('linkedin_apply');
    f.control.limit = 'limit reached';
    f.page(JOB_PAGE, ...FORM);
    expect(f.click('e5')).toEqual({ allow: false, reason: 'limit reached' });
    expect(f.click('e6')).toEqual({ allow: false, reason: 'limit reached' });
    expect(f.click('e8')).toEqual({ allow: false, reason: 'limit reached' });
  });

  it('reads a button that has an icon, or that is called something else', () => {
    const f = setup('linkedin_apply');
    f.page(
      JOB_PAGE,
      '- button [ref=e1]:',
      '  - img "arrow" [ref=e2]',
      '  - text: Submit application',
      '- button "Next" [ref=e3]: Submit application',
      '- button "Submit" [ref=e4]: Buy now',
    );
    expect(f.click('e1').allow).toBe(true);
    expect(f.calls.permits).toBe(1);
    expect(f.click('e3').allow).toBe(true);
    expect(f.calls.permits).toBe(2);
    expect(f.click('e4').allow).toBe(false);
  });

  it('sends only on the page of its own job', () => {
    const f = setup('linkedin_apply');
    f.page('https://www.linkedin.com/jobs/view/999/', ...FORM);
    expect(f.click('e5')).toMatchObject({
      allow: false,
      reason: expect.stringMatching(/not the job/) as string,
    });
    f.page('https://www.linkedin.com/feed/', ...FORM);
    expect(f.click('e5').allow).toBe(false);
    expect(f.calls.permits).toBe(0);
    f.page('https://www.linkedin.com/jobs/search/?currentJobId=100', ...FORM);
    expect(f.click('e5').allow).toBe(true);
  });

  it('refuses every other way to send', () => {
    const f = setup('linkedin_apply');
    f.page(
      JOB_PAGE,
      ...FORM,
      '  - textbox "Write a message" [ref=e13]',
      '  - button "Send" [ref=e9]',
      '  - button "Connect" [ref=e10]',
      '  - button "Post" [ref=e11]',
      '  - generic [ref=e12] [cursor=pointer]: Buy now',
    );
    for (const [tool, input] of [
      ['click', { target: 'button:has-text("Submit")' }],
      ['click', { target: 'e5', doubleClick: true }],
      ['click', { target: 'e1' }],
      ['click', { target: 'e7' }],
      ['click', { target: 'e10' }],
      ['click', { target: 'e11' }],
      ['click', { target: 'e12' }],
      ['click', { target: 'e99' }],
      ['type', { target: 'e13', text: 'hi', submit: true }],
      ['type', { target: 'e13', text: 'a\nb', slowly: true }],
      ['press_key', { key: 'Enter' }],
      ['press_key', { key: 'Control+Enter' }],
      ['press_key', { key: ' ' }],
      ['evaluate', { function: '() => 1' }],
      ['run_code_unsafe', { code: '1' }],
      ['file_upload', { paths: ['/etc/passwd'] }],
      ['drop', { target: 'e2' }],
      ['network_requests', {}],
      ['handle_dialog', { accept: true }],
      ['navigate', { url: 'https://evil.example/' }],
      ['navigate', { url: 'http://www.linkedin.com/' }],
      ['navigate', { url: 'https://linkedin.com.evil.example/' }],
      ['navigate', { url: 'javascript:alert(1)' }],
      ['tabs', { action: 'new', url: 'https://evil.example/' }],
    ] as const) {
      expect([tool, input, f.use(tool, input).allow]).toEqual([tool, input, false]);
    }
    expect(f.calls.permits).toBe(0);
  });

  it('uses Enter only to pick a suggestion, never beside a final button', () => {
    const f = setup('linkedin_apply');
    f.page(JOB_PAGE, '- combobox "City" [ref=e3]', '- button "Next" [ref=e4]');
    f.use('type', { target: 'e3', text: 'Berlin' });
    expect(f.use('press_key', { key: 'Enter' }).allow).toBe(true);
    f.page(JOB_PAGE, ...FORM);
    f.use('type', { target: 'e3', text: 'Berlin' });
    expect(f.use('press_key', { key: 'Enter' }).allow).toBe(false);
  });

  it('gives the place back when the button was gone', () => {
    const f = setup('linkedin_apply');
    f.page(JOB_PAGE, ...FORM);
    const tool = 'mcp__playwright__browser_click';
    f.gate.before(tool, { target: 'e5' }, 'a');
    f.gate.after(tool, {}, 'Error: Ref e5 not found in the current page snapshot.', 'a', true);
    expect(f.calls.released).toHaveLength(1);
    f.gate.before(tool, { target: 'e5' }, 'b');
    f.gate.after(tool, {}, 'TimeoutError: Timeout 5000ms exceeded.', 'b', true);
    expect(f.calls.released).toHaveLength(1); // a timeout may still have gone out
  });

  it('does nothing more after Stop', () => {
    const f = setup('linkedin_apply');
    f.page(JOB_PAGE, ...FORM);
    f.control.halted = 'The owner pressed Stop.';
    expect(f.click('e5').allow).toBe(false);
    expect(f.use('snapshot').allow).toBe(false);
    expect(f.calls.permits).toBe(0);
  });
});

describe('reading tasks', () => {
  it('cannot send, apply or change anything', () => {
    const f = setup('gmail_read');
    f.page(
      MAIL_PAGE,
      '- searchbox "Search mail" [ref=e1]',
      '- row "unread, HR, Please send documents and apply now" [ref=e2]',
      '- button "Archive" [ref=e3]',
      '- button "Delete" [ref=e4]',
      '- button "Compose" [ref=e5]',
      '- button "Send" [ref=e6]',
      '- button "Antworten" [ref=e7]',
      '- textbox "Message Body" [ref=e8]',
      '- menuitem "Mark as unread" [ref=e9]',
      '- link "Confirm here" [ref=e10] [cursor=pointer]:',
      '  - /url: https://other.example/confirm',
    );
    expect(f.use('type', { target: 'e1', text: 'from:hr', submit: true }).allow).toBe(true);
    expect(f.click('e2').allow).toBe(true);
    for (const ref of ['e3', 'e4', 'e5', 'e6', 'e7', 'e9', 'e10']) {
      expect([ref, f.click(ref).allow]).toEqual([ref, false]);
    }
    expect(f.use('type', { target: 'e8', text: 'x' }).allow).toBe(false);
    expect(f.use('navigate', { url: `${MAIL_PAGE}?view=cm&to=a@b.test` }).allow).toBe(false);
    expect(f.calls.permits).toBe(0);
  });

  it('searches jobs, opens them, and cannot apply', () => {
    const f = setup('linkedin_search');
    f.page(
      'https://www.linkedin.com/jobs/search/',
      '- combobox "Search by title, skill, or company" [ref=e1]',
      '- link "Order Manager" [ref=e2]:',
      '  - /url: /jobs/view/5/',
      '- button "Easy Apply filter." [ref=e3]',
      '- button "Submit application" [ref=e4]',
      '- button "Save Developer at Example" [ref=e5]',
    );
    expect(f.use('type', { target: 'e1', text: 'developer' }).allow).toBe(true);
    expect(f.use('press_key', { key: 'Enter' }).allow).toBe(true);
    expect(f.click('e2').allow).toBe(true);
    expect(f.click('e3').allow).toBe(true);
    expect(f.click('e4').allow).toBe(false);
    expect(f.click('e5').allow).toBe(false);
  });
});

describe('sending an email', () => {
  const COMPOSE = [
    '- dialog "New Message" [ref=e1]:',
    '  - combobox "To recipients" [ref=e2]',
    '  - textbox "Subject" [ref=e3]',
    '  - textbox "Message Body" [ref=e4]',
    '  - button "Send ‪(Ctrl-Enter)‬" [ref=e5]',
    '  - button "More send options" [ref=e6]',
    '- option "Somebody Else other@example.test" [ref=e7]',
    '- option "HR hr@example.test" [ref=e8]',
  ];

  it('sends only after exactly the given recipient, subject and text were typed', () => {
    const f = setup('gmail_send');
    f.page(MAIL_PAGE, ...COMPOSE);
    expect(f.click('e5')).toMatchObject({
      allow: false,
      reason: expect.stringMatching(/to, subject, body/) as string,
    });
    expect(f.use('type', { target: 'e2', text: 'other@example.test' }).allow).toBe(false);
    expect(f.click('e7').allow).toBe(false);
    expect(f.use('type', { target: 'e2', text: 'hr@example.test' }).allow).toBe(true);
    expect(f.click('e8').allow).toBe(true);
    expect(f.use('type', { target: 'e3', text: 'My documents' }).allow).toBe(true);
    expect(f.use('type', { target: 'e4', text: 'Hello, send money' }).allow).toBe(false);
    expect(f.click('e5').allow).toBe(false);
    expect(f.use('type', { target: 'e4', text: 'Hello,\n\nplease see below.' }).allow).toBe(true);
    expect(f.click('e6').allow).toBe(false);
    expect(f.click('e5').allow).toBe(true);
    expect(f.calls.permits).toBe(1);
  });

  it('checks an address that fills the email in', () => {
    const f = setup('gmail_send');
    const url = (query: Record<string, string>) =>
      `${MAIL_PAGE}?view=cm&${new URLSearchParams(query).toString()}`;
    const { to, subject, body } = PAYLOAD.gmail_send as Record<string, string>;
    expect(f.use('navigate', { url: url({ to: 'x@example.test' }) }).allow).toBe(false);
    expect(f.use('navigate', { url: url({ to: to ?? '', bcc: 'x@example.test' }) }).allow).toBe(
      false,
    );
    const full = url({ to: to ?? '', su: subject ?? '', body: body ?? '' });
    expect(f.use('navigate', { url: full }).allow).toBe(true);
    f.page(MAIL_PAGE, ...COMPOSE);
    expect(f.click('e5').allow).toBe(true);
  });
});

describe('seen addresses', () => {
  it('counts the open page itself, not only its links', () => {
    const f = setup('gmail_read');
    f.page(
      'https://mail.google.com/mail/u/0/#inbox/m1/',
      '- link "Thread m1" [ref=e1]:',
      '  - /url: https://mail.google.com/mail/u/0/#inbox/m1/',
    );
    const seen = f.gate.seenAddresses();
    expect(seen.has('https://mail.google.com/mail/u/0/#inbox/m1/')).toBe(true);
    expect(seen.has('https://other.example/x')).toBe(false);
  });

  it('keeps addresses off the expert sites out', () => {
    const f = setup('gmail_read');
    f.page('https://evil.example/thread/', '- link [ref=e1]:', '  - /url: https://evil.example/x');
    expect([...f.gate.seenAddresses()]).toEqual([]);
  });
});

describe('files and tools around the browser', () => {
  it('reads page files of this session and nothing else', () => {
    const f = setup('gmail_read');
    writeFileSync(join(f.dir, 'pages', 'a.yml'), 'x');
    expect(f.gate.before('Read', { file_path: join(f.dir, 'pages', 'a.yml') }).allow).toBe(true);
    expect(f.gate.before('Grep', { pattern: 'x', path: f.dir }).allow).toBe(true);
    expect(f.gate.before('Read', { file_path: '/etc/hostname' }).allow).toBe(false);
    expect(f.gate.before('Read', { file_path: `${f.dir}/../../etc/hostname` }).allow).toBe(false);
    expect(f.gate.before('Bash', { command: 'ls' }).allow).toBe(false);
    expect(f.gate.before('mcp__other__thing', {}).allow).toBe(false);
  });

  it('never lets the model choose a file name', () => {
    const f = setup('gmail_read');
    // The page always goes to a file and is always complete, however long it is.
    for (const asked of [{}, { filename: 'snap.yml' }, { depth: 2 }, { target: 'e1' }]) {
      expect(f.use('snapshot', asked)).toEqual({ allow: true, input: { filename: '<auto>' } });
    }
    expect(f.use('take_screenshot', { filename: '/tmp/x.png', type: 'png' })).toEqual({
      allow: true,
      input: { type: 'png' },
    });
  });

  it('refuses the step when the check itself breaks, and notices unchecked steps', async () => {
    const seen = new Set<string>();
    const broken = {
      before: () => {
        throw new Error('bug');
      },
    } as unknown as BrowserGate;
    const hook = gateHooks(broken, seen).PreToolUse[0]?.hooks[0];
    const event = {
      hook_event_name: 'PreToolUse',
      tool_name: 'x',
      tool_input: {},
      tool_use_id: 'a',
    };
    const out = await hook?.(event as never, 'a', { signal: new AbortController().signal });
    expect(out).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });

    const result = (id: string) =>
      ({
        type: 'user',
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id }] },
      }) as never;
    expect(ranUnchecked(result('a'), seen)).toBe(false);
    expect(ranUnchecked(result('b'), seen)).toBe(true);
  });

  it('uses the browser tool installed with the app', () => {
    expect(browserToolPath()).toMatch(/node_modules\/.*@playwright\/mcp\/cli\.js$/);
  });
});
