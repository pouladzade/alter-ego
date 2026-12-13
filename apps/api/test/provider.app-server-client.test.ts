import { describe, it, expect } from 'vitest';
import { CodexAppServerClient, type JsonRpcTransport } from '../src/provider/codex-app-server';

interface JsonRecord {
  [key: string]: unknown;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A scriptable in-process JSON-RPC server backing the client under test. */
class FakeServer implements JsonRpcTransport {
  readonly sent: JsonRecord[] = [];
  private readonly msgHandlers: Array<(m: unknown) => void> = [];
  private readonly exitHandlers: Array<() => void> = [];
  accountType = 'chatgpt';
  respondToRequests = true;

  send(message: unknown): void {
    this.sent.push(message as JsonRecord);
    if (!this.respondToRequests) {
      return;
    }
    const msg = isRecord(message) ? message : null;
    if (!msg) {
      return;
    }
    const method = typeof msg['method'] === 'string' ? msg['method'] : '';
    const id = msg['id'];
    if (method === 'initialize') {
      this.emit({ jsonrpc: '2.0', id, result: {} });
    } else if (method === 'account/read') {
      this.emit({ jsonrpc: '2.0', id, result: { account: { type: this.accountType } } });
    } else if (method === 'thread/start') {
      this.emit({
        jsonrpc: '2.0',
        id,
        result: {
          thread: { id: 'thread-1' },
          model: 'gpt-test',
          cwd: '/ctx',
          sandbox: { type: 'workspaceWrite', writableRoots: ['/rt'], networkAccess: false },
          activePermissionProfile: { id: 'alter-ego-narrow' },
        },
      });
    } else if (method === 'turn/start') {
      this.emit({ jsonrpc: '2.0', id, result: {} });
      this.emit({
        jsonrpc: '2.0',
        method: 'item/completed',
        params: { item: { type: 'agentMessage', text: 'hello from fake' } },
      });
      this.emit({ jsonrpc: '2.0', method: 'turn/completed', params: { model: 'gpt-test' } });
    }
  }

  onMessage(handler: (m: unknown) => void): void {
    this.msgHandlers.push(handler);
  }

  onStderr(handler: (chunk: string) => void): void {
    void handler;
  }

  onExit(handler: () => void): void {
    this.exitHandlers.push(handler);
  }

  emit(message: unknown): void {
    for (const handler of this.msgHandlers) {
      handler(message);
    }
  }

  close(): void {
    for (const handler of this.exitHandlers) {
      handler();
    }
  }
}

describe('CodexAppServerClient', () => {
  it('authenticates and reports the account type (auth mode)', async () => {
    const server = new FakeServer();
    const client = new CodexAppServerClient(server);
    await client.initialize();
    const account = await client.accountRead();
    expect(account?.type).toBe('chatgpt');
    client.dispose();
  });

  it('reports a non-chatgpt account type without fabricating', async () => {
    const server = new FakeServer();
    server.accountType = 'free';
    const client = new CodexAppServerClient(server);
    await client.initialize();
    const account = await client.accountRead();
    expect(account?.type).toBe('free');
    client.dispose();
  });

  it('collects a turn until turn/completed', async () => {
    const server = new FakeServer();
    const client = new CodexAppServerClient(server);
    await client.initialize();
    const thread = await client.threadStart({ cwd: '/ctx', ephemeral: true });
    expect(thread?.threadId).toBe('thread-1');
    const turn = await client.turn('thread-1', 'say hello');
    expect(turn.completed).toBe(true);
    expect(turn.agentText).toBe('hello from fake');
    expect(turn.itemTypes).toContain('agentMessage');
    expect(turn.model).toBe('gpt-test');
    client.dispose();
  });

  it('denies every server-initiated request (fail closed)', async () => {
    const server = new FakeServer();
    const client = new CodexAppServerClient(server);
    await client.initialize();
    server.emit({ jsonrpc: '2.0', id: 100, method: 'mcp__tools__call', params: {} });
    server.emit({ jsonrpc: '2.0', id: 101, method: 'approval/request', params: {} });
    expect(client.deniedServerRequests()).toEqual(
      expect.arrayContaining(['mcp__tools__call', 'approval/request']),
    );
    const errors = server.sent.filter(
      (m) => isRecord(m['error']) && (m['id'] === 100 || m['id'] === 101),
    );
    expect(errors.length).toBe(2);
    client.dispose();
  });

  it('rejects a pending request when the process closes (provider failure)', async () => {
    const server = new FakeServer();
    server.respondToRequests = false;
    const client = new CodexAppServerClient(server);
    const initPromise = client.initialize(5000);
    server.close();
    await expect(initPromise).rejects.toMatchObject({ kind: 'closed' });
    client.dispose();
  });

  it('cancels an in-flight turn on abort', async () => {
    const server = new FakeServer();
    server.respondToRequests = false;
    const client = new CodexAppServerClient(server);
    const controller = new AbortController();
    const turnPromise = client.turn('thread-1', 'long task', { signal: controller.signal });
    controller.abort();
    const turn = await turnPromise;
    expect(turn.cancelled).toBe(true);
    const interrupts = server.sent.filter((m) => m['method'] === 'turn/interrupt');
    expect(interrupts.length).toBeGreaterThan(0);
    client.dispose();
  });

  it('tolerates an unexpected notification without crashing', async () => {
    const server = new FakeServer();
    const client = new CodexAppServerClient(server);
    await client.initialize();
    server.emit({ jsonrpc: '2.0', method: 'unknown/notification', params: {} });
    const thread = await client.threadStart({ cwd: '/ctx' });
    const turn = await client.turn(thread?.threadId ?? 'thread-1', 'hi');
    expect(turn.completed).toBe(true);
    client.dispose();
  });

  it('times out a turn that never completes', async () => {
    const server = new FakeServer();
    server.respondToRequests = false;
    const client = new CodexAppServerClient(server);
    const turn = await client.turn('thread-1', 'hi', { timeoutMs: 40 });
    expect(turn.timedOut).toBe(true);
    client.dispose();
  });
});
