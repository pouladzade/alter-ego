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
 * rejects whitespace and quotes that could smuggle additional header text, and
 * requires the angle brackets (when present) to form a single balanced pair.
 */
export function isWellFormedMessageId(value: string): boolean {
  if (/[\r\n\0]/.test(value)) {
    return false;
  }
  // A Message-ID may be `<id-left@id-right>` or the bare `id-left@id-right`.
  const opens = (value.match(/</g) ?? []).length;
  const closes = (value.match(/>/g) ?? []).length;
  if (opens !== closes || opens > 1) {
    return false;
  }
  if (opens === 1 && !(value.startsWith('<') && value.endsWith('>'))) {
    return false;
  }
  const bare = value.replace(/^<|>$/g, '');
  return bare.length > 0 && !/[\s<>()[\]\\,":]/.test(bare) && bare.includes('@');
}

/* -------------------------------------------------------------------------- */
/* Address (mailbox) validation                                               */
/* -------------------------------------------------------------------------- */

// A dot-atom local part or domain label. A leading/trailing hyphen in a domain
// label is rejected below (RFC 5321 hostname form).
const DOT_ATOM_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
// A domain label must not start or end with a hyphen (RFC 5321 hostname form).
const DOMAIN_LABEL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;

/** True when `addr` is a single RFC 5321 `Mailbox` (local-part `@` domain). */
function isAddrSpec(addr: string): boolean {
  const at = addr.indexOf('@');
  if (at <= 0 || at !== addr.lastIndexOf('@')) {
    return false; // requires exactly one `@`
  }
  const local = addr.slice(0, at);
  const domain = addr.slice(at + 1);
  if (local.length === 0 || domain.length === 0) {
    return false;
  }
  if (!DOT_ATOM_RE.test(local)) {
    return false;
  }
  // A quoted local part is unusual in Gmail's From/To; accept only dot-atom to
  // stay conservative (a quoted string can smuggle a comma that splits the
  // address list).
  const labels = domain.split('.');
  if (labels.some((label) => label.length === 0 || !DOMAIN_LABEL_RE.test(label))) {
    return false;
  }
  return true;
}

/**
 * Parses a single RFC 5322 `mailbox` value (`Name <addr@dom>` or bare
 * `addr@dom`) and returns the bare address, or `null` when the value is not
 * exactly one valid mailbox. This is the gate an imported `From` header must
 * pass before it can become a reply recipient, so a header carrying multiple
 * or malformed addresses is rejected instead of dispatching to an unintended
 * recipient.
 */
/**
 * Validates an optional display name. A quoted string may contain commas (e.g.
 * `"Doe, Jane"`); an unquoted phrase must not, because a comma there implies a
 * second address. An unquoted display name must also not contain `@`, quotes,
 * or angle brackets, which would let an attacker smuggle a second mailbox (or
 * an address-looking string) into what is supposed to be a single recipient.
 */
function isValidDisplayName(display: string): boolean {
  if (display.startsWith('"')) {
    if (display.length < 2 || !display.endsWith('"')) {
      return false;
    }
    const inner = display.slice(1, -1);
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      if (ch === '\\') {
        i += 1; // skip the escaped character
        continue;
      }
      if (ch === '"') {
        return false; // unescaped quote inside a quoted string
      }
    }
    return true;
  }
  return !/[<@>",:]/.test(display);
}

export function parseSingleMailbox(value: string): string | null {
  if (/[\r\n\0]/.test(value)) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const lt = trimmed.indexOf('<');
  if (lt === -1) {
    // Bare address: no angle brackets, so no display name and no address list.
    return isAddrSpec(trimmed) ? trimmed : null;
  }
  if (lt !== trimmed.lastIndexOf('<')) {
    return null; // more than one `<`
  }
  const gt = trimmed.lastIndexOf('>');
  if (gt === -1 || gt < lt || gt !== trimmed.length - 1) {
    return null; // unbalanced or trailing text after the closing bracket
  }
  const display = trimmed.slice(0, lt).trim();
  if (!isValidDisplayName(display)) {
    return null;
  }
  const addr = trimmed.slice(lt + 1, gt);
  // A comma or angle bracket inside the addr-spec implies an address list
  // rather than a single mailbox.
  if (addr.includes(',') || addr.includes('<') || addr.includes('>')) {
    return null;
  }
  return isAddrSpec(addr) ? addr : null;
}

/**
 * Rejects any value that could inject a header (CR, LF, NUL) *and* enforces
 * that the value is exactly one valid mailbox address. Handles display names
 * (`"Name" <addr@dom>` or `Name <addr@dom>`); a list of addresses or a
 * malformed mailbox is rejected so it cannot become an unintended recipient.
 * Returns the bare address.
 */
export function assertSafeMailbox(value: string, name: string): string {
  assertSafeHeaderValue(value, name);
  const addr = parseSingleMailbox(value);
  if (addr === null) {
    throw new Error(`invalid ${name}: expected exactly one mailbox address`);
  }
  return addr;
}

/** Encodes a raw RFC 5322 header value, rejecting CR/LF injection. */
export function sanitizeHeaderValue(value: string): string {
  assertSafeHeaderValue(value, 'header value');
  return value.trim();
}

const RFC2047_PREFIX = '=?UTF-8?B?';
const RFC2047_SUFFIX = '?=';
// RFC 2047 caps an encoded-word at 75 characters total. Chunking the UTF-8
// bytes into 45-byte groups yields 60 base64 chars per word, i.e. a 72-char
// encoded-word (10 + 60 + 2), leaving room while keeping each word a multiple
// of 3 bytes so it decodes independently.
const RFC2047_CHUNK_BYTES = 45;

/**
 * Encodes a Subject header value. ASCII subjects pass through unchanged
 * (after CR/LF stripping); non-ASCII subjects are RFC 2047 encoded so UTF-8
 * survives transport without leaking raw bytes or injecting a header line.
 * Long subjects are split into folded encoded-words, each <= 75 characters and
 * each independently base64-decodable, per RFC 2047 section 2.
 */
export function encodeSubject(subject: string): string {
  assertSafeHeaderValue(subject, 'Subject');
  const trimmed = subject.trim();
  // ASCII-only subjects (and the common `Re:` prefix) stay human-readable.
  if (/^[\x20-\x7e]*$/.test(trimmed)) {
    return trimmed;
  }
  const bytes = Buffer.from(trimmed, 'utf8');
  const words: string[] = [];
  for (let i = 0; i < bytes.length; i += RFC2047_CHUNK_BYTES) {
    const chunk = bytes.subarray(i, i + RFC2047_CHUNK_BYTES).toString('base64');
    words.push(`${RFC2047_PREFIX}${chunk}${RFC2047_SUFFIX}`);
  }
  // Fold long subjects with CRLF+SPACE between encoded-words (RFC 2047 6.2).
  return words.join('\r\n ');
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
