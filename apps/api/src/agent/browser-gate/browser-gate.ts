import { readFileSync, realpathSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import type { AgentTask, AgentTaskKind } from '@alter-ego/shared';
import type { EffectTarget } from '@alter-ego/storage';
import { linkedinJobId } from '@alter-ego/storage';
import type { TaskPlan } from '../../experts/task-plan';
import {
  isAnswerToPage,
  isApply,
  isChangingButton,
  isFinalButton,
  isFinalText,
  isSecretField,
  isUsualFinal,
  needsAccount,
  normalize,
} from './action-words';
import { inDialog, itemOfButton } from './page-item';
import type { PageNode } from './page-snapshot';
import { ancestors, descendants, fullText, parseSnapshot, visibleText } from './page-snapshot';
import { Trail, isOpenWebsite, tabsIn } from './trail';
import {
  LOCKED_REASON,
  SIGN_IN_BUTTON,
  SecretMasker,
  fieldTakes,
  findLogin,
  hasPlaceholder,
  pageMatchesSite,
  parsePlaceholder,
  siteHost,
} from './secret-fill';
import type { GateLogin, RecordFill } from './secret-fill';

const GUESS_REASON =
  'Text of this task matched a saved password, so the task was stopped and the vault was locked.';

export type Verdict =
  { allow: true; input?: Record<string, unknown> } | { allow: false; reason: string };

/** What the rest of the app decides and records; the gate only looks at the page. */
export interface TaskGuard {
  task: AgentTask;
  /** A reason to refuse every step (Stop was pressed), or null. */
  halted(): string | null;
  /** Checks limits and repeats, and writes the action down. Called right before it happens. */
  permit(seen?: EffectTarget): { ok: true } | { ok: false; reason: string };
  /** The permitted click certainly did not happen. */
  release(note: string): void;
  /** How a task of a file-defined expert is carried out; absent for the fixed kinds. */
  plan?: TaskPlan | null;
  /** The page shows that the action with this key happened. */
  observed?(key: string): void;
  /** A file of the owner is about to go to this website. */
  givesFile?(name: string, site: string): void;
}

const PREFIX = 'mcp__playwright__';
const REF = /^(f\d+)?e\d+$/;
const BUTTONS = new Set(['button', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'switch']);
const ACTING = new Set([...BUTTONS, 'link', 'tab', 'option', 'checkbox', 'radio']);
const PLAIN = new Set(['generic', 'img', 'link']);
/**
 * The browser tool writes the page to a file of its own naming instead of into the
 * answer. A long answer never reaches the gate: the model's client replaces it with a
 * note, and every new button would then be unknown.
 */
const PAGE_TO_FILE = { filename: '<auto>' };
/** At most this many link addresses are kept; the oldest drop. */
const MAX_SEEN_ADDRESSES = 5000;
const FREE_TOOLS = new Set([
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
  /search|looking for|suche|find|title|titel|skill|company|unternehmen|job|location|city|state|zip|\bort\b|stadt|region/;

const SITES: Record<Exclude<AgentTaskKind, 'expert_task'>, string> = {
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

/** The same for a task of a file-defined expert, while it prepares what it may send. */
const PREPARING =
  /^(compose|message|reply|comment|edit|save|remove|discard|label|move|nachricht|schreiben|antworten|kommentieren|bearbeiten|speichern|entfernen|verwerfen)\b/;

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

/** Every string in a response, keys of objects included, whatever shape a tool gives it. */
function allStrings(value: unknown, depth = 0): string {
  if (typeof value === 'string') return value;
  if (depth > 40) return '';
  if (Array.isArray(value)) return value.map((item) => allStrings(item, depth + 1)).join('\n');
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${key}\n${allStrings(item, depth + 1)}`)
      .join('\n');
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
  private readonly plan: TaskPlan | null;
  /** The action this task is in the middle of: its item, its key and where it began. */
  private open: { item: string; target: EffectTarget; page: string | null } | null = null;
  /** Actions that were allowed and that no page has shown as done yet. */
  private readonly unseen = new Map<string, string>();
  private visited = '';
  /** Absolute link addresses seen on the pages of this task, newest kept. */
  private readonly seen = new Set<string>();
  /** For a task that may go where a link leads; null for one that stays on its websites. */
  private readonly trail: Trail | null;
  /** Whether a form has something in it, so that "Apply" now sends it. */
  private filled = false;
  /** The one website that got the owner's files. */
  private fileSite: string | null = null;
  private tab: number | null = null;
  /** Whether a saved login was filled in this task; Grep could then count its letters. */
  private hasFilled = false;
  /** The calls that typed a login; when one fails, its error may quote the value. */
  private readonly fillCalls = new Set<string>();
  /** The fields that hold a login: typing into one could leave a part of it to read. */
  private readonly filledRefs = new Set<string>();
  /**
   * Set when the session must end before the model reads on: it typed a saved password
   * (a guess), or a login's field shows only a part of its value.
   */
  stopReason: string | null = null;
  /** Whether the stop answers a guess: then the vault is locked until the owner opens it. */
  alarm = false;
  private currentId = '';

  constructor(
    private readonly guard: TaskGuard,
    /** Folder of this session; page files and nothing else may be read from it. */
    private readonly workDir: string,
    private readonly readable: readonly string[] = [],
    /** Where the files lie that this task may upload. */
    private readonly uploads: readonly string[] = [],
    /** The saved logins of this task, each with the key the browser tool types its value for. */
    private readonly logins: readonly GateLogin[] = [],
    /** Records every fill, allowed or refused; never given a value. */
    private readonly recordFill: RecordFill | null = null,
    /** Hides the values of this task's logins in what comes back. Shared with the runner. */
    readonly masker: SecretMasker = new SecretMasker(),
    /** Whether the owner's vault is still open; a locked vault fills nothing. */
    private readonly vaultOpen: () => boolean = () => true,
  ) {
    const { kind, payload } = guard.task;
    this.plan = guard.plan ?? null;
    this.trail = this.plan?.start ? new Trail(this.plan.start, this.plan.sites) : null;
    this.target = kind === 'linkedin_apply' ? linkedinJobId(text(payload['jobUrl'])) : null;
  }

  private get kind(): AgentTaskKind {
    return this.guard.task.kind;
  }

  private get sites(): readonly string[] {
    const { kind } = this;
    return kind === 'expert_task' ? (this.plan?.sites ?? []) : [SITES[kind]];
  }

  /** The websites of this task, for a sentence. */
  private get siteNames(): string {
    return this.trail ? 'a website the link of this task leads to' : this.sites.join(', ');
  }

  /** A task that may not send or change anything. */
  private get readsOnly(): boolean {
    return this.kind === 'expert_task'
      ? (this.plan?.outgoing.length ?? 0) === 0
      : FINAL_FOR[this.kind] === undefined;
  }

  before(tool: string, input: Record<string, unknown>, id = ''): Verdict {
    const halted = this.guard.halted();
    if (halted !== null) {
      return refuse(halted);
    }
    this.currentId = id;
    if (this.masker.holdsSecret(input)) {
      // Refusing alone would answer the guess; the session ends instead.
      this.raiseAlarm();
      return refuse(GUESS_REASON);
    }
    const fills = tool === `${PREFIX}browser_type` || tool === `${PREFIX}browser_fill_form`;
    if (!fills && hasPlaceholder(input)) {
      return refuse(
        'A saved login is typed only with browser_type or browser_fill_form, alone in its own field.',
      );
    }
    if (this.hasFilled) {
      const locked = this.afterFill(tool, input);
      if (locked !== null) {
        return refuse(locked);
      }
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
    // Only a line feed starts a line: other line breaks inside typed or page text must not.
    const result = oneKindOfLineBreak(responseText(response));
    // Every string of the answer, such as the file a Read returns, not only its text.
    if (this.showsPassword(oneKindOfLineBreak(allStrings(response)), this.fillCalls.has(id))) {
      this.raiseAlarm();
      return;
    }
    // Only the snapshot section holds the page; a title elsewhere can imitate its link.
    const section = /^### Snapshot[^\n]*\n/m.exec(result);
    const body = section ? result.slice(section.index + section[0].length) : '';
    const file = /^- \[Snapshot\]\(([^)]+)\)$/m.exec(body)?.[1];
    // The page file is checked before anything else, so no early return skips it.
    const page = file === undefined ? null : this.readPage(file);
    if (page !== null && this.showsPassword(page)) {
      this.raiseAlarm();
      return;
    }
    const permitted = this.permitted !== null && this.permitted === id;
    this.permitted = permitted ? null : this.permitted;
    if (permitted && failed && /not found in the current page snapshot/i.test(result)) {
      this.guard.release('the button was no longer on the page');
      this.open = null;
    }
    // Search results quote page text, so nothing is learned from them.
    if (!tool.startsWith(PREFIX) || tool.endsWith('browser_find')) {
      return;
    }
    if (/browser_(tabs|navigate|navigate_back)$/.test(tool)) {
      this.nodes.clear();
      this.focus = null;
    }
    const address = pageAddress(result);
    if (address === null) {
      // Text of the model or of a page can imitate the address line. Then nothing is
      // known about the page until a clean answer, and every step on it is refused.
      this.address = null;
      this.nodes.clear();
      this.focus = null;
      return;
    }
    if (address !== undefined) {
      this.address = address;
      this.visited += `\n${address}`;
      if (tool.endsWith('browser_tabs') && input['action'] === 'close') {
        const index = input['index'];
        this.trail?.closing(typeof index === 'number' ? index : null, this.tab);
      }
      const tabs = tabsIn(result);
      this.tab = tabs.current;
      this.trail?.arrived(address, tabs);
      this.jobId = linkedinJobId(address) ?? (this.isOnSite(address) ? this.jobId : null);
    }
    const inline = /```yaml\n([\s\S]*?)\n```/.exec(body)?.[1];
    // A partial snapshot hides what is around an element, so only complete ones count.
    const partial = input['target'] !== undefined || input['depth'] !== undefined;
    if (page !== null) {
      this.learn(page);
    } else if (inline !== undefined && !partial) {
      this.learn(inline);
    }
    this.checkFilledFields();
  }

  /**
   * A saved password shows only where the browser tool typed it: as its key, in the
   * field the gate filled, and in the code line of the fill itself. Anywhere else, in
   * any writing the masker would hide (another case, spaces, a link), it answers a
   * guess, however the page decoded it, so the output is never read. The masker never
   * hides a password the gate has not checked here.
   */
  private showsPassword(text: string, fillCall = false): boolean {
    const keys = this.logins
      .filter((login) => login.part === 'secret' && login.key !== null)
      .map((login) => login.key as string);
    const rest = text
      .split('\n')
      .filter((raw) => !this.isOwnKeyLine(raw, keys, fillCall))
      .join('\n');
    return keys.some((key) => rest.includes(key)) || this.masker.holdsSecret(rest);
  }

  /** The one line a password may show on: its own field, or the code of its own fill. */
  private isOwnKeyLine(raw: string, keys: readonly string[], fillCall: boolean): boolean {
    // A page file read with Read has a line number in front.
    const line = raw.replace(/^\s*\d+(?:→|\t)/, '').trim();
    const count = keys.reduce((n, key) => n + line.split(key).length - 1, 0);
    if (count !== 1 || this.masker.holdsSecret(line)) return false;
    if (fillCall && /^await [^\n]*\.(fill|pressSequentially)\(/.test(line)) return true;
    const node = parseSnapshot(line)[0];
    const inner = /^<secret>(.*)<\/secret>$/.exec(node?.text.trim() ?? '')?.[1];
    return (
      node !== undefined &&
      node.role === 'textbox' &&
      node.ref !== null &&
      this.filledRefs.has(node.ref) &&
      inner !== undefined &&
      keys.includes(inner)
    );
  }

  raiseAlarm(): void {
    this.alarm = true;
    this.stopReason = GUESS_REASON;
  }

  /**
   * A field that holds a login shows the whole value, which the browser tool has hidden,
   * or nothing. Anything else is a part of it, as a field shorter than the value or a
   * page that changes it leaves, and the session ends before the model reads it.
   */
  private checkFilledFields(): void {
    // A password field drawn again under another reference is checked as well.
    const fields = [...this.nodes.values()]
      .filter(
        (n) =>
          n.role === 'textbox' &&
          n.ref !== null &&
          fieldTakes(normalize(`${n.name} ${n.placeholder}`), 'secret'),
      )
      .map((n) => n.ref as string);
    for (const ref of this.hasFilled ? new Set([...this.filledRefs, ...fields]) : []) {
      const shown = this.nodes.get(ref)?.text.trim() ?? '';
      const inner = /^<secret>(.*)<\/secret>$/.exec(shown)?.[1] ?? shown;
      if (
        shown !== '' &&
        !this.isKey(inner) &&
        parsePlaceholder(inner) === null &&
        !/^[•●*·]+$/.test(shown)
      ) {
        this.stopReason = 'A field shows only a part of a saved login, so the task was stopped.';
      }
    }
  }

  /* ---------------------------------------------------------------------- */

  private checkBrowser(name: string, input: Record<string, unknown>, id: string): Verdict {
    if (hasOddLineBreak(input)) {
      return refuse('Leave line breaks out of this step.');
    }
    if (name !== 'browser_type' && name !== 'browser_fill_form' && hasLineBreak(input)) {
      // A line break could make the answer of the tool look like another page.
      return refuse('Leave line breaks out of this step.');
    }
    if (name === 'browser_snapshot') {
      // Always the complete page: a part of it hides what is around a button.
      return { allow: true, input: PAGE_TO_FILE };
    }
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
        this.open = null;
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
      case 'browser_file_upload':
        return this.checkUpload(input['paths']);
      default:
        return refuse(
          `${name} is switched off. Use navigate, snapshot, click, type, fill_form, select_option and wait_for.`,
        );
    }
  }

  private isOnSite(address: string): boolean {
    if (this.trail) {
      return this.trail.includes(address);
    }
    try {
      const url = new URL(address);
      if (url.protocol !== 'https:') {
        return false;
      }
      const host = url.hostname;
      const bare = (name: string): string => name.replace(/^www\./, '');
      return this.sites.some((site) =>
        this.kind === 'expert_task'
          ? bare(host) === bare(site)
          : host === site || host.endsWith(`.${site}`),
      );
    } catch {
      return false;
    }
  }

  private checkAddress(address: string): Verdict {
    if (this.trail && !this.trail.mayOpen(address)) {
      return refuse(
        isOpenWebsite(address)
          ? 'No page of this task links to this address. Start with the link of the task and follow its links.'
          : 'This address is not a public website, or it is a place for personal accounts. It is not part of this task.',
      );
    }
    this.trail?.opened(address);
    if (!this.trail && !this.isOnSite(address)) {
      return refuse(`This task may only open https pages of ${this.siteNames}.`);
    }
    const url = new URL(address);
    if (/logout|signout/i.test(url.pathname) || url.searchParams.has('logout')) {
      return refuse('Signing out is not part of this task.');
    }
    if (this.kind !== 'gmail_read' && this.kind !== 'gmail_send') {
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
        `The open page is not on ${this.siteNames}. Go back, or take a snapshot if this is wrong.`,
      );
    }
    const ref = text(input['target']);
    if (!REF.test(ref)) {
      return refuse('Use an element reference (such as e12) from the latest snapshot.');
    }
    const node = this.nodes.get(ref);
    return node
      ? then(node)
      : refuse(`${ref} is not in the latest snapshot. Take a new snapshot, then try again.`);
  }

  private checkClick(input: Record<string, unknown>, id: string): Verdict {
    return this.withElement(input, (clicked) => {
      const around = [clicked, ...ancestors(clicked)].filter((n) => ACTING.has(n.role));
      const inside = descendants(clicked).filter((n) => BUTTONS.has(n.role));
      if (
        !BUTTONS.has(clicked.role) &&
        inside.some((n) => isFinalButton(this.label(n)) || this.isPlannedFinal(n))
      ) {
        return refuse('There is a final button inside this area. Click the exact element instead.');
      }
      for (const node of around.length > 0 ? around : [clicked]) {
        const verdict = this.checkPress(node, input, id);
        if (verdict) {
          return verdict;
        }
      }
      this.focus = around[0] ?? clicked;
      if (!inDialog(clicked)) {
        this.open = null;
      }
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
    const isButton = BUTTONS.has(node.role);
    if (node.url !== null && /^[a-z][a-z\d+.-]*:/i.test(node.url)) {
      if (this.trail ? !isOpenWebsite(node.url) : !this.isOnSite(node.url)) {
        return refuse(`This link leaves ${this.siteNames}. It is not part of this task.`);
      }
    }
    if (this.trail) {
      const verdict = this.checkFollowed(this.trail, node, readings);
      if (verdict) {
        return verdict === 'open' ? null : verdict;
      }
    }
    if (this.plan) {
      if (this.isPlannedFinal(node) || readings.some(isButton ? isFinalButton : isFinalText)) {
        return this.checkPlannedFinal(this.plan, node, readings, input, id);
      }
    } else if (readings.some(isButton ? isFinalButton : isFinalText)) {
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
    const harmless = this.plan && !this.readsOnly ? PREPARING : HARMLESS[this.kind];
    const answers = this.trail !== null && isAnswerToPage(label);
    if (isButton && isChangingButton(label) && !harmless?.test(label) && !answers) {
      return refuse(`"${label.slice(0, 60)}" would change something outside this task.`);
    }
    return null;
  }

  /**
   * Buttons of a task that follows a link. "Apply" opens a form until something is filled in. The
   * expert's own websites only lead to the form; `open` means nothing is sent by this one.
   */
  private checkFollowed(trail: Trail, node: PageNode, readings: string[]): Verdict | 'open' | null {
    if (!BUTTONS.has(node.role) && node.role !== 'link') {
      return null;
    }
    const shown = (readings[0] ?? '').slice(0, 60);
    const onOwnSite = trail.isOwnSite(this.address);
    if (readings.some(needsAccount)) {
      return refuse(
        `"${shown}" needs an account. Fill in the form without one. If that is not possible, report ok=false and say that this website wants an account.`,
      );
    }
    if (readings.every(isApply) && (onOwnSite || !this.filled)) {
      return 'open';
    }
    if (onOwnSite && this.isPlannedFinal(node)) {
      return refuse(
        `Here this task only follows the link to the website of the company. "${shown}" belongs to another task of this expert.`,
      );
    }
    if (!trail.hasBegun && this.isPlannedFinal(node)) {
      return refuse('Open the link of the task first.');
    }
    return null;
  }

  /** Only the files chosen by the owner, under the names the agent knows, and to one website. */
  private checkUpload(paths: unknown): Verdict {
    if (this.uploads.length === 0) {
      return refuse('This task has no file to upload.');
    }
    if (paths === undefined) {
      // Closes the question of the browser without choosing a file.
      return allow;
    }
    if (this.address === null || !this.isOnSite(this.address)) {
      return refuse(`The open page is not on ${this.siteNames}.`);
    }
    if (this.trail && (!this.trail.hasBegun || this.trail.isOwnSite(this.address))) {
      return refuse('Files go only to the website the link of this task leads to.');
    }
    const wanted = Array.isArray(paths) ? (paths as unknown[]).map(text) : [];
    const files = wanted.map((path) => this.uploads.find((f) => basename(f) === basename(path)));
    if (files.length === 0 || files.some((f) => f === undefined)) {
      const names = this.uploads.map((f) => `"${basename(f)}"`).join(', ');
      return refuse(`Only these files may be uploaded here: ${names}.`);
    }
    const site = new URL(this.address).hostname;
    if (this.fileSite !== null && this.fileSite !== site) {
      return refuse(`Your files already went to ${this.fileSite}. They go to one website only.`);
    }
    this.fileSite = site;
    this.filled = true;
    for (const file of files) this.guard.givesFile?.(basename(file ?? ''), site);
    return { allow: true, input: { paths: files } };
  }

  /** Whether the expert, or the usual words of its effects, make these words final. */
  private isPlanned(words: string, isButton: boolean): boolean {
    const finals = this.plan?.finals ?? [];
    return finals.length > 0
      ? finals.some((f) => f.link !== isButton && f.matches(words))
      : isUsualFinal(words, this.plan?.outgoing ?? []) && (isButton || isFinalText(words));
  }

  private isPlannedFinal(node: PageNode): boolean {
    const isButton = BUTTONS.has(node.role);
    if (this.readsOnly || !this.plan || (!isButton && node.role !== 'link')) {
      return false;
    }
    return [node.name, visibleText(node), fullText(node)]
      .map(normalize)
      .some((r) => r !== '' && this.isPlanned(r, isButton));
  }

  /** The final button of a task that comes from an expert's files. */
  private checkPlannedFinal(
    plan: TaskPlan,
    node: PageNode,
    readings: string[],
    input: Record<string, unknown>,
    id: string,
  ): Verdict {
    const shown = (readings[0] ?? '').slice(0, 60);
    if (plan.outgoing.length === 0) {
      return refuse(`This task only reads. "${shown}" would send or change something.`);
    }
    const isButton = BUTTONS.has(node.role);
    // `readings` ends with everything inside the element, which may repeat the same words.
    const own = readings.length > 1 ? readings.slice(0, -1) : readings;
    const other = own.some(
      (r) => (isButton ? isFinalButton(r) : isFinalText(r)) && !this.isPlanned(r, isButton),
    );
    if (!this.isPlannedFinal(node) || other) {
      return refuse(`"${shown}" is not a final button of this task.`);
    }
    if (input['doubleClick'] === true) {
      return refuse('Click a final button once, not twice.');
    }
    const missing = plan.exact.filter(({ value }) => !this.isOnPage(value)).map((e) => e.name);
    if (missing.length > 0) {
      return refuse(`Before sending, use exactly what the task says for: ${missing.join(', ')}.`);
    }
    const target = this.targetOfButton(plan, node);
    if (!target) {
      return refuse(
        `It is not clear whom or what "${shown}" belongs to. Open the page of that one item and click it there.`,
      );
    }
    const permit = this.guard.permit(target.target);
    if (!permit.ok) {
      return refuse(permit.reason);
    }
    this.permitted = id;
    this.open = target;
    this.unseen.set(target.item, target.target.key);
    this.typed = '';
    return allow;
  }

  /**
   * What this button acts on. A question that opened right after the first click, such as "add a
   * note?", belongs to that click; anything else the agent did in between ends it.
   */
  private targetOfButton(plan: TaskPlan, node: PageNode): BrowserGate['open'] {
    if (this.open && (inDialog(node) || this.address !== this.open.page)) {
      return this.open;
    }
    const item = itemOfButton(node, this.address, plan.link);
    if (item === null && plan.repeats) {
      return null;
    }
    let site = '';
    try {
      site = new URL(this.address ?? '').hostname;
    } catch {
      // Checked before: a click needs an open page on one of the sites.
    }
    const target = plan.target({ item: item ?? '', content: this.typed, site });
    return target ? { item: item ?? '', target, page: this.address } : null;
  }

  /** Text must have been typed or chosen as it is; an address must have been opened. */
  private isOnPage(value: string): boolean {
    const wanted = squeeze(value);
    if (/^https?:\/\//i.test(value)) {
      const plain = (url: string): string => url.replace(/[?#].*$/, '').replace(/\/+$/, '');
      return this.visited.split('\n').some((url) => plain(url) === plain(value));
    }
    return this.typed.includes(wanted);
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
      if (this.isKey(value)) {
        return refuse('Type a saved login only as its placeholder, such as {{secret:NAME}}.');
      }
      if (hasPlaceholder(value)) {
        const filled = this.fillLogin(node, value);
        if (!filled.allow) {
          return filled;
        }
        this.focus = node;
        return { allow: true, input: { ...input, text: filled.value } };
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
    const sent: unknown[] = [];
    let replaced = false;
    for (const entry of fields) {
      const field = (entry ?? {}) as Record<string, unknown>;
      const typed = field['type'] === 'textbox';
      let value: string | null = null;
      const verdict = this.withElement(field, (node) => {
        if (this.isKey(text(field['value']))) {
          return refuse('Type a saved login only as its placeholder, such as {{secret:NAME}}.');
        }
        if (!hasPlaceholder(field['value'])) {
          return typed ? this.checkText(node, text(field['value'])) : allow;
        }
        if (!typed) {
          return refuse('A saved login goes only into a text field.');
        }
        const filled = this.fillLogin(node, text(field['value']));
        if (!filled.allow) {
          return filled;
        }
        value = filled.value;
        return allow;
      });
      if (!verdict.allow) {
        return verdict;
      }
      replaced ||= value !== null;
      sent.push(value === null ? entry : { ...field, value });
    }
    this.focus = null;
    return replaced ? { allow: true, input: { ...input, fields: sent } } : allow;
  }

  /**
   * Puts a saved login in place of its placeholder, only on the login's own site and
   * only into the field it belongs in. The task's own checks on typed text never see
   * the value; every decision is recorded, never the value.
   */
  private fillLogin(
    node: PageNode,
    typed: string,
  ): { allow: true; value: string } | { allow: false; reason: string } {
    const wanted = parsePlaceholder(typed);
    if (wanted === null) {
      return {
        allow: false,
        reason: 'Type the placeholder alone in its field, such as {{secret:NAME}}.',
      };
    }
    const { name, part } = wanted;
    let host = '';
    try {
      host = new URL(this.address ?? '').hostname;
    } catch {
      // withElement has checked that a page of this task is open.
    }
    const deny = (reason: string): { allow: false; reason: string } => {
      this.recordFill?.({ name, host, allowed: false, reason });
      return { allow: false, reason };
    };
    if (this.recordFill === null) {
      return { allow: false, reason: 'Saved logins are not available in this task.' };
    }
    const login = findLogin(
      this.logins.filter((l) => l.part === part),
      name,
    );
    if (login === 'ambiguous') {
      return deny(`There are two saved logins called ${name}. Your Master gives one another name.`);
    }
    if (login === null || siteHost(login.site) === null) {
      return deny(`There is no saved login called ${name} for the websites of this task.`);
    }
    if (!pageMatchesSite(this.address ?? '', login.site)) {
      return deny(`${name} belongs to ${siteHost(login.site) ?? login.site}, not to this page.`);
    }
    if (node.ref?.startsWith('f')) {
      // An element inside a frame may come from another website than the page.
      return deny('A saved login is not typed into a frame inside the page.');
    }
    const label = normalize(`${node.name} ${node.placeholder}`);
    if (
      node.role !== 'textbox' ||
      this.isSearch(node) ||
      inDialog(node) ||
      !fieldTakes(label, part)
    ) {
      return deny(
        part === 'secret'
          ? 'A saved password goes only into the password field of a sign-in form.'
          : 'A saved user name goes only into the user name or email field of a sign-in form.',
      );
    }
    const buttons = [...this.nodes.values()].filter((n) => BUTTONS.has(n.role));
    const signIn = buttons.some((n) => SIGN_IN_BUTTON.test(this.label(n)));
    const sends = buttons.some((n) => isFinalButton(this.label(n)) || this.isPlannedFinal(n));
    if (!signIn || sends) {
      return deny(
        'A saved login is typed only on a sign-in page, with a Sign in button and nothing to send.',
      );
    }
    if (login.key === null) {
      return deny(login.problem ?? 'This saved login cannot be typed; your Master types it.');
    }
    if (!this.vaultOpen()) {
      return deny(LOCKED_REASON);
    }
    this.hasFilled = true;
    this.fillCalls.add(this.currentId);
    if (node.ref) this.filledRefs.add(node.ref);
    this.recordFill({ name: login.name, host, allowed: true, reason: '' });
    return { allow: true, value: login.key };
  }

  /**
   * Once a login was typed, its value is on the page. Whatever could read it piece by
   * piece is switched off for the rest of the task: searching the page, pictures of it,
   * keys that move or delete inside a field, typing letter by letter, waiting for text,
   * and Grep, whose count of matches would tell its letters.
   */
  private afterFill(tool: string, input: Record<string, unknown>): string | null {
    const name = tool.startsWith(PREFIX) ? tool.slice(PREFIX.length) : tool;
    const off = 'is switched off after a saved login was typed in this task.';
    if (name === 'Grep') return 'Read the page file instead.';
    if (name === 'browser_find' || name === 'browser_take_screenshot') return `${name} ${off}`;
    if (
      name === 'browser_press_key' &&
      !/^(Enter|Tab|Shift\+Tab|Escape)$/i.test(text(input['key']))
    ) {
      return `This key ${off} Click instead.`;
    }
    if (name === 'browser_type' && input['slowly'] === true) return `Typing slowly ${off}`;
    const fields =
      name === 'browser_type'
        ? [{ target: input['target'], value: input['text'] }]
        : name === 'browser_fill_form' && Array.isArray(input['fields'])
          ? (input['fields'] as unknown[]).map((field) => {
              const f = (field ?? {}) as Record<string, unknown>;
              return { target: f['target'], value: f['value'] };
            })
          : [];
    if (
      fields.some(
        ({ target, value }) =>
          this.filledRefs.has(text(target)) && parsePlaceholder(text(value)) === null,
      )
    ) {
      return 'This field holds a saved login. Only its placeholder may be typed into it.';
    }
    if (
      name === 'browser_wait_for' &&
      (input['text'] !== undefined || input['textGone'] !== undefined)
    ) {
      return `Waiting for text ${off} Wait for a time, then take a snapshot.`;
    }
    return null;
  }

  /** The browser tool types the value of any text that is exactly one of its keys. */
  private isKey(value: string): boolean {
    return this.logins.some((login) => login.key !== null && login.key === value);
  }

  /** The tool output with every filled value hidden, in the same shape. */
  mask<T>(output: T): T {
    return this.masker.mask(output);
  }

  private checkText(node: PageNode, value: string): Verdict {
    if (this.readsOnly) {
      return this.isSearch(node)
        ? allow
        : refuse('This task only reads. It types in search fields only.');
    }
    if (this.plan) {
      return this.checkPlannedText(this.plan, node, value);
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

  private checkPlannedText(plan: TaskPlan, node: PageNode, value: string): Verdict {
    if (this.isSearch(node) && !inDialog(node)) {
      return allow;
    }
    if (isSecretField(normalize(`${node.name || node.placeholder}`))) {
      return refuse(
        'Passwords and card numbers are never typed. If this is needed, report ok=false and say so.',
      );
    }
    const piece = squeeze(value);
    if (plan.writes === 'nothing') {
      return refuse('This task sends no text of its own. It types in search fields only.');
    }
    if (plan.writes === 'input' && !plan.values.some((v) => squeeze(v).includes(piece))) {
      return refuse('Type only the values of the task, exactly as they are.');
    }
    this.typed += piece;
    this.filled ||= this.trail?.isOwnSite(this.address) === false;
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
      return refuse(`The open page is not on ${this.siteNames}.`);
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
    if (this.plan && (!this.isSearch(node) || inDialog(node))) {
      return false;
    }
    // On a website of a company the form is the page itself, so a city field can send it.
    const inForm = this.kind === 'linkedin_apply' || (this.trail !== null && this.filled);
    return !(
      inForm &&
      [...this.nodes.values()].some((n) => BUTTONS.has(n.role) && isFinalButton(this.label(n)))
    );
  }

  /* ---------------------------------------------------------------------- */

  private learn(yaml: string): void {
    const found = parseSnapshot(yaml).filter((n) => n.ref !== null);
    this.nodes = new Map(found.map((n) => [n.ref as string, n]));
    const links = found.flatMap((n) => (n.url === null ? [] : [n.url]));
    if (this.address !== null && this.isOnSite(this.address)) {
      this.collectSeen(links, this.address);
      this.trail?.saw(links, this.address);
    }
    this.noticeDone(found);
  }

  /** Remembers the page's own address and every absolute link address seen on it. */
  private collectSeen(links: readonly string[], page: string): void {
    // The address bar of the open page proves an item's own address (an opened message, for
    // example) the same way its links prove the items on it.
    if (/^https:\/\//i.test(page) && this.isOnSite(page)) {
      this.addSeen(page);
    }
    for (const link of links) {
      let full: string;
      try {
        full = new URL(link, page).href;
      } catch {
        continue;
      }
      if (/^https:\/\//i.test(full) && this.isOnSite(full)) {
        this.addSeen(full);
      }
    }
  }

  private addSeen(address: string): void {
    if (this.seen.has(address)) {
      return;
    }
    this.seen.add(address);
    while (this.seen.size > MAX_SEEN_ADDRESSES) {
      const oldest = this.seen.values().next().value;
      if (oldest === undefined) {
        break;
      }
      this.seen.delete(oldest);
    }
  }

  /** Every absolute link address the gate saw while this task ran. */
  seenAddresses(): ReadonlySet<string> {
    return this.seen;
  }

  /** Looks for items of this task that the page now shows as done. */
  private noticeDone(nodes: PageNode[]): void {
    const { plan } = this;
    const tests = plan?.finals.flatMap((f) => (f.done ? [f.done] : [])) ?? [];
    if (!plan || tests.length === 0 || this.unseen.size === 0) {
      return;
    }
    for (const node of nodes) {
      if (!BUTTONS.has(node.role) && node.role !== 'link') continue;
      const readings = [node.name, visibleText(node)].map(normalize).filter(Boolean);
      if (!readings.some((r) => tests.some((test) => test(r)))) continue;
      const item = itemOfButton(node, this.address, plan.link);
      const key = item === null ? undefined : this.unseen.get(item);
      if (item !== null && key !== undefined) {
        this.unseen.delete(item);
        this.guard.observed?.(key);
      }
    }
  }

  private inside(folder: string, path: string): boolean {
    const rest = relative(folder, path);
    return rest !== '' && !rest.startsWith('..') && !isAbsolute(rest);
  }

  private readPage(file: string): string {
    const path = resolve(this.workDir, file);
    if (!this.inside(this.workDir, path)) return '';
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return '';
    }
  }

  /**
   * Whether a failed call must end the session before the model reads its error: the
   * browser tool does not hide values in errors, and a failed fill quotes what it typed.
   */
  exposes(id: string, error: string): boolean {
    return this.fillCalls.has(id) || this.masker.exposes(error);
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

/**
 * The address of the open page in an answer of the browser tool. Its own line comes
 * once, before any dialog text and before the snapshot, which a page controls; text
 * the model sent cannot hold a line break (see `before`). Two such lines make the
 * address unclear, and nothing is learned from what follows a dialog or a snapshot.
 */
/** Null when the address is unclear, undefined when the answer has none. */
export function pageAddress(answer: string): string | null | undefined {
  const result = oneKindOfLineBreak(answer);
  const cut = /^### (Modal state|Snapshot)/m.exec(result);
  const head = cut ? result.slice(0, cut.index) : result;
  const pages = [...head.matchAll(/^- Page URL: (\S+)/gm)].map((m) => m[1]);
  if (pages.length > 1) return null;
  if (pages.length === 1) return pages[0];
  const tabs = [...head.matchAll(/^- \d+: \(current\) \[.*\]\((\S+)\)$/gm)].map((m) => m[1]);
  if (tabs.length > 1) return null;
  return tabs[0];
}

/**
 * In a regular expression, ^ also matches after a carriage return and after the line
 * and paragraph separators. Only the tool's own line feeds may start a line.
 */
function oneKindOfLineBreak(text: string): string {
  return text.replace(/[\r\u2028\u2029\u0085]/g, ' ');
}

/** Line breaks no text a person types needs, which could start a line of the answer. */
function hasOddLineBreak(value: unknown, depth = 0): boolean {
  if (depth > 20) return true;
  if (typeof value === 'string') return /[\u2028\u2029\u0085]/.test(value);
  if (Array.isArray(value)) return value.some((item) => hasOddLineBreak(item, depth + 1));
  if (value !== null && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).some((v) =>
      hasOddLineBreak(v, depth + 1),
    );
  }
  return false;
}

function hasLineBreak(value: unknown, depth = 0): boolean {
  if (depth > 20) return true;
  if (typeof value === 'string') return /[\r\n\u2028\u2029]/.test(value);
  if (Array.isArray(value)) return value.some((item) => hasLineBreak(item, depth + 1));
  if (value !== null && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).some((v) => hasLineBreak(v, depth + 1));
  }
  return false;
}
