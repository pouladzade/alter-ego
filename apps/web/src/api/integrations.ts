import type {
  JobSource,
  MailConnection,
  MailConnectionStatusView,
  MailDispatch,
  MailImport,
} from '@alter-ego/shared';
import { getJson, postJson } from './client';

export function fetchMailStatus(): Promise<MailConnectionStatusView> {
  return getJson<MailConnectionStatusView>('/api/integrations/gmail/status');
}

export function configureMail(clientId: string): Promise<MailConnectionStatusView> {
  return postJson<MailConnectionStatusView>('/api/integrations/gmail/configure', { clientId });
}

export function completeMailOAuth(code: string, state: string): Promise<MailConnection> {
  return postJson<MailConnection>('/api/integrations/gmail/complete', { code, state });
}

export function revokeMail(): Promise<MailConnection> {
  return postJson<MailConnection>('/api/integrations/gmail/revoke', {});
}

export function listImports(): Promise<MailImport[]> {
  return getJson<MailImport[]>('/api/integrations/gmail/imports');
}

export function importMessage(input: {
  gmailMessageId: string;
  gmailThreadId: string;
}): Promise<MailImport> {
  return postJson<MailImport>('/api/integrations/gmail/import', input);
}

export function draftReply(importId: string, body: string): Promise<unknown> {
  return postJson<unknown>('/api/integrations/gmail/draft', { importId, body });
}

export function listDispatches(): Promise<MailDispatch[]> {
  return getJson<MailDispatch[]>('/api/integrations/gmail/dispatches');
}

export function authorizeSend(actionId: string): Promise<{ ok: boolean }> {
  return postJson<{ ok: boolean }>(`/api/integrations/gmail/actions/${actionId}/authorize`, {});
}

export function dispatchMail(actionId: string): Promise<unknown> {
  return postJson<unknown>(`/api/integrations/gmail/actions/${actionId}/dispatch`, { actionId });
}

export function reconcileMail(actionId: string): Promise<unknown> {
  return postJson<unknown>(`/api/integrations/gmail/actions/${actionId}/reconcile`, {});
}

export function listJobSources(): Promise<JobSource[]> {
  return getJson<JobSource[]>('/api/integrations/jobs');
}

export function createJobSource(input: {
  kind: 'linkedin_link' | 'linkedin_alert';
  ref: string;
  title?: string;
  role: string;
}): Promise<JobSource> {
  return postJson<JobSource>('/api/integrations/jobs', input);
}

export function prepareJobSource(id: string): Promise<JobSource> {
  return postJson<JobSource>(`/api/integrations/jobs/${id}/prepare`, {});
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
