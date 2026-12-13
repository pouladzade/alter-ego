import type { Conversation, Message } from '@alter-ego/shared';
import { getJson, postJson } from './client';

export function listConversations(): Promise<Conversation[]> {
  return getJson<Conversation[]>('/api/conversations');
}

export function createConversation(input: {
  caseId?: string | null;
  title?: string;
}): Promise<Conversation> {
  return postJson<Conversation>('/api/conversations', input);
}

export function listMessages(conversationId: string): Promise<Message[]> {
  return getJson<Message[]>(`/api/conversations/${conversationId}/messages`);
}

export function sendMessage(conversationId: string, body: string): Promise<Message[]> {
  return postJson<Message[]>(`/api/conversations/${conversationId}/messages`, {
    conversationId,
    body,
  });
}
