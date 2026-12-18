/**
 * A saved login is filled in only on its own site, and the model never sees it.
 * Specification: tasks/22-fill-secrets-on-their-own-site.md.
 *
 * The value never passes through the gate: the session gives the browser tool a
 * secrets file, and the gate only turns a placeholder into the key of the value
 * there. The tool types the value and writes `<secret>KEY</secret>` wherever it
 * would show it. The masker hides what is left, as a second line of defence.
 */

export type SecretPart = 'secret' | 'username';

export interface Placeholder {
  name: string;
  part: SecretPart;
}

/** A saved login the agent may name: readable while the vault is locked. */
export interface LoginName {
  name: string;
  site: string;
}

/** Writes the audit row and the line in the task's timeline. Never given the value. */
export type RecordFill = (fill: {
  name: string;
  host: string;
  allowed: boolean;
  reason: string;
}) => void;

/**
 * One part of a saved login of this task, as the runner hands it to the session:
 * the value, or why it cannot be filled. Only the session factory sees `value`;
 * it puts it in the browser tool's secrets file and gives the gate a key instead.
 */
export interface SessionLogin {
  name: string;
  site: string;
  part: SecretPart;
  value: string | null;
  problem: string | null;
}

/** The same part as the gate knows it: the key the browser tool types the value for. */
export interface GateLogin {
  name: string;
  site: string;
  part: SecretPart;
  key: string | null;
  problem: string | null;
}

/** Values shorter than this cannot be hidden safely: they turn up in ordinary text. */
export const MIN_SECRET_LENGTH = 6;
export const MIN_USERNAME_LENGTH = 3;

export const LOCKED_REASON =
  'The vault is locked. Your Master opens it under Settings, Passwords and secrets.';
export const SHORT_REASON = 'This value is too short to hide; your Master types it.';

/** Why a value cannot be filled, or null when it can. */
export function fillProblem(part: SecretPart, value: string): string | null {
  if (value.length < (part === 'username' ? MIN_USERNAME_LENGTH : MIN_SECRET_LENGTH)) {
    return SHORT_REASON;
  }
  if (/[\r\n]/.test(value)) {
    return 'This value has a line break; your Master types it.';
  }
  return null;
}

const ONE = /^\s*\{\{\s*secret:([^{}|]+?)\s*(?:\|\s*(username)\s*)?\}\}\s*$/i;
const ANY = /\{\{\s*secret:/i;

/** The placeholder when the text is exactly one, else null. */
export function parsePlaceholder(text: string): Placeholder | null {
  const match = ONE.exec(text);
  if (!match?.[1]) return null;
  return { name: match[1].trim(), part: match[2] ? 'username' : 'secret' };
}

/** Whether any string inside the value holds the start of a placeholder. */
export function hasPlaceholder(value: unknown, depth = 0): boolean {
  if (depth > 20) return true;
  if (typeof value === 'string') return ANY.test(value);
  if (Array.isArray(value)) return value.some((item) => hasPlaceholder(item, depth + 1));
  if (value !== null && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).some((item) =>
      hasPlaceholder(item, depth + 1),
    );
  }
  return false;
}

export function placeholderOf(name: string, part: SecretPart): string {
  return part === 'username' ? `{{secret:${name}|username}}` : `{{secret:${name}}}`;
}

/**
 * The host of a saved site, written as a link or a bare name: lower case, without
 * a leading `www.`. Null when it is not a host with at least one dot, so that a
 * site written as "com" can never match every page.
 */
export function siteHost(site: string): string | null {
  const raw = site.trim();
  if (raw === '') return null;
  let host: string;
  try {
    host = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`).hostname;
  } catch {
    return null;
  }
  host = host
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^www\./, '');
  return /^[a-z\d-]+(\.[a-z\d-]+)+$/.test(host) ? host : null;
}

/** The page is https and its host is the site's host or a subdomain of it. */
export function pageMatchesSite(page: string, site: string): boolean {
  const host = siteHost(site);
  if (host === null) return false;
  let url: URL;
  try {
    url = new URL(page);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return false;
  const pageHost = url.hostname
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^www\./, '');
  return pageHost === host || pageHost.endsWith(`.${host}`);
}

/** The entry with this name, compared case-insensitively and exactly; ambiguous names count as none. */
export function findLogin<T extends LoginName>(
  names: readonly T[],
  name: string,
): T | 'ambiguous' | null {
  const wanted = name.trim().toLowerCase();
  const found = names.filter((entry) => entry.name.trim().toLowerCase() === wanted);
  const distinct = new Set(found.map((entry) => `${entry.name}\n${entry.site}`));
  if (distinct.size > 1) return 'ambiguous';
  return found[0] ?? null;
}

/** The saved logins whose site one of these hosts belongs to, for the task. */
export function loginsFor<T extends LoginName>(names: readonly T[], hosts: readonly string[]): T[] {
  return names.filter((entry) =>
    hosts.some((host) =>
      pageMatchesSite(`https://${host.replace(/^https?:\/\//i, '')}`, entry.site),
    ),
  );
}

/** A button of a sign-in form. Only on a page with one may a login be filled. */
export const SIGN_IN_BUTTON =
  /^(sign ?in|log ?in|login|anmelden|einloggen)\b(?!.*\b(with|mit|using|via)\b)/;

/** Labels of a field a password goes into, and of one a user name goes into. */
const PASSWORD_FIELD = /\b(password|passwort|kennwort|passphrase|passcode|pin)\b/i;
const USERNAME_FIELD =
  /\b(e-?mail|user ?name|user|login|log in|sign in|account|benutzer(name)?|anmeldename|phone|telefon|identifier)\b/i;

/** Whether a field with this label takes this part of a login. */
export function fieldTakes(label: string, part: SecretPart): boolean {
  return part === 'secret' ? PASSWORD_FIELD.test(label) : USERNAME_FIELD.test(label);
}

/* -------------------------------------------------------------------------- */
/* The secrets file of the browser tool                                       */
/* -------------------------------------------------------------------------- */

/**
 * One line of the browser tool's secrets file (dotenv), quoted so that the value
 * comes back exactly; null when no quoting keeps it whole. The caller checks the
 * line with the tool's own parser before using it.
 */
export function secretsLine(key: string, value: string): string | null {
  if (/[\r\n]/.test(value) || value.endsWith('\\')) return null;
  for (const quote of ["'", '`']) {
    if (!value.includes(quote)) return `${key}=${quote}${value}${quote}`;
  }
  if (!value.includes('"') && !/\\[nr]/.test(value)) {
    return `${key}="${value}"`;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Masking                                                                    */
/* -------------------------------------------------------------------------- */

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** How a typed value can be written back in tool output: as is, quoted in code, in a link, in HTML. */
function writings(value: string): string[] {
  const json = JSON.stringify(value).slice(1, -1);
  const singleQuoted = json.replace(/\\"/g, '"').replace(/'/g, "\\'");
  const html = value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  let link = value;
  try {
    link = encodeURIComponent(value);
  } catch {
    // A lone surrogate cannot be put in a link, so it is not written that way either.
  }
  // As a form sends it, and as JSON inside a JSON string.
  const form = new URLSearchParams({ v: value }).toString().slice(2);
  const twice = JSON.stringify(json).slice(1, -1);
  return [
    ...new Set([value, json, singleQuoted, html, link, link.replace(/%20/g, '+'), form, twice]),
  ];
}

/**
 * Matches the text with any whitespace between its characters, as pages and code reflow
 * it, in any case: a page may show a user name in capitals.
 */
function spaced(text: string): RegExp {
  const chars = [...text.replace(/\s+/g, '')];
  return new RegExp(chars.map(escapeRegExp).join('\\s*'), 'gi');
}

/** A piece of a password this long is hidden wherever it appears. */
export const PIECE_LENGTH = 4;

interface Hidden {
  placeholder: string;
  /** The value without whitespace. */
  value: string;
  patterns: RegExp[];
  /** The squeezed writings, for a value cut off at the end of a text. */
  heads: string[];
  /** For a password: every piece of PIECE_LENGTH characters, so that a part is hidden too. */
  pieces: Set<string> | null;
}

/**
 * The keys of the browser tool's secrets file: `LOGIN_U_<hex>` for a user name and
 * `LOGIN_S_<hex>` for a password, so whatever reads the file knows which is which.
 */
export function loginKey(part: SecretPart, hex: string): string {
  return `LOGIN_${part === 'username' ? 'U' : 'S'}_${hex}`;
}

/** Which part a key of the secrets file holds; a key of another shape counts as a password. */
export function keyPart(key: string): SecretPart {
  return key.startsWith('LOGIN_U_') ? 'username' : 'secret';
}

/**
 * Hides the values of this task's logins, in memory only, in any output: strings,
 * arrays and objects alike, returned as a copy of the same shape. A password is
 * hidden even in pieces; a user name only whole, as it may share words with
 * ordinary text such as an email domain.
 */
export class SecretMasker {
  private hidden: Hidden[] = [];
  private readonly keys: { pattern: RegExp; placeholder: string }[] = [];

  get size(): number {
    return this.hidden.length + this.keys.length;
  }

  add(name: string, part: SecretPart, value: string): void {
    this.addAs(placeholderOf(name, part), part, value);
  }

  /** Hides the value behind the given text. */
  addAs(placeholder: string, part: SecretPart, value: string): void {
    const squeezed = value.replace(/\s+/g, '');
    if (squeezed === '') return;
    if (this.hidden.some((h) => h.placeholder === placeholder && h.value === squeezed)) return;
    const forms = writings(value).filter((form) => form.replace(/\s+/g, '') !== '');
    let pieces: Set<string> | null = null;
    if (part === 'secret' && squeezed.length >= PIECE_LENGTH) {
      pieces = new Set();
      for (let i = 0; i + PIECE_LENGTH <= squeezed.length; i += 1) {
        pieces.add(squeezed.slice(i, i + PIECE_LENGTH));
      }
    }
    this.hidden.push({
      placeholder,
      value: squeezed,
      patterns: forms.map(spaced),
      heads: forms.map((form) => form.replace(/\s+/g, '')),
      pieces,
    });
    this.hidden.sort((a, b) => longest(b) - longest(a));
  }

  /** The browser tool writes `<secret>KEY</secret>` for a value; the model sees the placeholder. */
  addKey(key: string, placeholder: string): void {
    this.keys.push({
      pattern: new RegExp(`(?:<secret>)?${escapeRegExp(key)}(?:</secret>)?`, 'g'),
      placeholder,
    });
  }

  /** True when the text holds a value, a piece of a password or a key. */
  exposes(text: string): boolean {
    return this.maskText(text) !== text;
  }

  maskText(text: string): string {
    if (this.size === 0) return text;
    let out = text;
    for (const { pattern, placeholder } of this.keys) {
      pattern.lastIndex = 0;
      out = out.replace(pattern, placeholder);
    }
    for (const entry of this.hidden) {
      for (const pattern of entry.patterns) {
        pattern.lastIndex = 0;
        out = out.replace(pattern, entry.placeholder);
      }
    }
    for (const entry of this.hidden) {
      out = maskPieces(out, entry);
    }
    return this.maskCutEnd(out);
  }

  /** A copy of the value with every string masked; the same shape comes back. */
  mask<T>(value: T, depth = 0): T {
    if (this.size === 0) return value;
    if (typeof value === 'string') return this.maskText(value) as T;
    if (depth > 40) return '(hidden: too deep to check)' as T;
    if (Array.isArray(value)) return value.map((item: unknown) => this.mask(item, depth + 1)) as T;
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([key, item]) => [
          this.maskText(key),
          this.mask(item, depth + 1),
        ]),
      ) as T;
    }
    return value;
  }

  /**
   * Output is often cut to a length. When a text ends with the first characters of a
   * value (at least 4), that end is hidden as well.
   */
  private maskCutEnd(text: string): string {
    const tail = text.slice(-400);
    const offset = text.length - tail.length;
    // The characters of the end without whitespace, and where each one stands.
    const at: number[] = [];
    let chars = '';
    for (let i = 0; i < tail.length; i += 1) {
      const char = tail.charAt(i);
      if (!/\s/.test(char)) {
        at.push(i);
        chars += char;
      }
    }
    for (const entry of this.hidden) {
      for (const head of entry.heads) {
        for (let n = Math.min(head.length - 1, chars.length); n >= 4; n -= 1) {
          if (chars.endsWith(head.slice(0, n))) {
            const from = offset + (at[at.length - n] ?? 0);
            return `${text.slice(0, from)}${entry.placeholder}`;
          }
        }
      }
    }
    return text;
  }
}

/**
 * Hides every run of characters that is a piece of the password, at least
 * PIECE_LENGTH long: a value cut by the page, or with letters taken away, still
 * shows nothing of it. Whitespace inside a run is passed over.
 */
function maskPieces(text: string, entry: Hidden): string {
  const { pieces } = entry;
  if (!pieces) return text;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const first = text.charAt(i);
    if (!/\s/.test(first)) {
      // The next PIECE_LENGTH characters that are not whitespace, and where they end.
      let seen = '';
      let j = i;
      while (j < text.length && seen.length < PIECE_LENGTH) {
        const char = text.charAt(j);
        if (!/\s/.test(char)) seen += char;
        j += 1;
      }
      if (seen.length === PIECE_LENGTH && pieces.has(seen)) {
        // Grow the run while it stays a piece of the value.
        let run = seen;
        let end = j;
        while (end < text.length) {
          const char = text.charAt(end);
          if (!/\s/.test(char)) {
            if (!entry.value.includes(run + char)) break;
            run += char;
          }
          end += 1;
        }
        out += entry.placeholder;
        i = end;
        continue;
      }
    }
    out += first;
    i += 1;
  }
  return out;
}

function longest(entry: Hidden): number {
  return Math.max(0, ...entry.heads.map((head) => head.length));
}
