import { createSdkMcpServer, query, tool } from '@anthropic-ai/claude-agent-sdk';
import type { SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { REPORT_TOOL } from './agent-prompt';

/** Normalized things a session reports back to the runner. */
export type SessionEvent =
  | { kind: 'init'; model: string; apiKeySource: string; tools: number; mcp: string }
  | { kind: 'assistant'; text: string }
  | { kind: 'tool'; name: string; input: Record<string, unknown> }
  | { kind: 'tool_result'; summary: string; isError: boolean }
  | { kind: 'result'; ok: boolean; text: string; costUsd: number }
  | { kind: 'error'; message: string };

export interface AgentSession {
  events: AsyncIterable<SessionEvent>;
  /** Adds an owner message to the running conversation. */
  send(text: string): void;
  /** Interrupts the current turn and closes the session. */
  stop(): Promise<void>;
}

export interface SessionRequest {
  prompt: string;
  /** Called when the agent reports the task as done. */
  onReport: (report: { ok: boolean; summary: string; warning: boolean; details: unknown }) => void;
}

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
        out.push({
          kind: 'tool_result',
          summary: textOf(block.content).slice(0, 300),
          isError: block.is_error === true,
        });
      }
    }
    return out;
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
  cwd: string;
  /** Local Chrome debug endpoint of the owner's signed-in browser. */
  cdpEndpoint: string;
}

/** Real session: Claude Agent SDK driving the owner's browser through Playwright MCP. */
export function createSdkSessionFactory(options: SdkSessionOptions): SessionFactory {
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

    input.push(request.prompt);
    const q = query({
      prompt: input.iterate(),
      options: {
        pathToClaudeCodeExecutable: options.claudePath,
        model: options.model,
        cwd: options.cwd,
        settingSources: [],
        // Neither server carries secrets (no env or headers), so passing them on the
        // command line exposes nothing and works with older Claude Code builds.
        mcpServersDelivery: 'argv',
        permissionMode: 'dontAsk',
        allowedTools: ['mcp__playwright__*', `mcp__alterego__${REPORT_TOOL}`],
        mcpServers: {
          playwright: {
            command: 'npx',
            args: ['-y', '@playwright/mcp@latest', '--cdp-endpoint', options.cdpEndpoint],
          },
          alterego: createSdkMcpServer({ name: 'alterego', tools: [report] }),
        },
        maxTurns: 200,
      },
    });

    async function* events(): AsyncGenerator<SessionEvent> {
      try {
        for await (const message of q) {
          for (const event of translate(message)) {
            yield event;
            // One task per session: stop feeding input once the turn has a result.
            if (event.kind === 'result') {
              input.close();
            }
          }
        }
      } catch (error) {
        yield { kind: 'error', message: error instanceof Error ? error.message : String(error) };
      } finally {
        input.close();
      }
    }

    return {
      events: events(),
      send: (text) => input.push(text),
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
