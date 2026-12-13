import type { DocumentSummary, VaultFileDetail } from '@alter-ego/shared';
import { deleteJson, getJson, postForm } from './client';

export function uploadDocument(file: File): Promise<DocumentSummary> {
  const form = new FormData();
  form.append('file', file);
  return postForm<DocumentSummary>('/api/documents/upload', form);
}

export function listFiles(): Promise<VaultFileDetail[]> {
  return getJson<VaultFileDetail[]>('/api/documents');
}

export function listDocuments(): Promise<DocumentSummary[]> {
  return getJson<DocumentSummary[]>('/api/documents/docs');
}

export function deleteDocument(vaultFileId: string): Promise<{ deleted: boolean }> {
  return deleteJson<{ deleted: boolean }>(`/api/documents/${vaultFileId}`);
}
