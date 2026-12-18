import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createSdkMcpServer, query, tool } from '@anthropic-ai/claude-agent-sdk';
import { randomBytes } from 'node:crypto';
import { loginKey, placeholderOf, secretsLine } from './browser-gate/secret-fill';
import { browserToolDotenv } from './browser-gate/tool-relay';
import type { GateLogin, RecordFill, SecretMasker, SessionLogin } from './browser-gate/secret-fill';
import type { HookCallback, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { ASK_TOOL, REPORT_TOOL } from './agent-prompt';
import type { TaskGuard } from './browser-gate/browser-gate';
import { BrowserGate } from './browser-gate/browser-gate';
import { subscriptionEnv } from '../models/claude-code';

/** Normalized things a session reports back to the runner. */
export type SessionEvent =
  | { kind: 'init'; model: string; apiKeySource: string; tools: number; mcp: string }
  | { kind: 'assistant'; text: string }
  | { kind: 'tool'; name: string; input: Record<string, unknown> }
  | { kind: 'tool_result'; summary: string; isError: boolean }
  | { kind: 'result'; ok: boolean; text: string; costUsd: number }
  /** The subscription is used up; `until` is when it opens again (ms), if known. */
  | { kind: 'limit'; until: number | null }
  | { kind: 'error'; message: string };

export interface AgentSession {
  events: AsyncIterable<SessionEvent>;
  /** Adds an owner message to the running conversation. */
  send(text: string): void;
  /** Interrupts the current turn and closes the session. */
  stop(): Promise<void>;
  /** The absolute link addresses the gate saw while this task ran. */
  seenAddresses?(): ReadonlySet<string>;
}

/** A file the owner chose for a task. `name` is what a website sees. */
export interface TaskFile {
  name: string;
  label: string;
  content: Buffer;
}

export interface SessionRequest {
  prompt: string;
  /** Decides about every step of this task. */
  guard: TaskGuard;
  /** The owner's files this task may upload. A copy lies in the session's folder until it ends. */
  files?: readonly TaskFile[];
  /** Called when the agent reports the task as done. */
  onReport: (report: { ok: boolean; summary: string; warning: boolean; details: unknown }) => void;
  /** Called when the agent asks the owner a question; returns what the agent is told now. */
  onAsk?: (question: string) => string;
  /** The saved logins of this task's websites; only the session puts their values anywhere. */
  logins?: readonly SessionLogin[];
  /** Records every fill, allowed or refused. */
  recordFill?: RecordFill | null;
  /** Hides the values of the logins; the runner masks its event log with the same one. */
  masker?: SecretMasker;
  /** Whether the owner's vault is still open; once it is locked, nothing more is filled. */
  vaultOpen?: () => boolean;
  /** Text of the task matched a saved password: the vault is locked until the owner opens it. */
  onAlarm?: () => void;
}

/**
 * Session folders hold page files and the secrets file. They are removed when a
 * session ends; one left by a crash is removed when the app starts, before any task.
 */
export function removeLeftSessions(dir: string = tmpdir()): void {
  try {
    for (const name of readdirSync(dir)) {
      if (name.startsWith('alter-ego-browser-')) {
        rmSync(join(dir, name), { recursive: true, force: true });
      }
    }
  } catch {
    // Nothing to remove, or not allowed to look.
  }
}

/** Reads a secrets file the way the browser tool does, to check every line before it is used. */
/**
 * Writes the browser tool's secrets file for this session under random keys, in a
 * folder of its own outside the one the model may read (owner-only, deleted with the
 * session), and gives back what the gate may know: the
 * keys, never the values. A value the file cannot carry exactly is left out.
 */
export function prepareLogins(
  logins: readonly SessionLogin[],
  keysDir: string,
  masker: SecretMasker | undefined,
  parse: (text: string) => Record<string, string> = browserToolDotenv(),
): { gate: GateLogin[]; file: string | null } {
  const lines: string[] = [];
  const gate = logins.map((login): GateLogin => {
    const base = { name: login.name, site: login.site, part: login.part };
    if (login.value === null) {
      return { ...base, key: null, problem: login.problem };
    }
    masker?.add(login.name, login.part, login.value);
    const key = loginKey(login.part, randomBytes(12).toString('hex').toUpperCase());
    const line = secretsLine(key, login.value);
    if (line === null || parse(line)[key] !== login.value) {
      return {
        ...base,
        key: null,
        problem: 'This value cannot be typed by the app; your Master types it.',
      };
    }
    lines.push(line);
    masker?.addKey(key, placeholderOf(login.name, login.part));
    return { ...base, key, problem: null };
  });
  if (lines.length === 0) {
    return { gate, file: null };
  }
  const file = join(keysDir, 'logins.env');
  writeFileSync(file, `${lines.join('\n')}\n`, { mode: 0o600, flag: 'wx' });
  return { gate, file };
}

const EXPOSED_MESSAGE =
  'A step could have shown a saved login, so the task was stopped before it was read.';

export type SessionFactory = (request: SessionRequest) => AgentSession;
export const SESSION_FACTORY = Symbol('AGENT_SESSION_FACTORY');

/** A queue that an async generator can drain, so owner chat can feed the session. */
class InputQueue {
  private readonly items: SDKUserMessage[] = [];
  private waiter: (() => void) | null = null;
  private closed = false;

  push(text: string): void {
    this.items.push({
      type: 'user',
      message: { role: 'user', content: text },
      parent_tool_use_id: null,
    });
    this.waiter?.();
  }

  get empty(): boolean {
    return this.items.length === 0;
  }

  close(): void {
    this.closed = true;
    this.waiter?.();
  }

  async *iterate(): AsyncGenerator<SDKUserMessage> {
    while (!this.closed) {
      const next = this.items.shift();
      if (next) {
        yield next;
        continue;
      }
      await new Promise<void>((resolve) => {
        this.waiter = resolve;
      });
      this.waiter = null;
    }
  }
}

function textOf(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((block: unknown) => {
        if (block && typeof block === 'object' && 'text' in block) {
          return typeof block.text === 'string' ? block.text : '';
        }
        return '';
      })
      .join(' ')
      .trim();
  }
  return '';
}

/** Translates one SDK message into zero or more normalized events. */
export function translate(message: SDKMessage): SessionEvent[] {
  if (message.type === 'system' && message.subtype === 'init') {
    return [
      {
        kind: 'init',
        model: message.model,
        apiKeySource: message.apiKeySource,
        tools: message.tools.length,
        mcp: message.mcp_servers.map((s) => `${s.name}:${s.status}`).join(', '),
      },
    ];
  }
  if (message.type === 'assistant') {
    const out: SessionEvent[] = [];
    for (const block of message.message.content) {
      if (block.type === 'text' && block.text.trim()) {
        out.push({ kind: 'assistant', text: block.text });
      } else if (block.type === 'tool_use') {
        out.push({
          kind: 'tool',
          name: block.name,
          input: (block.input ?? {}) as Record<string, unknown>,
        });
      }
    }
    return out;
  }
  if (message.type === 'user' && Array.isArray(message.message.content)) {
    const out: SessionEvent[] = [];
    for (const block of message.message.content) {
      if (block.type === 'tool_result') {
        const isError = block.is_error === true;
        out.push({
          kind: 'tool_result',
          // A failure is kept whole, so that it can be looked into later.
          summary: textOf(block.content).slice(0, isError ? 2000 : 300),
          isError,
        });
      }
    }
    return out;
  }
  if (message.type === 'rate_limit_event') {
    const { status, resetsAt, isUsingOverage } = message.rate_limit_info;
    return status === 'rejected' && isUsingOverage !== true
      ? [{ kind: 'limit', until: resetsAt === undefined ? null : resetsAt * 1000 }]
      : [];
  }
  if (message.type === 'result') {
    const ok = message.subtype === 'success' && !message.is_error;
    return [
      {
        kind: 'result',
        ok,
        text: message.subtype === 'success' ? message.result : message.subtype,
        costUsd: message.total_cost_usd,
      },
    ];
  }
  return [];
}

export interface SdkSessionOptions {
  claudePath: string;
  model: string;
  /** Local Chrome debug endpoint of the owner's signed-in browser. */
  cdpEndpoint: string;
}

/** How long one click, typing or screenshot may wait for the page. */
export const BROWSER_ACTION_TIMEOUT_MS = 15_000;

/** The browser tool installed with the app, always the exact version in package.json. */
/** How to start the relay: the built file, or the source through tsx when running from source. */
export function relayCommand(): string[] {
  if (__filename.endsWith('.ts')) {
    const tsx = createRequire(__filename).resolve('tsx');
    return ['--import', pathToFileURL(tsx).href, join(__dirname, 'browser-gate', 'tool-relay.ts')];
  }
  return [join(__dirname, 'browser-gate', 'tool-relay.js')];
}

export function browserToolPath(): string {
  const manifest = createRequire(__filename).resolve('@playwright/mcp/package.json');
  return join(dirname(manifest), 'cli.js');
}

/** Writes the files of a task where the browser tool may read them. */
export function layOut(workDir: string, files: readonly TaskFile[]): string[] {
  const folder = join(workDir, 'files');
  mkdirSync(folder);
  return files.map((file) => {
    const path = join(folder, basename(file.name));
    writeFileSync(path, file.content, { mode: 0o600, flag: 'wx' });
    return path;
  });
}

/** Where the model's own client keeps long tool output of a session started in `cwd`. */
function longOutputDir(cwd: string): string {
  const root = process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude');
  return join(root, 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'));
}

/** Puts the gate before and after every tool call. A fault in the gate refuses the call. */
export function gateHooks(gate: BrowserGate, seen: Set<string>, onExposed: () => void = () => {}) {
  const inputOf = (value: unknown): Record<string, unknown> =>
    value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const before: HookCallback = (event) => {
    if (event.hook_event_name !== 'PreToolUse') {
      return Promise.resolve({});
    }
    let verdict: ReturnType<BrowserGate['before']>;
    try {
      verdict = gate.before(event.tool_name, inputOf(event.tool_input), event.tool_use_id);
    } catch {
      verdict = { allow: false, reason: 'This step could not be checked, so it was not done.' };
    }
    seen.add(event.tool_use_id);
    const stop = gate.stopReason;
    if (stop !== null) {
      onExposed();
    }
    return Promise.resolve({
      ...(stop === null ? {} : { continue: false, stopReason: stop }),
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: verdict.allow ? 'allow' : 'deny',
        ...(verdict.allow ? {} : { permissionDecisionReason: verdict.reason }),
        ...(verdict.allow && verdict.input ? { updatedInput: verdict.input } : {}),
      },
    });
  };
  const after: HookCallback = (event) => {
    if (event.hook_event_name === 'PostToolUse') {
      const { tool_name, tool_input, tool_response, tool_use_id } = event;
      try {
        gate.after(tool_name, inputOf(tool_input), tool_response, tool_use_id);
      } catch {
        // What the gate could not read it does not know; the next step on it is refused.
      }
      const stop = gate.stopReason;
      if (stop !== null) {
        onExposed();
        return Promise.resolve({
          continue: false,
          stopReason: stop,
          hookSpecificOutput: {
            hookEventName: 'PostToolUse',
            updatedToolOutput: `This output is hidden. ${stop}`,
          },
        });
      }
      if (gate.masker.size > 0) {
        // What the model reads back never holds a filled value. A fault hides it all.
        let shown: unknown;
        try {
          shown = gate.mask(tool_response);
        } catch {
          shown = 'This output could not be checked, so it is hidden.';
        }
        return Promise.resolve({
          hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: shown },
        });
      }
    } else if (event.hook_event_name === 'PostToolUseFailure') {
      const { tool_name, tool_input, error, tool_use_id } = event;
      try {
        gate.after(tool_name, inputOf(tool_input), error, tool_use_id, true);
      } catch {
        // As above.
      }
      // An error cannot be rewritten, and the browser tool does not hide values in it. A
      // failed fill, or an error that holds a value, ends the session before the model
      // reads it. A fault in the check ends it too.
      let exposed = true;
      try {
        exposed = gate.exposes(tool_use_id, error);
      } catch {
        // stays true
      }
      if (exposed || gate.stopReason !== null) {
        onExposed();
        return Promise.resolve({
          continue: false,
          stopReason:
            gate.stopReason ??
            'A login step failed; the task was stopped to keep the login hidden.',
        });
      }
    }
    return Promise.resolve({});
  };
  return {
    PreToolUse: [{ hooks: [before] }],
    PostToolUse: [{ hooks: [after] }],
    PostToolUseFailure: [{ hooks: [after] }],
  };
}

/** True when a tool ran although the gate was never asked about it. */
export function ranUnchecked(message: SDKMessage, seen: ReadonlySet<string>): boolean {
  return (
    message.type === 'user' &&
    Array.isArray(message.message.content) &&
    message.message.content.some(
      (b) => b.type === 'tool_result' && b.is_error !== true && !seen.has(b.tool_use_id),
    )
  );
}

/** Real session: Claude Agent SDK driving the owner's browser through Playwright MCP. */
export function createSdkSessionFactory(options: SdkSessionOptions): SessionFactory {
  removeLeftSessions();
  return (request) => {
    const input = new InputQueue();
    const report = tool(
      REPORT_TOOL,
      'Report the final outcome of the current task. Call exactly once when finished.',
      {
        ok: z.boolean().describe('true only if the task fully succeeded and was verified'),
        summary: z.string().min(1).max(2000),
        warning: z
          .boolean()
          .default(false)
          .describe('true if the site showed a warning, CAPTCHA or restriction'),
        details: z.record(z.string(), z.unknown()).optional(),
      },
      (args) => {
        request.onReport({
          ok: args.ok,
          summary: args.summary,
          warning: args.warning,
          details: args.details ?? {},
        });
        return Promise.resolve({
          content: [{ type: 'text', text: 'Recorded. You may stop now.' }],
        });
      },
    );

    const ask = tool(
      ASK_TOOL,
      'Ask your Master a question only your Master answers, such as whether someone is dealing with a person or a program. Give the exact words of the question. Then wait: the answer comes as a message.',
      {
        question: z
          .string()
          .min(1)
          .max(2000)
          .describe('the exact words of the question, as the page or message puts it'),
      },
      (args) =>
        Promise.resolve({
          content: [
            {
              type: 'text',
              text:
                request.onAsk?.(args.question) ??
                'Nobody can answer now. Stop and report the question.',
            },
          ],
        }),
    );

    // Page files of this session live here and are deleted with it: they hold private content.
    const workDir = mkdtempSync(join(tmpdir(), 'alter-ego-browser-'));
    const pages = join(workDir, 'pages');
    mkdirSync(pages);
    const seen = new Set<string>();
    const longOutput = longOutputDir(workDir);
    // Outside workDir, which the model may read and search: the file holds the values.
    const keysDir = mkdtempSync(join(tmpdir(), 'alter-ego-browser-keys-'));
    const logins = prepareLogins(request.logins ?? [], keysDir, request.masker);
    const gate = new BrowserGate(
      request.guard,
      workDir,
      [longOutput],
      layOut(workDir, request.files ?? []),
      logins.gate,
      request.recordFill ?? null,
      request.masker,
      request.vaultOpen,
    );
    let exposed = false;
    let alarmed = false;
    const endExposed = (): void => {
      exposed = true;
      // The hook's answer (continue: false) goes out first; closing now would cut it off.
      setImmediate(() => {
        try {
          q.close();
        } catch {
          // already ended
        }
      });
      if (gate.alarm && !alarmed) {
        alarmed = true;
        try {
          request.onAlarm?.();
        } catch {
          // The session ends all the same.
        }
      }
    };

    input.push(request.prompt);
    const q = query({
      prompt: input.iterate(),
      options: {
        pathToClaudeCodeExecutable: options.claudePath,
        env: subscriptionEnv(),
        model: options.model,
        cwd: workDir,
        persistSession: false,
        settingSources: [],
        // Only the servers listed here: the owner's personal connectors stay out.
        strictMcpConfig: true,
        // Long page files are read in parts. The gate limits reading to this session's files.
        tools: ['Read', 'Grep'],
        hooks: gateHooks(gate, seen, endExposed),
        // Neither server carries secrets (no env or headers), so passing them on the
        // command line exposes nothing and works with older Claude Code builds.
        mcpServersDelivery: 'argv',
        permissionMode: 'dontAsk',
        allowedTools: [
          'mcp__playwright__*',
          `mcp__alterego__${REPORT_TOOL}`,
          `mcp__alterego__${ASK_TOOL}`,
        ],
        mcpServers: {
          playwright: {
            command: process.execPath,
            args: [
              // With logins, the tool runs behind the relay, which hides their values in
              // everything it sends back, errors included, and hands it the secrets file.
              ...(logins.file ? [...relayCommand(), logins.file] : []),
              browserToolPath(),
              '--cdp-endpoint',
              options.cdpEndpoint,
              '--output-dir',
              pages,
              // A page may not add tools of its own, whose names and descriptions it would write.
              '--no-webmcp',
              // Heavy pages such as Gmail need more than the default 5 seconds before a button can be clicked.
              '--timeout-action',
              String(BROWSER_ACTION_TIMEOUT_MS),
            ],
          },
          alterego: createSdkMcpServer({ name: 'alterego', tools: [report, ask] }),
        },
        maxTurns: 400,
      },
    });

    async function* events(): AsyncGenerator<SessionEvent> {
      try {
        for await (const message of q) {
          if (exposed) {
            break;
          }
          // Nothing the agent writes or the tools return is stored with a password hidden
          // in place: that would answer a guess. Such a message ends the session unread.
          if (gate.masker.holdsSecret(message)) {
            gate.raiseAlarm();
            endExposed();
            break;
          }
          if (ranUnchecked(message, seen)) {
            q.close();
            yield {
              kind: 'error',
              message: 'A step ran without its check. The session was ended.',
            };
            return;
          }
          // Masked whole, before any text is cut short, so no piece of a value is left.
          for (const event of translate(gate.mask(message))) {
            yield event;
            // One task per session: it ends with the turn, unless there is something more to say to it.
            if (event.kind === 'result' && (!event.ok || input.empty)) {
              input.close();
            }
          }
        }
        if (exposed) {
          yield { kind: 'error', message: gate.stopReason ?? EXPOSED_MESSAGE };
        }
      } catch (error) {
        const said = error instanceof Error ? error.message : String(error);
        if (!exposed && gate.masker.holdsSecret(said)) {
          // As with every message: never stored with a password hidden in place.
          gate.raiseAlarm();
          endExposed();
        }
        yield {
          kind: 'error',
          message: exposed ? (gate.stopReason ?? EXPOSED_MESSAGE) : gate.masker.maskText(said),
        };
      } finally {
        input.close();
        for (const folder of [workDir, longOutput, keysDir]) {
          rmSync(folder, { recursive: true, force: true });
        }
      }
    }

    return {
      events: events(),
      send: (text) => input.push(text),
      seenAddresses: () => gate.seenAddresses(),
      stop: async () => {
        input.close();
        try {
          await q.interrupt();
        } catch {
          // already finished
        }
        q.close();
      },
    };
  };
}
