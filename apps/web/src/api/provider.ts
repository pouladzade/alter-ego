import type {
  CandidateClaim,
  Draft,
  Grant,
  ProviderRun,
  ProviderStatus,
  ProviderUsage,
} from '@alter-ego/shared';
import { getJson, postJson } from './client';

export function fetchProviderStatus(): Promise<ProviderStatus> {
  return getJson<ProviderStatus>('/api/provider/status');
}

export function probeProvider(): Promise<ProviderStatus> {
  return postJson<ProviderStatus>('/api/provider/probe', {});
}

export function listProviderRuns(): Promise<ProviderRun[]> {
  return getJson<ProviderRun[]>('/api/provider/runs');
}

export function cancelProviderRun(runId: string): Promise<ProviderRun> {
  return postJson<ProviderRun>('/api/provider/runs/cancel', { runId });
}

export function listProviderUsage(): Promise<ProviderUsage[]> {
  return getJson<ProviderUsage[]>('/api/provider/usage');
}

export function listCandidateClaims(): Promise<CandidateClaim[]> {
  return getJson<CandidateClaim[]>('/api/provider/candidate-claims');
}

export function decideCandidateClaim(
  id: string,
  decision: 'accepted' | 'rejected',
): Promise<CandidateClaim> {
  return postJson<CandidateClaim>(`/api/provider/candidate-claims/${id}/decide`, { decision });
}

export function runDraft(caseId: string): Promise<{ run: ProviderRun; draft: Draft | null }> {
  return postJson<{ run: ProviderRun; draft: Draft | null }>('/api/provider/draft', { caseId });
}

export function grantCaseAccess(caseId: string, subjectEntityIds: string[] = []): Promise<Grant[]> {
  return postJson<Grant[]>('/api/provider/grant-case-access', { caseId, subjectEntityIds });
}
