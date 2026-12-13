import type { MailDispatch, MailDispatchStatus } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface MailDispatchRow {
  id: string;
  action_id: string;
  connection_id: string;
  rfc822_message_id: string;
  gmail_thread_id: string | null;
  in_reply_to: string | null;
  to_address: string;
  subject: string;
  sent_message_id: string | null;
  status: MailDispatchStatus;
  error: string | null;
  created_at: string;
  updated_at: string;
}

function toDispatch(row: MailDispatchRow): MailDispatch {
  return {
    id: row.id,
    actionId: row.action_id,
    connectionId: row.connection_id,
    rfc822MessageId: row.rfc822_message_id,
    gmailThreadId: row.gmail_thread_id,
    inReplyTo: row.in_reply_to,
    toAddress: row.to_address,
    subject: row.subject,
    sentMessageId: row.sent_message_id,
    status: row.status,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * The Gmail send attempt ledger. The stable RFC Message-ID is recorded with the
 * first `create` call (before any API call); a retry of the same action reuses
 * the same Message-ID, so reconciliation by `rfc822msgid` is exact.
 */
export class MailDispatchRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(input: {
    actionId: string;
    connectionId: string;
    rfc822MessageId: string;
    gmailThreadId: string | null;
    inReplyTo: string | null;
    toAddress: string;
    subject: string;
  }): MailDispatch {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO mail_dispatch (
           id, action_id, connection_id, rfc822_message_id, gmail_thread_id,
           in_reply_to, to_address, subject, status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'attempting', ?, ?)`,
      )
      .run(
        id,
        input.actionId,
        input.connectionId,
        input.rfc822MessageId,
        input.gmailThreadId,
        input.inReplyTo,
        input.toAddress,
        input.subject,
        now,
        now,
      );
    const created = this.getById(id);
    if (!created) {
      throw new Error('failed to create mail dispatch');
    }
    return created;
  }

  getById(id: string): MailDispatch | null {
    const row = this.db.prepare('SELECT * FROM mail_dispatch WHERE id = ?').get(id) as
      MailDispatchRow | undefined;
    return row ? toDispatch(row) : null;
  }

  getByActionId(actionId: string): MailDispatch | null {
    const row = this.db
      .prepare('SELECT * FROM mail_dispatch WHERE action_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(actionId) as MailDispatchRow | undefined;
    return row ? toDispatch(row) : null;
  }

  list(): MailDispatch[] {
    const rows = this.db
      .prepare('SELECT * FROM mail_dispatch ORDER BY created_at')
      .all() as MailDispatchRow[];
    return rows.map(toDispatch);
  }

  private setStatus(
    id: string,
    status: MailDispatchStatus,
    patch: Partial<MailDispatchRow>,
  ): MailDispatch | null {
    this.db
      .prepare('UPDATE mail_dispatch SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, new Date().toISOString(), id);
    if (patch.sent_message_id !== undefined) {
      this.db
        .prepare('UPDATE mail_dispatch SET sent_message_id = ? WHERE id = ?')
        .run(patch.sent_message_id, id);
    }
    if (patch.error !== undefined) {
      this.db.prepare('UPDATE mail_dispatch SET error = ? WHERE id = ?').run(patch.error, id);
    }
    return this.getById(id);
  }

  markSent(id: string, sentMessageId: string): MailDispatch | null {
    return this.setStatus(id, 'sent', { sent_message_id: sentMessageId });
  }

  markFailed(id: string, error: string | null): MailDispatch | null {
    return this.setStatus(id, 'failed', { error });
  }

  markUnknown(id: string, error: string | null): MailDispatch | null {
    return this.setStatus(id, 'unknown', { error });
  }
}
