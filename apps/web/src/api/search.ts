import type { SearchHit } from '@alter-ego/shared';
import { getJson } from './client';

export function searchDocuments(query: string): Promise<SearchHit[]> {
  return getJson<SearchHit[]>(`/api/search?q=${encodeURIComponent(query)}`);
}
