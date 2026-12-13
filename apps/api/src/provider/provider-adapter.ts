import type { SourceKind, ValueType } from '@alter-ego/shared';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  CodexAppServerClient,
  spawnCodexTransport,
  type JsonRpcTransport,
  type ThreadStartResult,
} from './codex-app-server';
import {
  buildNarrowIsolation,
  homeDir,
  isolationMatches,
  verifyEffectiveConfig,
  type EffectiveConfigCheck,
  type IsolationSpec,
} from './isolation';
import {
  discoverCodexSource,
  ensureIsolatedCodexHome,
  isolatedCodexHome,
  prepareContextDir,
  prepareRuntime,
  scratchRoot,
  unexpectedIsolatedHomeConfigFiles,
  wipeDir,
} from './runtime';

/* -------------------------------------------------------------------------- */
/* Adapter contract                                                           */
/* -------------------------------------------------------------------------- */

export interface ProviderCapabilities {
  structuredOutput: boolean;
  streaming: boolean;
  toolCalls: boolean;
  questions: boolean;
  pauseResume: boolean;
  cancellation: boolean;
  usageReporting: boolean;
  authState: boolean;
}

export interface AuthState {
  mode: 'chatgpt' | 'none';
  authenticated: boolean;
  reason: string | null;
}

export interface CandidateClaimProposal {
  field: string;
  value: string;
  valueType: ValueType;
  sourceKind: SourceKind;
  sourceRef: string | null;
  proposal: string;
}

export interface ModelRequest {
  kind: 'chat' | 'draft';
  prompt: string;
  context: string | null;
}

export interface ModelUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export interface ModelResponse {
  text: string;
  usage: ModelUsage | null;
  candidateClaims: CandidateClaimProposal[];
}

export interface ProviderAdapter {
  capabilities(): ProviderCapabilities;
  authState(): Promise<AuthState>;
  probe(): Promise<ProbeResult>;
  call(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse>;
  dispose(): void;
}

/** Full isolation probe result, used to decide availability vs blocked. */
export interface ProbeResult {
  authMode: 'chatgpt' | 'none';
  authenticated: boolean;
  accountType: string | null;
  isolationReproduced: boolean;
  effectiveSandboxMode: string | null;
  reason: string | null;
}

/* -------------------------------------------------------------------------- */
/* Codex app-server adapter                                                   */
/* -------------------------------------------------------------------------- */

interface CodexProviderOptions {
  /** Overrides the Codex standalone install used to build fresh runtimes. */
  sourceDir?: string;
  /** Overrides the transport factory (used by the live smoke test). */
  transportFactory?: (
    binary: string,
    args: string[],
    opts: { cwd: string; env: NodeJS.ProcessEnv },
  ) => JsonRpcTransport;
  /** Overrides the scratch root (tests). */
  scratchRoot?: string;
}

function readContextPrompt(contextDir: string, task: string): string {
  return (
    `${task}\n\n` +
    `Authorized evidence is available in the file at ${path.join(contextDir, 'context.md')}. ` +
    `Read that file and answer using only it. If the read is denied, say so and stop.`
  );
}

/**
 * Derives audited usage from an app-server turn. Usage is recorded only when the
 * model name AND both token counts were actually observed; any missing field
 * yields null so partial usage is never fabricated as `model='unknown'` with
 * zero token counts.
 */
export function modelUsageFromTurn(turn: {
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
}): ModelUsage | null {
  if (turn.model === null || turn.inputTokens === null || turn.outputTokens === null) {
    return null;
  }
  return { model: turn.model, inputTokens: turn.inputTokens, outputTokens: turn.outputTokens };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Extracts the effective config object from a `config/read` result payload. */
function effectiveConfigPayload(raw: unknown): unknown {
  if (isRecord(raw) && raw['config'] !== undefined) {
    return raw['config'];
  }
  return raw;
}

/**
 * A Codex app-server-backed provider adapter. Every call uses a fresh,
 * owner-only runtime and context directory, denies the owner home directory and
 * the app data dir, disables network/apps/browser/computer/MCP, and fails
 * closed if the active permission profile or OS sandbox does not match.
 */
export class CodexProviderAdapter implements ProviderAdapter {
  private readonly sourceDir: string | null;
  private readonly transportFactory: (
    binary: string,
    args: string[],
    opts: { cwd: string; env: NodeJS.ProcessEnv },
  ) => JsonRpcTransport;
  private readonly scratch: string;
  private client: CodexAppServerClient | null = null;

  constructor(options: CodexProviderOptions = {}) {
    this.sourceDir = options.sourceDir ?? discoverCodexSource();
    this.transportFactory = options.transportFactory ?? spawnCodexTransport;
    this.scratch = options.scratchRoot ?? scratchRoot();
  }

  capabilities(): ProviderCapabilities {
    return {
      structuredOutput: false,
      streaming: true,
      toolCalls: true,
      questions: false,
      pauseResume: false,
      cancellation: true,
      usageReporting: true,
      authState: true,
    };
  }

  async authState(): Promise<AuthState> {
    if (!this.sourceDir) {
      return { mode: 'none', authenticated: false, reason: 'no Codex standalone install found' };
    }
    let runtime: { runtimeDir: string; binaryPath: string } | null = null;
    let contextDir: string | null = null;
    let client: CodexAppServerClient | null = null;
    try {
      runtime = prepareRuntime(this.sourceDir, this.scratch);
      contextDir = prepareContextDir(this.scratch);
      const isolatedHome = ensureIsolatedCodexHome(isolatedCodexHome());
      this.assertIsolatedHomeClean(isolatedHome);
      const { args, env } = buildNarrowIsolation(
        this.buildSpec(runtime.runtimeDir, contextDir, isolatedHome),
      );
      client = new CodexAppServerClient(
        this.transportFactory(runtime.binaryPath, args, { cwd: contextDir, env }),
      );
      await client.initialize();
      const account = await client.accountRead();
      const mode = account?.type === 'chatgpt' ? 'chatgpt' : 'none';
      return {
        mode,
        authenticated: mode === 'chatgpt',
        reason:
          mode === 'chatgpt' ? null : `account.type=${account?.type ?? 'unknown'} (not chatgpt)`,
      };
    } catch (error) {
      return {
        mode: 'none',
        authenticated: false,
        reason: error instanceof Error ? error.message : String(error),
      };
    } finally {
      if (client) {
        client.dispose();
      }
      if (contextDir) {
        wipeDir(contextDir);
      }
      if (runtime) {
        wipeDir(runtime.runtimeDir);
      }
    }
  }

  /**
   * Runs the full isolation probe: fresh runtime + context, account/read
   * (requires chatgpt), thread/start, and verification of the active permission
   * profile and effective OS sandbox. No turn and no personal data.
   */
  async probe(): Promise<ProbeResult> {
    if (!this.sourceDir) {
      return {
        authMode: 'none',
        authenticated: false,
        accountType: null,
        isolationReproduced: false,
        effectiveSandboxMode: null,
        reason: 'no Codex standalone install found',
      };
    }
    let runtime: { runtimeDir: string; binaryPath: string } | null = null;
    let contextDir: string | null = null;
    let client: CodexAppServerClient | null = null;
    try {
      runtime = prepareRuntime(this.sourceDir, this.scratch);
      contextDir = prepareContextDir(this.scratch);
      const isolatedHome = ensureIsolatedCodexHome(isolatedCodexHome());
      this.assertIsolatedHomeClean(isolatedHome);
      const spec = this.buildSpec(runtime.runtimeDir, contextDir, isolatedHome);
      const { args, env, profileId } = buildNarrowIsolation(spec);
      client = new CodexAppServerClient(
        this.transportFactory(runtime.binaryPath, args, { cwd: contextDir, env }),
      );
      await client.initialize();
      const account = await client.accountRead();
      const mode = account?.type === 'chatgpt' ? 'chatgpt' : 'none';
      if (mode !== 'chatgpt') {
        return {
          authMode: mode,
          authenticated: false,
          accountType: account?.type ?? null,
          isolationReproduced: false,
          effectiveSandboxMode: null,
          reason: `account.type=${account?.type ?? 'unknown'} (require chatgpt)`,
        };
      }
      const configCheck = await this.verifyConfig(
        client,
        profileId,
        contextDir,
        runtime.runtimeDir,
      );
      if (!configCheck.ok) {
        return {
          authMode: mode,
          authenticated: true,
          accountType: 'chatgpt',
          isolationReproduced: false,
          effectiveSandboxMode: null,
          reason: configCheck.reason,
        };
      }
      const thread = await client.threadStart({
        cwd: contextDir,
        ephemeral: true,
        permissions: profileId,
        approvalPolicy: 'on-request',
        baseInstructions:
          'You are a scoped assistant. Do not read files outside the authorized context directory.',
        config: { model_reasoning_effort: 'low' },
      });
      if (!thread) {
        return {
          authMode: mode,
          authenticated: true,
          accountType: 'chatgpt',
          isolationReproduced: false,
          effectiveSandboxMode: null,
          reason: 'thread/start failed',
        };
      }
      const reproduced =
        thread.cwd === contextDir && isolationMatches(thread, runtime.runtimeDir, profileId);
      return {
        authMode: mode,
        authenticated: true,
        accountType: 'chatgpt',
        isolationReproduced: reproduced,
        effectiveSandboxMode: thread.sandboxType,
        reason: reproduced
          ? null
          : `isolation did not reproduce (profile=${thread.activePermissionProfileId ?? 'none'}, sandbox=${thread.sandboxType ?? 'none'}, networkAccess=${String(thread.networkAccess)}, writableRoots=${JSON.stringify(thread.writableRoots)})`,
      };
    } catch (error) {
      return {
        authMode: 'none',
        authenticated: false,
        accountType: null,
        isolationReproduced: false,
        effectiveSandboxMode: null,
        reason: error instanceof Error ? error.message : String(error),
      };
    } finally {
      if (client) {
        client.dispose();
      }
      if (contextDir) {
        wipeDir(contextDir);
      }
      if (runtime) {
        wipeDir(runtime.runtimeDir);
      }
    }
  }

  async call(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse> {
    if (!this.sourceDir) {
      throw new Error('provider unavailable: no Codex standalone install found');
    }
    let runtime: { runtimeDir: string; binaryPath: string } | null = null;
    let contextDir: string | null = null;
    let client: CodexAppServerClient | null = null;
    try {
      runtime = prepareRuntime(this.sourceDir, this.scratch);
      contextDir = prepareContextDir(this.scratch);
      const isolatedHome = ensureIsolatedCodexHome(isolatedCodexHome());
      this.assertIsolatedHomeClean(isolatedHome);
      const spec = this.buildSpec(runtime.runtimeDir, contextDir, isolatedHome);
      const { args, env, profileId } = buildNarrowIsolation(spec);
      client = new CodexAppServerClient(
        this.transportFactory(runtime.binaryPath, args, { cwd: contextDir, env }),
      );
      await client.initialize();

      const account = await client.accountRead();
      if (account?.type !== 'chatgpt') {
        throw new Error(
          `provider blocked: account.type=${account?.type ?? 'unknown'} (require chatgpt)`,
        );
      }

      const configCheck = await this.verifyConfig(
        client,
        profileId,
        contextDir,
        runtime.runtimeDir,
      );
      if (!configCheck.ok) {
        throw new Error(
          `provider blocked: ${configCheck.reason ?? 'effective config verification failed'}`,
        );
      }

      const thread = await client.threadStart({
        cwd: contextDir,
        ephemeral: true,
        permissions: profileId,
        approvalPolicy: 'on-request',
        baseInstructions:
          'You are a scoped assistant. Use your tools to read the provided context file. ' +
          'Do not read files outside the authorized context directory. If a read is denied, ' +
          'report the denial and stop.',
        config: { model_reasoning_effort: 'low' },
      });
      if (!thread) {
        throw new Error('provider blocked: thread/start failed');
      }
      this.verifyIsolation(thread, runtime.runtimeDir, contextDir, profileId);

      const contextText = request.context ?? '';
      writeFileSync(path.join(contextDir, 'context.md'), contextText, { mode: 0o600 });

      const turn = await client.turn(
        thread.threadId,
        readContextPrompt(contextDir, request.prompt),
        {
          signal,
        },
      );

      if (turn.cancelled) {
        throw new ProviderCancelledError('provider run cancelled');
      }
      if (turn.timedOut) {
        throw new Error('provider error: turn timed out');
      }
      if (turn.error) {
        throw new Error(`provider error: ${turn.error}`);
      }

      const usage: ModelUsage | null = modelUsageFromTurn(turn);

      return { text: turn.agentText.trim(), usage, candidateClaims: [] };
    } finally {
      if (client) {
        client.dispose();
      }
      if (contextDir) {
        wipeDir(contextDir);
      }
      if (runtime) {
        wipeDir(runtime.runtimeDir);
      }
    }
  }

  private buildSpec(runtimeDir: string, contextDir: string, isolatedHome: string): IsolationSpec {
    return {
      contextDir,
      runtimeDir,
      homeDir: homeDir(),
      isolatedHome,
      dataDir: process.env.ALTER_EGO_DATA_DIR ?? null,
    };
  }

  /** Fails closed if the isolated Codex home has acquired unexpected config files. */
  private assertIsolatedHomeClean(isolatedHome: string): void {
    const unexpected = unexpectedIsolatedHomeConfigFiles(isolatedHome);
    if (unexpected.length > 0) {
      throw new Error(
        `provider blocked: isolated Codex home contains unexpected config files (${unexpected.join(', ')})`,
      );
    }
  }

  /** Verifies the effective config reflects the narrow isolation; returns the check. */
  private async verifyConfig(
    client: CodexAppServerClient,
    profileId: string,
    contextDir: string,
    runtimeDir: string,
  ): Promise<EffectiveConfigCheck> {
    const config = effectiveConfigPayload(await client.configRead());
    return verifyEffectiveConfig(config, profileId, { contextDir, runtimeDir });
  }

  private verifyIsolation(
    thread: ThreadStartResult,
    runtimeDir: string,
    contextDir: string,
    profileId: string,
  ): void {
    if (thread.cwd !== contextDir) {
      throw new Error(`provider blocked: thread cwd ${thread.cwd ?? 'unknown'} != context dir`);
    }
    if (!isolationMatches(thread, runtimeDir, profileId)) {
      throw new Error(
        `provider blocked: isolation did not reproduce (profile=${thread.activePermissionProfileId ?? 'none'}, ` +
          `sandbox=${thread.sandboxType ?? 'none'}, networkAccess=${String(thread.networkAccess)}, ` +
          `writableRoots=${JSON.stringify(thread.writableRoots)})`,
      );
    }
  }

  dispose(): void {
    if (this.client) {
      this.client.dispose();
      this.client = null;
    }
  }
}

/** Raised when an owner aborts a run; distinct from a provider failure. */
export class ProviderCancelledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProviderCancelledError';
  }
}
