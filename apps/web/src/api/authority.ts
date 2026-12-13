import type { Action, Approval, AuditEntry, Grant, Permission } from '@alter-ego/shared';
import { getJson, postJson } from './client';

export function listGrants(): Promise<Grant[]> {
  return getJson<Grant[]>('/api/authority/grants');
}

export function createGrant(input: {
  granteeKind: string;
  granteeId: string;
  perm: Permission;
  resourceKind: string;
  resourceId: string;
  purpose: string;
}): Promise<Grant> {
  return postJson<Grant>('/api/authority/grants', input);
}

export function revokeGrant(id: string, reason: string): Promise<Grant> {
  return postJson<Grant>(`/api/authority/grants/${id}/revoke`, { reason });
}

export function listApprovals(): Promise<Approval[]> {
  return getJson<Approval[]>('/api/authority/approvals');
}

export function decideApproval(id: string, decision: 'approved' | 'rejected'): Promise<Approval> {
  return postJson<Approval>(`/api/authority/approvals/${id}/decide`, { decision });
}

export function revokeApproval(id: string, reason: string): Promise<Approval> {
  return postJson<Approval>(`/api/authority/approvals/${id}/revoke`, { reason });
}

export function listActions(): Promise<Action[]> {
  return getJson<Action[]>('/api/authority/actions');
}

export function listAudit(limit = 200): Promise<AuditEntry[]> {
  return getJson<AuditEntry[]>(`/api/authority/audit?limit=${limit}`);
}
