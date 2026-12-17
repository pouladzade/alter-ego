import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { AgentTask, AgentTaskKind } from '@alter-ego/shared';
import { linkedinJobId } from '@alter-ego/storage';
import { isChangingButton, isFinalButton, isFinalText, normalize } from './action-words';
import type { PageNode } from './page-snapshot';
import { ancestors, descendants, fullText, parseSnapshot, visibleText } from './page-snapshot';

export type Verdict =
  { allow: true; input?: Record<string, unknown> } | { allow: false; reason: string };

/** What the rest of the app decides and records; the gate only looks at the page. */
export interface TaskGuard {
  task: AgentTask;
  /** A reason to refuse every step (Stop was pressed), or null. */
  halted(): string | null;
  /** Checks limits and repeats, and writes the action down. Called right before it happens. */
  permit(): { ok: true } | { ok: false; reason: string };
  /** The permitted click certainly did not happen. */
  release(note: string): void;
}

const PREFIX = 'mcp__playwright__';
const REF = /^(f\d+)?e\d+$/;
const BUTTONS = new Set(['button', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'switch']);
const ACTING = new Set([...BUTTONS, 'link', 'tab', 'option', 'checkbox', 'radio']);
const PLAIN = new Set(['generic', 'img', 'link']);
const FREE_TOOLS = new Set([
  'browser_snapshot',
  'browser_find',
  'browser_wait_for',
  'browser_take_screenshot',
  'browser_hover',
  'browser_navigate_back',
  'browser_resize',
]);
const SAFE_KEYS =
  /^(Escape|Tab|Shift\+Tab|Arrow(Up|Down|Left|Right)|Home|End|Page(Up|Down)|Backspace|Control\+a|ControlOrMeta\+a)$/i;
const SEARCH_FIELD =
  /search|suche|find|title|titel|skill|company|unternehmen|job|location|city|state|zip|\bort\b|stadt|region/;

const SITES: Record<AgentTaskKind, string> = {
  linkedin_search: 'linkedin.com',
  linkedin_apply: 'linkedin.com',
  gmail_read: 'mail.google.com',
  gmail_send: 'mail.google.com',
};

/** The one button that completes each kind of task. Reading tasks have none. */
const FINAL_FOR: Partial<Record<AgentTaskKind, RegExp>> = {
  linkedin_apply:
    /^(submit|send)( your| my)?( application)?( now)?$|^bewerbung (jetzt )?(senden|absenden|abschicken|einreichen)$|^(absenden|einreichen)$/,
  gmail_send: /^(send|senden)( \W?(ctrl|strg|⌘|cmd).*)?$/,
};

/** Buttons that change something, but belong to filling in this task's own form. */
const HARMLESS: Partial<Record<AgentTaskKind, RegExp>> = {
  linkedin_apply:
    /^(save|edit|remove|discard|confirm|label|follow|unfollow|move|mark|speichern|bearbeiten|entfernen|verwerfen|bestätigen|folgen)\b/,
  gmail_send:
    /^(compose|discard|edit|save|remove|confirm|schreiben|verwerfen|bearbeiten|speichern|entfernen|bestätigen)\b/,
};

const allow: Verdict = { allow: true };
function refuse(reason: string): Verdict {
  return { allow: false, reason };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Text without spaces and line breaks, which fields and pages change freely. */
function squeeze(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, '');
}

/** All text in a tool response, whatever shape it arrives in. */
function responseText(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(responseText).join('\n');
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return responseText(record['text'] ?? record['content'] ?? '');
  }
  return '';
}

/**
 * Checks every browser step of one task right before it happens. Reading tasks
 * cannot send or change anything, whatever the model was told. A sending task
 * gets one kind of final button, on the right page, with the right content, and
 * only with a permit. Anything the gate does not understand is refused.
 */
export class BrowserGate {
  private nodes = new Map<string, PageNode>();
  private address: string | null = null;
  private jobId: string | null = null;
  /** Element that has the keyboard, when the gate knows it. */
  private focus: PageNode | null = null;
  private typed = '';
  private permitted: string | null = null;
  private readonly target: string | null;

  constructor(
    private readonly guard: TaskGuard,
    /** Folder of this session; page files and nothing else may be read from it. */
    private readonly workDir: string,
    private readonly readable: readonly string[] = [],
  ) {
    const { kind, payload } = guard.task;
    this.target = kind === 'linkedin_apply' ? linkedinJobId(text(payload['jobUrl'])) : null;
  }

  private get kind(): AgentTaskKind {
    return this.guard.task.kind;
  }

  before(tool: string, input: Record<string, unknown>, id = ''): Verdict {
    const halted = this.guard.halted();
    if (halted !== null) {
      return refuse(halted);
    }
    if (tool === 'Read' || tool === 'Grep') {
      return this.checkFile(text(input['file_path'] ?? input['path']));
    }
    if (tool.startsWith('mcp__alterego__')) {
      return allow;
    }
    if (!tool.startsWith(PREFIX)) {
      return refuse(`${tool} is not available in this task.`);
    }
    return this.checkBrowser(tool.slice(PREFIX.length), input, id);
  }

  /** Learns the new state of the page from what the tool returned. */
  after(
    tool: string,
    input: Record<string, unknown>,
    response: unknown,
    id = '',
    failed = false,
  ): void {
    const result = responseText(response);
    const permitted = this.permitted !== null && this.permitted === id;
    this.permitted = permitted ? null : this.permitted;
    if (permitted && failed && /not found in the current page snapshot/i.test(result)) {
      this.guard.release('the button was no longer on the page');
    }
    // Search results quote page text, so nothing is learned from them.
    if (!tool.startsWith(PREFIX) || tool.endsWith('browser_find')) {
      return;
    }
    if (/browser_(tabs|navigate|navigate_back)$/.test(tool)) {
      this.nodes.clear();
      this.focus = null;
    }
    const address =
      /^- Page URL: (\S+)/m.exec(result)?.[1] ??
      /^- \d+: \(current\) \[.*\]\((\S+)\)$/m.exec(result)?.[1];
    if (address !== undefined) {
      this.address = address;
      this.jobId = linkedinJobId(address) ?? (this.isOnSite(address) ? this.jobId : null);
    }
    const file = /\[Snapshot\]\(([^)]+)\)/.exec(result)?.[1];
    const inline = /```yaml\n([\s\S]*?)\n```/.exec(result)?.[1];
    // A partial snapshot hides what is around an element, so only complete ones count.
    const partial = input['target'] !== undefined || input['depth'] !== undefined;
    if (file !== undefined) {
      this.learn(this.readPage(file));
    } else if (inline !== undefined && !partial) {
      this.learn(inline);
    }
  }

  /* ---------------------------------------------------------------------- */

  private checkBrowser(name: string, input: Record<string, unknown>, id: string): Verdict {
    if (FREE_TOOLS.has(name)) {
      if (input['target'] !== undefined && !REF.test(text(input['target']))) {
        return refuse('Use an element reference (such as e12) from the latest snapshot.');
      }
      // Files are named by the tool, inside the session folder.
      const { filename, ...rest } = input;
      return filename === undefined ? allow : { allow: true, input: rest };
    }
    switch (name) {
      case 'browser_navigate':
        return this.checkAddress(text(input['url']));
      case 'browser_tabs':
        if (input['isolatedContext'] !== undefined) {
          return refuse('Use the normal browser window.');
        }
        return input['url'] === undefined ? allow : this.checkAddress(text(input['url']));
      case 'browser_handle_dialog':
        return input['accept'] === true
          ? refuse('Browser dialogs may only be dismissed. Call this with accept=false.')
          : allow;
      case 'browser_click':
        return this.checkClick(input, id);
      case 'browser_type':
        return this.checkType(input);
      case 'browser_fill_form':
        return this.checkForm(input);
      case 'browser_select_option':
        return this.withElement(input, () => allow);
      case 'browser_press_key':
        return this.checkKey(text(input['key']));
      default:
        return refuse(
          `${name} is switched off. Use navigate, snapshot, click, type, fill_form, select_option and wait_for.`,
        );
    }
  }

  private isOnSite(address: string): boolean {
    try {
      const url = new URL(address);
      const site = SITES[this.kind];
      return (
        url.protocol === 'https:' && (url.hostname === site || url.hostname.endsWith(`.${site}`))
      );
    } catch {
      return false;
    }
  }

  private checkAddress(address: string): Verdict {
    if (!this.isOnSite(address)) {
      return refuse(`This task may only open https pages of ${SITES[this.kind]}.`);
    }
    const url = new URL(address);
    if (/logout|signout/i.test(url.pathname) || url.searchParams.has('logout')) {
      return refuse('Signing out is not part of this task.');
    }
    if (SITES[this.kind] !== 'mail.google.com') {
      return allow;
    }
    const given = ['to', 'cc', 'bcc', 'su', 'body'].filter((key) => url.searchParams.has(key));
    if (given.length === 0) {
      return allow;
    }
    if (this.kind !== 'gmail_send' || given.includes('cc') || given.includes('bcc')) {
      return refuse('This address would start an email that is not part of this task.');
    }
    for (const [key, name] of [
      ['to', 'to'],
      ['su', 'subject'],
      ['body', 'body'],
    ] as const) {
      const value = url.searchParams.get(key);
      if (value !== null && squeeze(value) !== this.wanted(name)) {
        return refuse(`The ${name} in this address is not exactly the one in the task.`);
      }
    }
    this.typed += given.map((key) => squeeze(url.searchParams.get(key) ?? '')).join('');
    return allow;
  }

  private withElement(input: Record<string, unknown>, then: (node: PageNode) => Verdict): Verdict {
    if (this.address === null || !this.isOnSite(this.address)) {
      return refuse(
        `The open page is not on ${SITES[this.kind]}. Go back, or take a snapshot if this is wrong.`,
      );
    }
    const ref = text(input['target']);
    if (!REF.test(ref)) {
      return refuse('Use an element reference (such as e12) from the latest snapshot.');
    }
    const node = this.nodes.get(ref);
    return node
      ? then(node)
      : refuse(`${ref} is not in the latest snapshot. Take a new, complete snapshot.`);
  }

  private checkClick(input: Record<string, unknown>, id: string): Verdict {
    return this.withElement(input, (clicked) => {
      const around = [clicked, ...ancestors(clicked)].filter((n) => ACTING.has(n.role));
      const inside = descendants(clicked).filter((n) => BUTTONS.has(n.role));
      if (!BUTTONS.has(clicked.role) && inside.some((n) => isFinalButton(this.label(n)))) {
        return refuse('There is a final button inside this area. Click the exact element instead.');
      }
      for (const node of around.length > 0 ? around : [clicked]) {
        const verdict = this.checkPress(node, input, id);
        if (verdict) {
          return verdict;
        }
      }
      this.focus = around[0] ?? clicked;
      return allow;
    });
  }

  private label(node: PageNode): string {
    return normalize(node.name || fullText(node));
  }

  /** A verdict for pressing this element, or null when it is harmless. */
  private checkPress(node: PageNode, input: Record<string, unknown>, id: string): Verdict | null {
    const label = this.label(node);
    // A button can be called one thing and show another, so every reading of it counts.
    const readings = [node.name, visibleText(node), fullText(node)].map(normalize).filter(Boolean);
    if (node.url !== null && /^[a-z][a-z\d+.-]*:/i.test(node.url) && !this.isOnSite(node.url)) {
      return refuse(`This link leaves ${SITES[this.kind]}. It is not part of this task.`);
    }
    const isButton = BUTTONS.has(node.role);
    if (readings.some(isButton ? isFinalButton : isFinalText)) {
      return this.checkFinal(readings, input, id);
    }
    if (label === '' && (isButton || (node.pointer && PLAIN.has(node.role)))) {
      return refuse('This button has no readable name, so it cannot be checked. Use another way.');
    }
    if (this.kind === 'gmail_send' && node.role === 'option' && label.includes('@')) {
      const to = text(this.guard.task.payload['to']).toLowerCase();
      const addresses: string[] = label.match(/[^\s<>(),;]+@[^\s<>(),;]+/g) ?? [];
      return addresses.every((a) => a === to)
        ? null
        : refuse('This suggestion is a different recipient than the one in the task.');
    }
    if (isButton && isChangingButton(label) && !HARMLESS[this.kind]?.test(label)) {
      return refuse(`"${label.slice(0, 60)}" would change something outside this task.`);
    }
    return null;
  }

  private checkFinal(readings: string[], input: Record<string, unknown>, id: string): Verdict {
    const expected = FINAL_FOR[this.kind];
    const shown = (readings[0] ?? '').slice(0, 60);
    if (!expected) {
      return refuse(`This task only reads. "${shown}" would send or change something.`);
    }
    // `readings` ends with everything inside the element, which may repeat the same words.
    const own = readings.length > 1 ? readings.slice(0, -1) : readings;
    if (
      !own.some((text) => expected.test(text)) ||
      own.some((text) => isFinalButton(text) && !expected.test(text))
    ) {
      return refuse(`"${shown}" is not the final button of this task.`);
    }
    if (input['doubleClick'] === true) {
      return refuse('Click a final button once, not twice.');
    }
    if (this.kind === 'linkedin_apply' && this.target !== null && this.jobId !== this.target) {
      return refuse('The open page is not the job in this task. Open the job link of the task.');
    }
    if (this.kind === 'gmail_send') {
      const missing = ['to', 'subject', 'body'].filter(
        (name) => !this.typed.includes(this.wanted(name)),
      );
      if (missing.length > 0) {
        return refuse(
          `Before sending, fill in exactly what the task says for: ${missing.join(', ')}.`,
        );
      }
    }
    const permit = this.guard.permit();
    if (!permit.ok) {
      return refuse(permit.reason);
    }
    this.permitted = id;
    return allow;
  }

  private checkType(input: Record<string, unknown>): Verdict {
    return this.withElement(input, (node) => {
      const value = text(input['text']);
      if (input['submit'] === true && !this.mayEnter(node)) {
        return refuse('Type without submit, then click the button.');
      }
      if (input['slowly'] === true && /[\r\n]/.test(value)) {
        return refuse('Text with line breaks must be typed without slowly.');
      }
      const verdict = this.checkText(node, value);
      if (verdict.allow) {
        this.focus = node;
      }
      return verdict;
    });
  }

  private checkForm(input: Record<string, unknown>): Verdict {
    const fields = Array.isArray(input['fields']) ? (input['fields'] as unknown[]) : [];
    for (const entry of fields) {
      const field = (entry ?? {}) as Record<string, unknown>;
      const typed = field['type'] === 'textbox';
      const verdict = this.withElement(field, (node) =>
        typed ? this.checkText(node, text(field['value'])) : allow,
      );
      if (!verdict.allow) {
        return verdict;
      }
    }
    this.focus = null;
    return allow;
  }

  private checkText(node: PageNode, value: string): Verdict {
    if (FINAL_FOR[this.kind] === undefined) {
      return this.isSearch(node)
        ? allow
        : refuse('This task only reads. It types in search fields only.');
    }
    if (this.kind !== 'gmail_send' || node.role === 'searchbox') {
      return allow;
    }
    const piece = squeeze(value);
    const known = ['to', 'subject', 'body'].some((name) => this.wanted(name).includes(piece));
    if (!known) {
      return refuse('Type the recipient, subject and text exactly as they are in the task.');
    }
    this.typed += piece;
    return allow;
  }

  private wanted(name: string): string {
    return squeeze(text(this.guard.task.payload[name]));
  }

  private isSearch(node: PageNode): boolean {
    const label = normalize(`${node.name} ${node.placeholder}`);
    return (
      node.role === 'searchbox' ||
      (['combobox', 'textbox'].includes(node.role) && SEARCH_FIELD.test(label))
    );
  }

  private checkKey(key: string): Verdict {
    if (SAFE_KEYS.test(key)) {
      if (/tab|escape/i.test(key)) {
        this.focus = null;
      }
      return allow;
    }
    if (key !== 'Enter') {
      return refuse('Single keys can trigger shortcuts. Use click and type instead.');
    }
    if (this.address === null || !this.isOnSite(this.address)) {
      return refuse(`The open page is not on ${SITES[this.kind]}.`);
    }
    return this.focus && this.mayEnter(this.focus)
      ? allow
      : refuse('Enter can send a form. Click the button instead.');
  }

  /** Enter starts a search or picks a suggestion. In a form it could press the final button. */
  private mayEnter(node: PageNode): boolean {
    if (node.role !== 'combobox' && !this.isSearch(node)) {
      return false;
    }
    const finalInForm =
      this.kind === 'linkedin_apply' &&
      [...this.nodes.values()].some((n) => BUTTONS.has(n.role) && isFinalButton(this.label(n)));
    return !finalInForm;
  }

  /* ---------------------------------------------------------------------- */

  private learn(yaml: string): void {
    const found = parseSnapshot(yaml).filter((n) => n.ref !== null);
    this.nodes = new Map(found.map((n) => [n.ref as string, n]));
  }

  private inside(folder: string, path: string): boolean {
    const rest = relative(folder, path);
    return rest !== '' && !rest.startsWith('..') && !isAbsolute(rest);
  }

  private readPage(file: string): string {
    const path = resolve(this.workDir, file);
    return this.inside(this.workDir, path) ? readFileSync(path, 'utf8') : '';
  }

  private checkFile(path: string): Verdict {
    let real: string;
    try {
      real = realpathSync(resolve(this.workDir, path === '' ? '.' : path));
    } catch {
      return refuse('This file does not exist.');
    }
    const folders = [this.workDir, ...this.readable].map((f) => {
      try {
        return realpathSync(f);
      } catch {
        return join(f);
      }
    });
    return folders.some((f) => real === f || this.inside(f, real))
      ? allow
      : refuse('Only the page files of this session can be read.');
  }
}
