import { useCallback, useEffect, useState } from 'react';
import type { Conversation, Message, ProviderStatus } from '@alter-ego/shared';
import {
  createConversation,
  listConversations,
  listMessages,
  sendMessage,
} from '../api/conversations';
import { fetchProviderStatus } from '../api/provider';
import { useSpokenReplies } from '../voice/useSpokenReplies';
import { VoiceDock } from '../voice/VoiceDock';

function providerChip(availability: string): string {
  if (availability === 'available') return 'success';
  if (availability === 'blocked') return 'warning';
  if (availability === 'unavailable') return 'danger';
  return 'neutral';
}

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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [sending, setSending] = useState(false);
  const spoken = useSpokenReplies();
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
      setLoadError(null);
      return list;
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
      return [];
    }
  }, []);

  const refreshMessages = useCallback(async (conversationId: string) => {
    try {
      setMessages(await listMessages(conversationId));
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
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
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  }

  /** Sends a message and returns the replies, joined, so voice can read them aloud. */
  async function submit(body: string, clearDraft: boolean): Promise<string> {
    if (!activeId || body.trim().length === 0 || sending) return '';
    setSending(true);
    setSendError(null);
    try {
      const sent = await sendMessage(activeId, body.trim());
      if (clearDraft) setDraft('');
      setMessages((prev) => [...prev, ...sent]);
      return sent
        .filter((m) => m.author !== 'owner')
        .map((m) => m.body)
        .join(' ');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : String(err));
      throw err;
    } finally {
      setSending(false);
    }
  }

  function onSend(e: React.FormEvent) {
    e.preventDefault();
    spoken.prepare();
    // Typed messages are read aloud too when "Read replies aloud" is on.
    void submit(draft, true)
      .then((reply) => spoken.speak(reply))
      .catch(() => undefined);
  }

  return (
    <section className="view">
      <div className="toolbar">
        <button type="button" className="btn" onClick={() => void onNewConversation()}>
          New conversation
        </button>
        {providerStatus && (
          <span className={`chip ${providerChip(providerStatus.availability)}`}>
            provider: {providerStatus.availability}
          </span>
        )}
      </div>

      {loadError && (
        <div className="error-block" role="alert">
          <h3>Conversation could not be loaded.</h3>
          <p>{loadError}</p>
        </div>
      )}

      <div className="chat-layout">
        <ul className="chat-threads">
          {conversations.map((conversation) => (
            <li key={conversation.id}>
              <button
                type="button"
                className={`btn ${conversation.id === activeId ? '' : 'quiet'}`}
                aria-current={conversation.id === activeId ? 'true' : undefined}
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
          {messages.length === 0 ? (
            <p className="empty">No messages yet.</p>
          ) : (
            <ul className="chat-messages">
              {messages.map((message) => (
                <li key={message.id} className={`chat-message ${message.author}`}>
                  <span className="chat-author">{message.author}</span>
                  <span>{message.body}</span>
                </li>
              ))}
            </ul>
          )}

          {sending && <p className="notice">Assistant is preparing a reply.</p>}

          <form className="chat-form" onSubmit={(e) => void onSend(e)}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onFocus={spoken.prepare}
              placeholder="Message (e.g. /help)"
              disabled={!activeId || sending}
              aria-label="Message"
            />
            <button
              type="submit"
              className="btn primary"
              disabled={!activeId || sending || draft.trim().length === 0}
            >
              {sending ? 'Sending…' : 'Send'}
            </button>
          </form>

          <VoiceDock
            disabled={!activeId || sending}
            spoken={spoken}
            onSend={(text) => submit(text, false)}
            onEdit={(text) =>
              setDraft((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text))
            }
          />

          {sendError && (
            <div className="error-block" role="alert">
              <h3>Message could not be sent. Draft preserved.</h3>
              <p>{sendError}</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
