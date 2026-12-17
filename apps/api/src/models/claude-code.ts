import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { AccountInfo, ModelInfo } from '@anthropic-ai/claude-agent-sdk';
import type { ClaudeLogin, ModelOption } from '@alter-ego/shared';

const DEFAULT_MODEL = 'claude-sonnet-5-5';
const ANSWER_MS = 15_000;
/** The only settings of Claude Code that the app passes on: where its login is. */
const KEPT = new Set(['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN']);

/** The model used when the owner has chosen none. */
export function standardModel(env: NodeJS.ProcessEnv = process.env): string {
  return env['ALTER_EGO_AGENT_MODEL'] || DEFAULT_MODEL;
}

/** Finds the installed Claude Code executable: env override first, then PATH. */
export function resolveClaudePath(env: NodeJS.ProcessEnv = process.env): string | null {
  const explicit = env['ALTER_EGO_CLAUDE_PATH'];
  if (explicit) {
    return existsSync(explicit) ? explicit : null;
  }
  for (const dir of (env['PATH'] ?? '').split(delimiter)) {
    const candidate = join(dir, 'claude');
    if (dir && existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function requireClaudePath(): string {
  const path = resolveClaudePath();
  if (!path) {
    throw new Error(
      'Claude Code was not found. Install it, or set ALTER_EGO_CLAUDE_PATH to its executable.',
    );
  }
  return path;
}

/**
 * The environment for Claude Code. API keys, other addresses and other providers
 * are left out, so the work always runs on the owner's subscription.
 */
export function subscriptionEnv(
  env: NodeJS.ProcessEnv = process.env,
): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => KEPT.has(name) || !/^(ANTHROPIC_|CLAUDE)/i.test(name)),
  );
}

export function hasApiKey(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env['ANTHROPIC_API_KEY'] || env['ANTHROPIC_AUTH_TOKEN']);
}

export interface ClaudeAccount {
  login: ClaudeLogin;
  plan: string | null;
  models: ModelOption[];
}

/** Asks Claude Code how it is signed in and what it offers. Injectable so tests need no login. */
export type AccountReader = () => Promise<ClaudeAccount>;
export const ACCOUNT_READER = Symbol('CLAUDE_ACCOUNT_READER');

export function loginOf(account: AccountInfo): ClaudeLogin {
  if (account.apiKeySource && !['none', 'oauth'].includes(account.apiKeySource)) return 'api_key';
  if (account.subscriptionType || account.tokenSource === 'CLAUDE_CODE_OAUTH_TOKEN') {
    return 'subscription';
  }
  return 'signed_out';
}

/** One row per model; the short names ("opus") stand for the newest of their kind. */
export function optionsOf(models: readonly ModelInfo[]): ModelOption[] {
  const options = new Map<string, ModelOption>();
  for (const model of models) {
    const id = model.resolvedModel ?? model.value;
    if (model.value === 'default' || options.has(id)) continue;
    options.set(id, {
      id,
      name: model.displayName,
      description: model.description,
      older: model.value.startsWith('claude-'),
    });
  }
  return [...options.values()];
}

/** Starts Claude Code, reads what it says about itself and ends it. No model is asked. */
export const readAccount: AccountReader = async () => {
  const claudePath = resolveClaudePath();
  if (!claudePath) return { login: 'missing', plan: null, models: [] };
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ANSWER_MS);
  const silence = new Promise<void>((resolve) => {
    abort.signal.addEventListener('abort', () => resolve());
  });
  const q = query({
    // Waits without a message until the answer is there.
    // eslint-disable-next-line require-yield
    prompt: (async function* () {
      await silence;
    })(),
    options: {
      pathToClaudeCodeExecutable: claudePath,
      env: subscriptionEnv(),
      abortController: abort,
      cwd: tmpdir(),
      persistSession: false,
      settingSources: [],
      strictMcpConfig: true,
      tools: [],
    },
  });
  try {
    const { account, models } = await q.initializationResult();
    return {
      login: loginOf(account),
      plan: account.subscriptionType ?? null,
      models: optionsOf(models),
    };
  } catch {
    return { login: 'unknown', plan: null, models: [] };
  } finally {
    clearTimeout(timer);
    q.close();
    abort.abort();
  }
};
