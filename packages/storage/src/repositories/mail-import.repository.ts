import type { MailImport, MailImportSource } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface MailImportRow {
  id: string;
  connection_id: string;
  gmail_message_id: string;
  gmail_thread_id: string;
  rfc822_message_id: string | null;
  subject: string;
  from_address: string;
  to_address: string | null;
  date: string | null;
  body: string;
  body_sha256: string;
  source: MailImportSource;
  provenance: string;
  grant_id: string;
  imported_at: string;
}

function toImport(row: MailImportRow): MailImport {
  return {
    id: row.id,
    connectionId: row.connection_id,
    gmailMessageId: row.gmail_message_id,
    gmailThreadId: row.gmail_thread_id,
    rfc822MessageId: row.rfc822_message_id,
    subject: row.subject,
    fromAddress: row.from_address,
    toAddress: row.to_address,
    date: row.date,
    body: row.body,
    bodySha256: row.body_sha256,
    source: row.source,
    provenance: row.provenance,
    grantId: row.grant_id,
    importedAt: row.imported_at,
  };
}

/**
 * Owner-selected threads/messages imported from Gmail with provenance (the
 * Gmail ids) and a link to the read grant that authorized the import. Bodies
 * are sanitized before storage.
 */
export class MailImportRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(input: {
    connectionId: string;
    gmailMessageId: string;
    gmailThreadId: string;
    rfc822MessageId: string | null;
    subject: string;
    fromAddress: string;
    toAddress: string | null;
    date: string | null;
    body: string;
    bodySha256: string;
    source: MailImportSource;
    provenance: string;
    grantId: string;
  }): MailImport {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO mail_import (
           id, connection_id, gmail_message_id, gmail_thread_id, rfc822_message_id,
           subject, from_address, to_address, date, body, body_sha256, source,
           provenance, grant_id, imported_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.connectionId,
        input.gmailMessageId,
        input.gmailThreadId,
        input.rfc822MessageId,
        input.subject,
        input.fromAddress,
        input.toAddress,
        input.date,
        input.body,
        input.bodySha256,
        input.source,
        input.provenance,
        input.grantId,
        now,
      );
    const created = this.getById(id);
    if (!created) {
      throw new Error('failed to create mail import');
    }
    return created;
  }

  getById(id: string): MailImport | null {
    const row = this.db.prepare('SELECT * FROM mail_import WHERE id = ?').get(id) as
      MailImportRow | undefined;
    return row ? toImport(row) : null;
  }

  getByGmailMessageId(connectionId: string, gmailMessageId: string): MailImport | null {
    const row = this.db
      .prepare('SELECT * FROM mail_import WHERE connection_id = ? AND gmail_message_id = ?')
      .get(connectionId, gmailMessageId) as MailImportRow | undefined;
    return row ? toImport(row) : null;
  }

  list(): MailImport[] {
    const rows = this.db
      .prepare('SELECT * FROM mail_import ORDER BY imported_at')
      .all() as MailImportRow[];
    return rows.map(toImport);
  }

  listByConnection(connectionId: string): MailImport[] {
    const rows = this.db
      .prepare('SELECT * FROM mail_import WHERE connection_id = ? ORDER BY imported_at')
      .all(connectionId) as MailImportRow[];
    return rows.map(toImport);
  }
}
