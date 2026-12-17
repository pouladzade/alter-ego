import { appVersion } from '@alter-ego/shared';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';

/**
 * A minimal JSON-RPC transport. Production uses a Codex `app-server --stdio`
 * child process; tests inject an in-process fake so auth mode, tool denial,
 * cancellation, and failure are exercised deterministically without a live
 * account.
 */
export interface JsonRpcTransport {
  send(message: unknown): void;
  onMessage(handler: (message: unknown) => void): void;
  onStderr(handler: (chunk: string) => void): void;
  onExit(handler: () => void): void;
  offExit(handler: () => void): void;
  close(): void;
}

/** Spawns a Codex app-server process and adapts its stdio to a transport. */
export function spawnCodexTransport(
  binary: string,
  args: string[],
  opts: { cwd: string; env: NodeJS.ProcessEnv },
): JsonRpcTransport {
  const child: ChildProcess = spawn(binary, args, {
    cwd: opts.cwd,
    env: opts.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const messageHandlers: Array<(message: unknown) => void> = [];
  const stderrHandlers: Array<(chunk: string) => void> = [];
  const exitHandlers: Array<() => void> = [];
  let buffer = '';

  child.stdout?.on('data', (data: Buffer) => {
    buffer += data.toString('utf8');
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line.length > 0) {
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(line) as unknown;
        } catch {
          // ignore non-JSON lines
        }
        for (const handler of messageHandlers) {
          handler(parsed);
        }
      }
      index = buffer.indexOf('\n');
    }
  });

  child.stderr?.on('data', (data: Buffer) => {
    const chunk = data.toString('utf8');
    for (const handler of stderrHandlers) {
      handler(chunk);
    }
  });

  child.on('exit', () => {
    for (const handler of exitHandlers) {
      handler();
    }
  });

  return {
    send(message: unknown): void {
      child.stdin?.write(`${JSON.stringify(message)}\n`);
    },
    onMessage(handler: (message: unknown) => void): void {
      messageHandlers.push(handler);
    },
    onStderr(handler: (chunk: string) => void): void {
      stderrHandlers.push(handler);
    },
    onExit(handler: () => void): void {
      exitHandlers.push(handler);
    },
    offExit(handler: () => void): void {
      const index = exitHandlers.indexOf(handler);
      if (index >= 0) {
        exitHandlers.splice(index, 1);
      }
    },
    close(): void {
      try {
        child.stdin?.end();
      } catch {
        // ignore
      }
      child.kill('SIGTERM');
      setTimeout(() => {
        if (child.exitCode === null) {
          child.kill('SIGKILL');
        }
      }, 2000);
    },
  };
}

/* -------------------------------------------------------------------------- */
/* JSON-RPC message model                                                     */
/* -------------------------------------------------------------------------- */

interface JsonRecord {
  [key: string]: unknown;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface RpcMessage {
  id: number | string | null;
  method: string | null;
  params: JsonRecord | null;
  result: unknown;
  hasResult: boolean;
  hasError: boolean;
  errorMessage: string | null;
}

function parseRpcMessage(raw: unknown): RpcMessage | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = raw['id'];
  const method = raw['method'];
  const error = raw['error'];
  let errorMessage: string | null = null;
  if (isRecord(error) && typeof error['message'] === 'string') {
    errorMessage = error['message'];
  }
  return {
    id: typeof id === 'number' || typeof id === 'string' ? id : null,
    method: typeof method === 'string' ? method : null,
    params: isRecord(raw['params']) ? raw['params'] : null,
    result: raw['result'],
    hasResult: 'result' in raw,
    hasError: 'error' in raw,
    errorMessage,
  };
}

/* -------------------------------------------------------------------------- */
/* Result types                                                               */
/* -------------------------------------------------------------------------- */

export interface AccountInfo {
  type: string | null;
}

export interface ThreadStartResult {
  threadId: string;
  model: string | null;
  modelProvider: string | null;
  cwd: string | null;
  sandboxType: string | null;
  writableRoots: string[];
  networkAccess: boolean | null;
  activePermissionProfileId: string | null;
  defaultPermissions: string | null;
}

export interface TurnResult {
  completed: boolean;
  cancelled: boolean;
  timedOut: boolean;
  agentText: string;
  itemTypes: string[];
  toolNames: string[];
  serverRequests: string[];
  error: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  model: string | null;
  /** True only when a `usage` object with both token counts was observed. */
  usageObserved: boolean;
}

/** A typed client error; `kind` distinguishes timeout, cancellation, etc. */
export class ClientError extends Error {
  readonly kind: 'timeout' | 'cancelled' | 'closed' | 'server-error';

  constructor(kind: ClientError['kind'], message: string) {
    super(message);
    this.name = 'ClientError';
    this.kind = kind;
  }
}

interface PendingRequest {
  resolve: (message: RpcMessage) => void;
  reject: (error: ClientError) => void;
  timer: NodeJS.Timeout;
}

/**
 * A small, reliable Codex app-server client: initialize/initialized,
 * account/read, thread/start, turn/start with item/completed collection, turn
 * interrupt, timeouts, and fail-closed rejection of every server-initiated
 * request. No shell command is ever constructed from model text.
 */
export class CodexAppServerClient {
  private nextId = 0;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly notificationHandlers: Array<(message: RpcMessage) => void> = [];
  private readonly serverRequests: string[] = [];
  private exited = false;

  constructor(private readonly transport: JsonRpcTransport) {
    this.transport.onMessage((raw) => {
      this.handleMessage(raw);
    });
    this.transport.onExit(() => {
      this.exited = true;
      this.failAllPending('closed', 'app-server process exited');
    });
  }

  private failAllPending(kind: ClientError['kind'], message: string): void {
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new ClientError(kind, message));
    }
    this.pending.clear();
  }

  private handleMessage(raw: unknown): void {
    const message = parseRpcMessage(raw);
    if (!message) {
      return;
    }
    // A response to one of our requests.
    if (message.id !== null && (message.hasResult || message.hasError)) {
      const key = typeof message.id === 'number' ? message.id : null;
      const pending = key !== null ? this.pending.get(key) : undefined;
      if (pending && key !== null) {
        clearTimeout(pending.timer);
        this.pending.delete(key);
        pending.resolve(message);
      }
      return;
    }
    // A server-initiated request: fail closed, never honour it.
    if (message.method !== null && message.id !== null) {
      this.serverRequests.push(message.method);
      this.transport.send({
        jsonrpc: '2.0',
        id: message.id,
        error: {
          code: -32001,
          message: 'alter-ego fail-closed: server-initiated requests are denied',
        },
      });
      return;
    }
    // A notification (method without id).
    if (message.method !== null) {
      for (const handler of this.notificationHandlers) {
        handler(message);
      }
    }
  }

  private sendNotification(method: string, params: JsonRecord): void {
    this.transport.send({ jsonrpc: '2.0', method, params });
  }

  private request(
    method: string,
    params: JsonRecord,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<RpcMessage> {
    if (this.exited) {
      return Promise.reject(new ClientError('closed', 'app-server not running'));
    }
    const id = ++this.nextId;
    return new Promise<RpcMessage>((resolve, reject) => {
      let timer: NodeJS.Timeout | null = null;
      const settle = (): void => {
        if (timer) {
          clearTimeout(timer);
        }
        this.pending.delete(id);
      };
      const onAbort = (): void => {
        settle();
        reject(new ClientError('cancelled', `${method} cancelled`));
      };
      timer = setTimeout(() => {
        settle();
        reject(new ClientError('timeout', `${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      this.pending.set(id, { resolve, reject, timer });
      this.transport.send({ jsonrpc: '2.0', id, method, params });
    });
  }

  async initialize(timeoutMs = 20000): Promise<void> {
    const response = await this.request(
      'initialize',
      {
        clientInfo: { name: 'alter-ego-provider', version: appVersion },
        capabilities: { experimentalApi: true },
      },
      timeoutMs,
    );
    if (response.hasError) {
      throw new ClientError('server-error', response.errorMessage ?? 'initialize failed');
    }
    this.sendNotification('initialized', {});
  }

  async accountRead(timeoutMs = 60000): Promise<AccountInfo | null> {
    const response = await this.request('account/read', {}, timeoutMs);
    if (response.hasError || !isRecord(response.result)) {
      return null;
    }
    const result = response.result;
    const account = isRecord(result['account']) ? result['account'] : result;
    const type = account['type'];
    return { type: typeof type === 'string' ? type : null };
  }

  /**
   * Reads the effective Codex config. Returns the raw result (or null when the
   * method errors or returns nothing); callers verify it with
   * `verifyEffectiveConfig` and fail closed on any unproven or unsafe field.
   */
  async configRead(timeoutMs = 60000): Promise<unknown> {
    const response = await this.request('config/read', {}, timeoutMs);
    if (response.hasError) {
      return null;
    }
    return response.result;
  }

  async threadStart(params: JsonRecord, timeoutMs = 60000): Promise<ThreadStartResult | null> {
    const response = await this.request('thread/start', params, timeoutMs);
    if (response.hasError || !isRecord(response.result)) {
      return null;
    }
    const result = response.result;
    const thread = isRecord(result['thread']) ? result['thread'] : null;
    const threadId = thread && typeof thread['id'] === 'string' ? thread['id'] : '';
    const sandbox = isRecord(result['sandbox']) ? result['sandbox'] : null;
    const writableRoots: string[] = [];
    if (sandbox && Array.isArray(sandbox['writableRoots'])) {
      for (const root of sandbox['writableRoots']) {
        if (typeof root === 'string') {
          writableRoots.push(root);
        }
      }
    }
    const profile = isRecord(result['activePermissionProfile'])
      ? result['activePermissionProfile']
      : null;
    return {
      threadId,
      model: typeof result['model'] === 'string' ? result['model'] : null,
      modelProvider: typeof result['modelProvider'] === 'string' ? result['modelProvider'] : null,
      cwd: typeof result['cwd'] === 'string' ? result['cwd'] : null,
      sandboxType: sandbox && typeof sandbox['type'] === 'string' ? sandbox['type'] : null,
      writableRoots,
      networkAccess:
        sandbox && typeof sandbox['networkAccess'] === 'boolean' ? sandbox['networkAccess'] : null,
      activePermissionProfileId:
        profile && typeof profile['id'] === 'string' ? profile['id'] : null,
      defaultPermissions:
        typeof result['defaultPermissions'] === 'string' ? result['defaultPermissions'] : null,
    };
  }

  /** Interrupts an in-flight turn (best-effort notification). */
  interrupt(threadId: string): void {
    this.sendNotification('turn/interrupt', { threadId });
  }

  /**
   * Runs one turn and collects item/completed notifications until
   * turn/completed, a timeout, or cancellation. `serverRequests` captures any
   * server-initiated request that was denied (fail closed). Completion is never
   * fabricated: a turn that times out, is cancelled, or loses the process is
   * reported as such (never `completed`) and usage is only populated when a
   * `usage` object with both token counts was actually observed.
   */
  async turn(
    threadId: string,
    prompt: string,
    opts: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<TurnResult> {
    const timeoutMs = opts.timeoutMs ?? 120000;
    const signal = opts.signal;
    const result: TurnResult = {
      completed: false,
      cancelled: false,
      timedOut: false,
      agentText: '',
      itemTypes: [],
      toolNames: [],
      serverRequests: [],
      error: null,
      inputTokens: null,
      outputTokens: null,
      model: null,
      usageObserved: false,
    };

    // Honor an already-aborted signal without starting a turn at all.
    if (signal?.aborted) {
      result.cancelled = true;
      return result;
    }

    let timer: NodeJS.Timeout | null = null;
    let onAbort: (() => void) | null = null;
    let onExit: (() => void) | null = null;
    let finished = false;
    let resolveDone: (() => void) | null = null;
    const done = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });

    // Cleans up the timer, the abort listener, and the exit listener exactly once.
    const finish = (): void => {
      if (finished) {
        return;
      }
      finished = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (signal && onAbort) {
        signal.removeEventListener('abort', onAbort);
        onAbort = null;
      }
      if (onExit) {
        this.transport.offExit(onExit);
        onExit = null;
      }
      resolveDone?.();
    };

    const handler = (message: RpcMessage): void => {
      if (message.method === 'item/completed' && message.params) {
        const item = isRecord(message.params['item']) ? message.params['item'] : null;
        if (item && typeof item['type'] === 'string') {
          result.itemTypes.push(item['type']);
        }
        if (item && item['type'] === 'agentMessage' && typeof item['text'] === 'string') {
          result.agentText += item['text'];
        }
        if (item && item['type'] === 'commandExecution' && typeof item['command'] === 'string') {
          result.toolNames.push(item['command']);
        }
      }
      if (message.method === 'turn/completed' && message.params) {
        if (typeof message.params['model'] === 'string') {
          result.model = message.params['model'];
        }
        const usage = isRecord(message.params['usage']) ? message.params['usage'] : null;
        if (usage) {
          const inputTokens =
            typeof usage['inputTokens'] === 'number' ? usage['inputTokens'] : null;
          const outputTokens =
            typeof usage['outputTokens'] === 'number' ? usage['outputTokens'] : null;
          if (inputTokens !== null && outputTokens !== null) {
            result.inputTokens = inputTokens;
            result.outputTokens = outputTokens;
            result.usageObserved = true;
          }
        }
        result.completed = true;
        finish();
      }
    };
    this.notificationHandlers.push(handler);
    this.activeTurnHandler = handler;

    timer = setTimeout(() => {
      result.timedOut = true;
      finish();
    }, timeoutMs);

    if (signal) {
      onAbort = (): void => {
        result.cancelled = true;
        this.interrupt(threadId);
        finish();
      };
      signal.addEventListener('abort', onAbort);
    }

    onExit = (): void => {
      result.error = 'app-server process exited during turn';
      finish();
    };
    this.transport.onExit(onExit);

    try {
      const start = await this.request(
        'turn/start',
        { threadId, input: [{ type: 'text', text: prompt }] },
        Math.min(timeoutMs, 60000),
        signal,
      );
      if (start.hasError) {
        result.error = start.errorMessage ?? 'turn/start failed';
        finish();
      } else {
        await done;
      }
    } catch (error) {
      if (error instanceof ClientError) {
        if (error.kind === 'cancelled') {
          result.cancelled = true;
        } else if (error.kind === 'timeout') {
          result.timedOut = true;
        } else {
          result.error = error.message;
        }
      } else if (error instanceof Error) {
        result.error = error.message;
      } else {
        result.error = String(error);
      }
      finish();
    } finally {
      this.removeActiveTurnHandler();
    }
    result.serverRequests = Array.from(new Set(this.serverRequests)).sort();
    return result;
  }

  private activeTurnHandler: ((message: RpcMessage) => void) | null = null;

  private removeActiveTurnHandler(): void {
    if (this.activeTurnHandler) {
      const index = this.notificationHandlers.indexOf(this.activeTurnHandler);
      if (index >= 0) {
        this.notificationHandlers.splice(index, 1);
      }
      this.activeTurnHandler = null;
    }
  }

  /** Denied server-initiated requests observed so far (for tests/diagnostics). */
  deniedServerRequests(): string[] {
    return Array.from(new Set(this.serverRequests)).sort();
  }

  dispose(): void {
    this.removeActiveTurnHandler();
    this.failAllPending('closed', 'client disposed');
    this.transport.close();
  }
}
