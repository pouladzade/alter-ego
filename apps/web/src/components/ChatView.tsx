import { useCallback, useEffect, useState } from 'react';
import type { Conversation, Message, ProviderStatus } from '@alter-ego/shared';
import {
  createConversation,
  listConversations,
  listMessages,
  sendMessage,
} from '../api/conversations';
import { fetchProviderStatus } from '../api/provider';

/**
 * Chat entry point. Owner messages are persisted; replies come only from
 * explicitly named local commands (/help, /status) or a truthful
 * "provider unavailable" system message — never a fabricated agent reply.
 */
export function ChatView() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);

  const refreshProvider = useCallback(async () => {
    try {
      setProviderStatus(await fetchProviderStatus());
    } catch {
      setProviderStatus(null);
    }
  }, []);

  useEffect(() => {
    void refreshProvider();
  }, [refreshProvider]);

  const refreshConversations = useCallback(async () => {
    try {
      const list = await listConversations();
      setConversations(list);
      setError(null);
      return list;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return [];
    }
  }, []);

  const refreshMessages = useCallback(async (conversationId: string) => {
    try {
      setMessages(await listMessages(conversationId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const list = await refreshConversations();
      if (list.length > 0 && list[0]) {
        setActiveId(list[0].id);
        void refreshMessages(list[0].id);
      }
    })();
  }, [refreshConversations, refreshMessages]);

  async function onNewConversation() {
    try {
      const conversation = await createConversation({ title: 'New conversation' });
      setActiveId(conversation.id);
      setMessages([]);
      await refreshConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onSend(e: React.FormEvent) {
    e.preventDefault();
    if (!activeId || draft.trim().length === 0) return;
    try {
      const sent = await sendMessage(activeId, draft.trim());
      setDraft('');
      setMessages((prev) => [...prev, ...sent]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section>
      <div className="actions" style={{ marginBottom: '0.75rem' }}>
        <button type="button" onClick={() => void onNewConversation()}>
          New conversation
        </button>
        {providerStatus && (
          <span className={`review-state ${providerStatus.availability}`}>
            provider: {providerStatus.availability}
          </span>
        )}
      </div>
      {error && <p className="error">{error}</p>}

      <div className="chat-layout">
        <ul className="chat-threads">
          {conversations.map((conversation) => (
            <li key={conversation.id}>
              <button
                type="button"
                className={conversation.id === activeId ? 'nav-item active' : 'nav-item'}
                onClick={() => {
                  setActiveId(conversation.id);
                  void refreshMessages(conversation.id);
                }}
              >
                {conversation.title}
              </button>
            </li>
          ))}
        </ul>

        <div className="chat-pane">
          <ul className="chat-messages">
            {messages.map((message) => (
              <li key={message.id} className={`chat-message ${message.author}`}>
                <span className="chat-author">{message.author}</span>
                <span>{message.body}</span>
              </li>
            ))}
            {messages.length === 0 && (
              <li className="muted">
                No messages yet. Try <code>/help</code> for available local commands.
              </li>
            )}
          </ul>
          <form className="chat-form" onSubmit={(e) => void onSend(e)}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Message (e.g. /help)"
              disabled={!activeId}
            />
            <button type="submit" disabled={!activeId || draft.trim().length === 0}>
              Send
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
