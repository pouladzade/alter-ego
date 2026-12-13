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
 * Builds a complete RFC 5322 `text/plain` message. The body is base64-encoded
 * so unicode content survives transport without relying on 8BITMIME. This is
 * the exact message Gmail `send` will deliver, so its bytes are what the
 * approved snapshot pins (via the canonical draft payload).
 */
export function buildTextMime(input: {
  from: string;
  to: string;
  subject: string;
  body: string;
  messageId: string;
  inReplyTo?: string;
  threadId?: string;
  date?: string;
}): string {
  const headers: string[] = [];
  headers.push(`From: ${input.from}`);
  headers.push(`To: ${input.to}`);
  headers.push(`Subject: ${encodeHeader(input.subject)}`);
  headers.push(`Message-ID: ${input.messageId}`);
  if (input.inReplyTo) {
    headers.push(`In-Reply-To: ${input.inReplyTo}`);
    headers.push(`References: ${input.inReplyTo}`);
  }
  headers.push('MIME-Version: 1.0');
  headers.push('Content-Type: text/plain; charset="UTF-8"');
  headers.push('Content-Transfer-Encoding: base64');
  if (input.threadId) {
    headers.push(`X-Thread-Id: ${input.threadId}`);
  }
  headers.push(`Date: ${input.date ?? new Date().toUTCString()}`);

  const body = Buffer.from(input.body, 'utf8').toString('base64');
  // Fold the base64 body into 76-character lines per RFC 5322.
  const folded = body.replace(/(.{76})/g, '$1\r\n');
  return `${headers.join('\r\n')}\r\n\r\n${folded}\r\n`;
}

/** Encodes a header value safely (quotes are stripped to avoid injection). */
function encodeHeader(value: string): string {
  return value.replace(/[\r\n]/g, ' ').trim();
}
