import type { Author, Conversation, Message, Question, QuestionState } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface ConversationRow {
  id: string;
  case_id: string | null;
  title: string;
  created_at: string;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  author: Author;
  body: string;
  run_id: string | null;
  created_at: string;
}

interface QuestionRow {
  id: string;
  case_id: string;
  run_id: string | null;
  state: QuestionState;
  prompt: string;
  answer: string | null;
  created_at: string;
  answered_at: string | null;
}

/**
 * Chat threads and the owner/coordinator/system messages they hold. Owner
 * messages are persisted here; a coordinator reply is only ever produced by an
 * explicitly named local command (never fabricated).
 */
export class ConversationRepository {
  constructor(private readonly db: DatabaseConnection) {}

  createConversation(input: { caseId: string | null; title: string | null }): Conversation {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare('INSERT INTO conversation (id, case_id, title, created_at) VALUES (?, ?, ?, ?)')
      .run(id, input.caseId, input.title ?? 'Conversation', now);
    const created = this.getConversation(id);
    if (!created) {
      throw new Error('failed to create conversation');
    }
    return created;
  }

  getConversation(id: string): Conversation | null {
    const row = this.db.prepare('SELECT * FROM conversation WHERE id = ?').get(id) as
      ConversationRow | undefined;
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      caseId: row.case_id,
      title: row.title,
      createdAt: row.created_at,
    };
  }

  listConversations(): Conversation[] {
    const rows = this.db
      .prepare('SELECT * FROM conversation ORDER BY created_at')
      .all() as ConversationRow[];
    return rows.map((row) => ({
      id: row.id,
      caseId: row.case_id,
      title: row.title,
      createdAt: row.created_at,
    }));
  }

  addMessage(input: {
    conversationId: string;
    author: Author;
    body: string;
    runId: string | null;
  }): Message {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO message (id, conversation_id, author, body, run_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.conversationId, input.author, input.body, input.runId, now);
    const created = this.getMessage(id);
    if (!created) {
      throw new Error('failed to add message');
    }
    return created;
  }

  getMessage(id: string): Message | null {
    const row = this.db.prepare('SELECT * FROM message WHERE id = ?').get(id) as
      MessageRow | undefined;
    return row ? this.toMessage(row) : null;
  }

  listMessages(conversationId: string): Message[] {
    const rows = this.db
      .prepare('SELECT * FROM message WHERE conversation_id = ? ORDER BY created_at')
      .all(conversationId) as MessageRow[];
    return rows.map((row) => this.toMessage(row));
  }

  private toMessage(row: MessageRow): Message {
    return {
      id: row.id,
      conversationId: row.conversation_id,
      author: row.author,
      body: row.body,
      runId: row.run_id,
      createdAt: row.created_at,
    };
  }

  createQuestion(input: { caseId: string; runId: string | null; prompt: string }): Question {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO question (id, case_id, run_id, state, prompt, created_at)
         VALUES (?, ?, ?, 'open', ?, ?)`,
      )
      .run(id, input.caseId, input.runId, input.prompt, now);
    const created = this.getQuestion(id);
    if (!created) {
      throw new Error('failed to create question');
    }
    return created;
  }

  getQuestion(id: string): Question | null {
    const row = this.db.prepare('SELECT * FROM question WHERE id = ?').get(id) as
      QuestionRow | undefined;
    return row ? this.toQuestion(row) : null;
  }

  listQuestions(caseId?: string): Question[] {
    const rows = (
      caseId
        ? this.db
            .prepare('SELECT * FROM question WHERE case_id = ? ORDER BY created_at')
            .all(caseId)
        : this.db.prepare('SELECT * FROM question ORDER BY created_at').all()
    ) as QuestionRow[];
    return rows.map((row) => this.toQuestion(row));
  }

  answerQuestion(id: string, answer: string): Question | null {
    const existing = this.getQuestion(id);
    if (!existing || existing.state !== 'open') {
      return null;
    }
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE question SET state = 'answered', answer = ?, answered_at = ? WHERE id = ?")
      .run(answer, now, id);
    return this.getQuestion(id);
  }

  private toQuestion(row: QuestionRow): Question {
    return {
      id: row.id,
      caseId: row.case_id,
      runId: row.run_id,
      state: row.state,
      prompt: row.prompt,
      answer: row.answer,
      createdAt: row.created_at,
      answeredAt: row.answered_at,
    };
  }
}
