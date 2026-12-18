import type { NewsView } from '@alter-ego/shared';
import { getJson, postJson } from './client';

export function fetchNews(): Promise<NewsView> {
  return getJson<NewsView>('/api/news');
}

export function dismissNews(id: string): Promise<{ dismissed: boolean }> {
  return postJson<{ dismissed: boolean }>(`/api/news/${encodeURIComponent(id)}/dismiss`, {});
}

export function dismissAllNews(ids: readonly string[]): Promise<{ dismissed: true }> {
  return postJson<{ dismissed: true }>('/api/news/dismiss-all', { ids });
}
