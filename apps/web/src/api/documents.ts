import type {
  DocumentRecord,
  DocumentRecordInput,
  DocumentSetMissingResponse,
  DocumentSummary,
  DocumentTypesResponse,
  DocumentsEndingResponse,
  VaultFileDetail,
} from '@alter-ego/shared';
import { deleteJson, getJson, postForm, putJson } from './client';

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

export function listDocumentTypes(): Promise<DocumentTypesResponse> {
  return getJson<DocumentTypesResponse>('/api/documents/types');
}

export function listDocumentRecords(): Promise<DocumentRecord[]> {
  return getJson<DocumentRecord[]>('/api/documents/records');
}

/** From the screen a record is always confirmed. */
export function saveDocumentRecord(
  documentId: string,
  input: DocumentRecordInput,
): Promise<DocumentRecord> {
  return putJson<DocumentRecord>(`/api/documents/${encodeURIComponent(documentId)}/record`, input);
}

export function deleteDocumentRecord(documentId: string): Promise<{ deleted: boolean }> {
  return deleteJson<{ deleted: boolean }>(
    `/api/documents/${encodeURIComponent(documentId)}/record`,
  );
}

export function documentSetMissing(
  setId: string,
  period: string | null,
): Promise<DocumentSetMissingResponse> {
  const query = period ? `?period=${encodeURIComponent(period)}` : '';
  return getJson<DocumentSetMissingResponse>(
    `/api/documents/sets/${encodeURIComponent(setId)}/missing${query}`,
  );
}

export function documentsEnding(days = 90): Promise<DocumentsEndingResponse> {
  return getJson<DocumentsEndingResponse>(`/api/documents/ending?days=${days}`);
}
