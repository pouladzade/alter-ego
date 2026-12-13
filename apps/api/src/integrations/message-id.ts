/** The non-routable domain used for the stable RFC Message-ID. */
const MESSAGE_ID_DOMAIN = 'alter-ego.local';

/** Formats an application-generated id as a stable RFC 5322 Message-ID. */
export function makeMessageId(id: string): string {
  return `<${id}@${MESSAGE_ID_DOMAIN}>`;
}

/** Extracts the bare message id (without angle brackets) from a Message-ID. */
export function bareMessageId(messageId: string): string {
  return messageId.replace(/^<|>$/g, '');
}

/**
 * Rejects any value that could inject a header: CR, LF, or the `\0` byte. Used
 * for From, To, Message-ID, In-Reply-To, and References before they are folded
 * into the MIME message, so an untrusted imported sender or message id cannot
 * append extra headers or split the message.
 */
export function assertSafeHeaderValue(value: string, name: string): void {
  if (/[\r\n\0]/.test(value)) {
    throw new Error(`invalid ${name}: contains a line break or null byte`);
  }
}

/**
 * A conservative RFC 5322 `msg-id` check for Message-ID / In-Reply-To /
 * References values: optional angle brackets wrapping at least one atom. It
 * rejects whitespace and quotes that could smuggle additional header text.
 */
export function isWellFormedMessageId(value: string): boolean {
  const bare = value.replace(/^<|>$/g, '');
  return bare.length > 0 && !/[\s<>()[\]\\,":]/.test(bare) && bare.includes('@');
}

/** Encodes a raw RFC 5322 header value, rejecting CR/LF injection. */
export function sanitizeHeaderValue(value: string): string {
  assertSafeHeaderValue(value, 'header value');
  return value.trim();
}

/**
 * Encodes a Subject header value. ASCII subjects pass through unchanged
 * (after CR/LF stripping); non-ASCII subjects are RFC 2047 encoded so UTF-8
 * survives transport without leaking raw bytes or injecting a header line.
 */
export function encodeSubject(subject: string): string {
  assertSafeHeaderValue(subject, 'Subject');
  const trimmed = subject.trim();
  // ASCII-only subjects (and the common `Re:` prefix) stay human-readable.
  if (/^[\x20-\x7e]*$/.test(trimmed)) {
    return trimmed;
  }
  return `=?UTF-8?B?${Buffer.from(trimmed, 'utf8').toString('base64')}?=`;
}

/**
 * Builds a complete RFC 5322 `text/plain` message. The body is base64-encoded
 * so unicode content survives transport without relying on 8BITMIME. Header
 * values are validated against CR/LF injection, the Subject is RFC 2047
 * encoded, and threading is expressed through `In-Reply-To`/`References` — the
 * untrusted `X-Thread-Id` header is intentionally never emitted; Gmail thread
 * binding is done via the API `threadId` parameter instead. This is the exact
 * message Gmail `send` will deliver, so its bytes are what the approved
 * snapshot pins (via the canonical draft payload).
 */
export function buildTextMime(input: {
  from: string;
  to: string;
  subject: string;
  body: string;
  messageId: string;
  inReplyTo?: string;
  date?: string;
}): string {
  const headers: string[] = [];
  headers.push(`From: ${sanitizeHeaderValue(input.from)}`);
  headers.push(`To: ${sanitizeHeaderValue(input.to)}`);
  headers.push(`Subject: ${encodeSubject(input.subject)}`);
  headers.push(`Message-ID: ${sanitizeHeaderValue(input.messageId)}`);
  if (input.inReplyTo) {
    headers.push(`In-Reply-To: ${sanitizeHeaderValue(input.inReplyTo)}`);
    headers.push(`References: ${sanitizeHeaderValue(input.inReplyTo)}`);
  }
  headers.push('MIME-Version: 1.0');
  headers.push('Content-Type: text/plain; charset="UTF-8"');
  headers.push('Content-Transfer-Encoding: base64');
  headers.push(`Date: ${input.date ?? new Date().toUTCString()}`);

  const body = Buffer.from(input.body, 'utf8').toString('base64');
  // Fold the base64 body into 76-character lines per RFC 5322.
  const folded = body.replace(/(.{76})/g, '$1\r\n');
  return `${headers.join('\r\n')}\r\n\r\n${folded}\r\n`;
}
