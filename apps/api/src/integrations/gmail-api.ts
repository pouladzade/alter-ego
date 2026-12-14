import type { MailSearchHit } from '@alter-ego/shared';
import type { HttpRequest, HttpTransport } from './transport';

/** A parsed Gmail message reduced to the fields the connector needs. */
export interface GmailMessage {
  id: string;
  threadId: string;
  rfc822MessageId: string | null;
  subject: string;
  from: string;
  to: string | null;
  date: string | null;
  body: string;
}

/**
 * High-level Gmail operations used by the connector. The real implementation
 * wraps the Gmail REST API; tests inject a fake so no live account is ever
 * touched.
 */
export interface GmailApiClient {
  /**
   * Lists search hits with subject/sender/date metadata so the owner can
   * recognize and select a message without copying raw message ids. The real
   * client fetches metadata per listed id (bounded by `maxResults`).
   */
  listMessages(query: string, maxResults?: number): Promise<MailSearchHit[]>;
  /** Fetches and parses a single message. */
  getMessage(id: string): Promise<GmailMessage>;
  /** The authenticated user's email address. */
  getProfile(): Promise<{ email: string }>;
  /** Sends a raw MIME message (optionally threading it). */
  send(rawMime: string, threadId: string | null): Promise<{ id: string; threadId: string }>;
  /** Searches Sent by RFC822 Message-ID (reconciliation). */
  searchSent(rfc822MessageId: string): Promise<{ id: string } | null>;
}

const GMAIL_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

/**
 * Thrown when a send's outcome cannot be determined (network timeout, 5xx).
 * The connector marks such outcomes `OutcomeUnknown` and never auto-retries.
 */
export class MailSendUnknownError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailSendUnknownError';
  }
}

/** Real Gmail client over the injectable transport + an access-token supplier. */
export class HttpGmailApiClient implements GmailApiClient {
  constructor(
    private readonly transport: HttpTransport,
    private readonly tokenProvider: () => Promise<string>,
  ) {}

  async listMessages(query: string, maxResults = 20): Promise<MailSearchHit[]> {
    const url = `${GMAIL_BASE}/messages?q=${encodeURIComponent(query)}&maxResults=${maxResults}`;
    const data = await this.getJsonRead<{
      messages?: Array<{ id?: string; threadId?: string }>;
    }>(url);
    // The list endpoint returns ids only; fetch bounded per-message metadata so
    // the owner can recognize messages by subject/sender before selecting one
    // to import (never the whole mailbox).
    const hits: MailSearchHit[] = [];
    for (const listed of data.messages ?? []) {
      if (!listed.id || !listed.threadId) {
        continue;
      }
      const hit = await this.getMessageMetadata(listed.id, listed.threadId);
      hits.push(hit);
    }
    return hits;
  }

  /** Fetches Subject/From/Date metadata for one listed message id. */
  private async getMessageMetadata(id: string, threadId: string): Promise<MailSearchHit> {
    const headers = ['Subject', 'From', 'Date']
      .map((name) => `metadataHeaders=${encodeURIComponent(name)}`)
      .join('&');
    const url = `${GMAIL_BASE}/messages/${encodeURIComponent(id)}?format=metadata&${headers}`;
    const data = await this.getJsonRead<{ payload?: GmailPart }>(url);
    const rawHeaders = data.payload?.headers ?? [];
    const header = (name: string): string | null =>
      rawHeaders.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? null;
    return {
      id,
      threadId,
      subject: header('Subject') ?? '(no subject)',
      from: header('From') ?? '',
      date: header('Date'),
    };
  }

  async getMessage(id: string): Promise<GmailMessage> {
    const url = `${GMAIL_BASE}/messages/${encodeURIComponent(id)}?format=full`;
    const data = await this.getJsonRead<GmailFullMessage>(url);
    return parseGmailMessage(data);
  }

  async getProfile(): Promise<{ email: string }> {
    const data = await this.getJsonRead<{ emailAddress?: string }>(`${GMAIL_BASE}/profile`);
    if (!data.emailAddress) {
      throw new Error('gmail profile missing emailAddress');
    }
    return { email: data.emailAddress };
  }

  async send(rawMime: string, threadId: string | null): Promise<{ id: string; threadId: string }> {
    const payload: { raw: string; threadId?: string } = {
      raw: Buffer.from(rawMime, 'utf8').toString('base64url'),
    };
    if (threadId) {
      payload.threadId = threadId;
    }
    try {
      const data = await this.getJson<{ id?: string; threadId?: string }>(
        `${GMAIL_BASE}/messages/send`,
        { method: 'POST', body: JSON.stringify(payload) },
      );
      if (!data.id) {
        throw new Error('gmail send returned no message id');
      }
      return { id: data.id, threadId: data.threadId ?? '' };
    } catch (err) {
      if (err instanceof MailSendUnknownError) {
        throw err;
      }
      const status = err instanceof GmailApiError ? err.status : null;
      // Network failures and server errors leave the outcome unknown.
      if (status === null || status >= 500) {
        throw new MailSendUnknownError(err instanceof Error ? err.message : String(err));
      }
      throw err;
    }
  }

  async searchSent(rfc822MessageId: string): Promise<{ id: string } | null> {
    // Restrict the search to Sent (`in:sent`) so an *incoming* message that
    // happens to carry the same rfc822msgid (e.g. a bounce, a forward, or a
    // copy the owner received) cannot be mistaken for the sent copy and falsely
    // confirm a send.
    const url = `${GMAIL_BASE}/messages?q=${encodeURIComponent(
      `in:sent rfc822msgid:${rfc822MessageId}`,
    )}`;
    const data = await this.getJsonRead<{
      resultSizeEstimate?: number;
      messages?: Array<{ id?: string }>;
    }>(url);
    const first = data.messages?.[0];
    if (!((data.resultSizeEstimate ?? 0) > 0 && first?.id)) {
      return null;
    }
    // Defense in depth: verify the matched message actually carries the SENT
    // label before treating it as confirmation of a successful send.
    const labels = await this.getJsonRead<{ labelIds?: string[] }>(
      `${GMAIL_BASE}/messages/${encodeURIComponent(first.id)}?format=minimal`,
    );
    if (!labels.labelIds?.includes('SENT')) {
      return null;
    }
    return { id: first.id };
  }

  /**
   * Bounded retry with backoff for side-effect-free reads (list/get/search).
   * Definite client errors (4xx) are never retried; sends are handled
   * separately and are never auto-retried.
   */
  private async getJsonRead<T>(url: string): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= HttpGmailApiClient.MAX_READ_RETRIES; attempt++) {
      try {
        return await this.getJson<T>(url);
      } catch (err) {
        lastError = err;
        if (err instanceof GmailApiError && err.status >= 400 && err.status < 500) {
          throw err;
        }
        if (attempt < HttpGmailApiClient.MAX_READ_RETRIES) {
          await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** attempt));
        }
      }
    }
    throw lastError;
  }

  private static readonly MAX_READ_RETRIES = 3;

  private async getJson<T>(url: string, init?: { method?: string; body?: string }): Promise<T> {
    const accessToken = await this.tokenProvider();
    const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
    const request: HttpRequest = { method: init?.method === 'POST' ? 'POST' : 'GET', url, headers };
    if (init?.body !== undefined) {
      request.body = init.body;
      headers['Content-Type'] = 'application/json';
    }
    const res = await this.transport.request(request);
    if (res.status < 200 || res.status >= 300) {
      throw new GmailApiError(`gmail api returned ${res.status}`, res.status);
    }
    return JSON.parse(res.body) as T;
  }
}

/** A definite Gmail API error carrying the HTTP status (for outcome classification). */
export class GmailApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'GmailApiError';
  }
}

interface GmailFullMessage {
  id?: string;
  threadId?: string;
  payload?: GmailPart;
  internalDate?: string;
}

interface GmailPart {
  headers?: Array<{ name?: string; value?: string }>;
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
}

/** Reduces a Gmail full message to the connector's typed fields. */
export function parseGmailMessage(msg: GmailFullMessage): GmailMessage {
  const headers = msg.payload?.headers ?? [];
  const header = (name: string): string | null => {
    const found = headers.find((h) => h.name?.toLowerCase() === name.toLowerCase());
    return found?.value ?? null;
  };
  return {
    id: msg.id ?? '',
    threadId: msg.threadId ?? '',
    rfc822MessageId: header('Message-ID'),
    subject: header('Subject') ?? '',
    from: header('From') ?? '',
    to: header('To'),
    date: header('Date'),
    body: extractText(msg.payload).trim(),
  };
}

/** Recursively extracts the first text/plain (or text/html) part body. */
function extractText(part: GmailPart | undefined): string {
  if (!part) {
    return '';
  }
  if (part.parts && part.parts.length > 0) {
    const textPart =
      part.parts.find((p) => p.mimeType === 'text/plain') ??
      part.parts.find((p) => p.mimeType === 'text/html') ??
      part.parts[0];
    return extractText(textPart);
  }
  if (part.body?.data) {
    return Buffer.from(part.body.data, 'base64url').toString('utf8');
  }
  return '';
}
