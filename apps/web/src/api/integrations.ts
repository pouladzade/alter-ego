import type {
  Draft,
  JobSource,
  MailConnection,
  MailConnectionStatusView,
  MailDispatch,
  MailImport,
  MailSearchHit,
  ProviderRun,
  SecretKeyStatus,
} from '@alter-ego/shared';
import { getJson, postJson } from './client';

export function fetchMailStatus(): Promise<MailConnectionStatusView> {
  return getJson<MailConnectionStatusView>('/api/integrations/gmail/status');
}

export function configureMail(clientId: string): Promise<MailConnectionStatusView> {
  return postJson<MailConnectionStatusView>('/api/integrations/gmail/configure', { clientId });
}

export function revokeMail(): Promise<MailConnection> {
  return postJson<MailConnection>('/api/integrations/gmail/revoke', {});
}

/* ------------------------- At-rest secret key ---------------------------- */

export function fetchSecretKeyStatus(): Promise<SecretKeyStatus> {
  return getJson<SecretKeyStatus>('/api/integrations/secret-key/status');
}

export function setupSecretKey(passphrase: string): Promise<SecretKeyStatus> {
  return postJson<SecretKeyStatus>('/api/integrations/secret-key/setup', { passphrase });
}

export function unlockSecretKey(passphrase: string): Promise<SecretKeyStatus> {
  return postJson<SecretKeyStatus>('/api/integrations/secret-key/unlock', { passphrase });
}

export function lockSecretKey(): Promise<SecretKeyStatus> {
  return postJson<SecretKeyStatus>('/api/integrations/secret-key/lock', {});
}

/* --------------------------- Imports and search -------------------------- */

export function listImports(): Promise<MailImport[]> {
  return getJson<MailImport[]>('/api/integrations/gmail/imports');
}

export function searchMail(query: string): Promise<MailSearchHit[]> {
  return getJson<MailSearchHit[]>(`/api/integrations/gmail/search?q=${encodeURIComponent(query)}`);
}

export function importMessage(input: {
  gmailMessageId: string;
  gmailThreadId: string;
}): Promise<MailImport> {
  return postJson<MailImport>('/api/integrations/gmail/import', input);
}

/* --------------------------- Drafts and dispatch ------------------------- */

export function draftReply(importId: string, body: string): Promise<Draft> {
  return postJson<Draft>('/api/integrations/gmail/draft', { importId, body });
}

export interface MailSendResult {
  outcome: 'confirmed_success' | 'confirmed_failure' | 'outcome_unknown';
  dispatch: MailDispatch | null;
}

export function listDispatches(): Promise<MailDispatch[]> {
  return getJson<MailDispatch[]>('/api/integrations/gmail/dispatches');
}

export function authorizeSend(actionId: string): Promise<{ ok: boolean }> {
  return postJson<{ ok: boolean }>(`/api/integrations/gmail/actions/${actionId}/authorize`, {});
}

export function dispatchMail(actionId: string): Promise<MailSendResult> {
  return postJson<MailSendResult>(`/api/integrations/gmail/actions/${actionId}/dispatch`, {
    actionId,
  });
}

export function reconcileMail(
  actionId: string,
): Promise<{ outcome: 'confirmed_success' | 'still_unknown'; evidence: string }> {
  return postJson<{ outcome: 'confirmed_success' | 'still_unknown'; evidence: string }>(
    `/api/integrations/gmail/actions/${actionId}/reconcile`,
    {},
  );
}

export function listJobSources(): Promise<JobSource[]> {
  return getJson<JobSource[]>('/api/integrations/jobs');
}

export function createJobSource(input: {
  kind: 'linkedin_link' | 'linkedin_alert';
  ref: string;
  /** Owner-pasted HTTPS LinkedIn job URL (required for alert sources). */
  jobUrl?: string;
  title?: string;
  role: string;
  company: string;
  location: string;
  postingText: string;
}): Promise<JobSource> {
  return postJson<JobSource>('/api/integrations/jobs', input);
}

export function prepareJobSource(id: string): Promise<JobSource> {
  return postJson<JobSource>(`/api/integrations/jobs/${id}/prepare`, {});
}

export function generateJobDraft(
  id: string,
  claimIds: string[],
): Promise<{ run: ProviderRun; draft: Draft | null }> {
  return postJson<{ run: ProviderRun; draft: Draft | null }>(`/api/integrations/jobs/${id}/draft`, {
    claimIds,
  });
}

export function handOffJobSource(id: string): Promise<JobSource> {
  return postJson<JobSource>(`/api/integrations/jobs/${id}/handoff`, {});
}

export function markJobSubmitted(id: string): Promise<JobSource> {
  return postJson<JobSource>(`/api/integrations/jobs/${id}/submitted`, {});
}

export function confirmJobSource(id: string): Promise<JobSource> {
  return postJson<JobSource>(`/api/integrations/jobs/${id}/confirm`, {});
}

export function abandonJobSource(id: string): Promise<JobSource> {
  return postJson<JobSource>(`/api/integrations/jobs/${id}/abandon`, {});
}
