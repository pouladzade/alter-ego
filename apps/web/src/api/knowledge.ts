import type {
  Claim,
  ClaimEvidence,
  CreateClaimInput,
  Entity,
  SupersedeClaimInput,
} from '@alter-ego/shared';
import { getJson, postJson } from './client';

export function getOwner(): Promise<Entity> {
  return getJson<Entity>('/api/knowledge/owner');
}

export function listClaims(subjectEntityId?: string): Promise<Claim[]> {
  const qs = subjectEntityId ? `?subjectEntityId=${encodeURIComponent(subjectEntityId)}` : '';
  return getJson<Claim[]>(`/api/knowledge/claims${qs}`);
}

export function listCurrent(subjectEntityId?: string, field?: string): Promise<Claim[]> {
  const params = new URLSearchParams();
  if (subjectEntityId) params.set('subjectEntityId', subjectEntityId);
  if (field) params.set('field', field);
  return getJson<Claim[]>(`/api/knowledge/claims/current?${params.toString()}`);
}

export function createClaim(input: CreateClaimInput): Promise<Claim> {
  return postJson<Claim>('/api/knowledge/claims', input);
}

export function decideClaim(
  id: string,
  decision: 'accepted' | 'disputed' | 'withdrawn',
): Promise<Claim> {
  return postJson<Claim>(`/api/knowledge/claims/${id}/decide`, { decision });
}

export function supersedeClaim(
  id: string,
  input: SupersedeClaimInput,
): Promise<{ successor: Claim }> {
  return postJson<{ successor: Claim }>(`/api/knowledge/claims/${id}/supersede`, input);
}

export function getEvidence(claimId: string): Promise<ClaimEvidence[]> {
  return getJson<ClaimEvidence[]>(`/api/knowledge/claims/${claimId}/evidence`);
}
