import {
  ProviderCancelledError,
  type AuthState,
  type CandidateClaimProposal,
  type ModelRequest,
  type ModelResponse,
  type ProbeResult,
  type ProviderAdapter,
  type ProviderCapabilities,
} from '../src/provider/provider-adapter';

export interface FakeProviderConfig {
  availability: 'unavailable' | 'available' | 'blocked';
  reason?: string | null;
  /** Overrides the default (echo the request context) response text. */
  responseText?: string;
  candidateClaims?: CandidateClaimProposal[];
  /** When set, `call` throws this error (simulates provider failure). */
  failWith?: Error;
  /** When true, `call` hangs until the signal aborts (simulates a slow turn). */
  hang?: boolean;
}

/**
 * Deterministic in-process provider adapter for tests. Defaults to echoing the
 * request context as the response text, so context-scoping assertions can check
 * exactly what the provider was allowed to see.
 */
export class FakeProviderAdapter implements ProviderAdapter {
  readonly calls: ModelRequest[] = [];

  constructor(private readonly config: FakeProviderConfig) {}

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

  authState(): Promise<AuthState> {
    const authenticated = this.config.availability !== 'unavailable';
    return Promise.resolve({
      mode: authenticated ? 'chatgpt' : 'none',
      authenticated,
      reason: authenticated ? null : (this.config.reason ?? 'unavailable'),
    });
  }

  probe(): Promise<ProbeResult> {
    const authenticated = this.config.availability !== 'unavailable';
    const isolationReproduced = this.config.availability === 'available';
    return Promise.resolve({
      authMode: authenticated ? 'chatgpt' : 'none',
      authenticated,
      accountType: authenticated ? 'chatgpt' : null,
      isolationReproduced,
      effectiveSandboxMode: isolationReproduced ? 'workspaceWrite' : null,
      reason:
        this.config.availability === 'blocked'
          ? (this.config.reason ?? 'isolation did not reproduce')
          : (this.config.reason ?? null),
    });
  }

  async call(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse> {
    this.calls.push(request);
    if (this.config.hang) {
      await new Promise<void>((resolve) => {
        const onAbort = (): void => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        };
        if (signal.aborted) {
          resolve();
        } else {
          signal.addEventListener('abort', onAbort);
        }
      });
      throw new ProviderCancelledError('cancelled');
    }
    if (signal.aborted) {
      throw new ProviderCancelledError('cancelled');
    }
    if (this.config.failWith) {
      throw this.config.failWith;
    }
    return {
      text: this.config.responseText ?? request.context ?? '',
      usage: { model: 'fake', inputTokens: 1, outputTokens: 1 },
      candidateClaims: this.config.candidateClaims ?? [],
    };
  }

  dispose(): void {
    // no-op
  }
}
