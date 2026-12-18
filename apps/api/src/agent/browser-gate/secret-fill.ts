/**
 * A saved login is filled in only on its own site, and the model never sees it.
 * Specification: tasks/22-fill-secrets-on-their-own-site.md. Everything here is
 * pure: the gate decides with it, and the masker hides what was filled.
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

/** What the gate needs of the vault, and nothing more. */
export interface TaskSecrets {
  /** Every entry that has a site. */
  names(): LoginName[];
  isOpen(): boolean;
  /** The value, or null when the vault is locked, the entry is gone or has no such part. */
  valueOf(name: string, part: SecretPart): string | null;
  /** Writes the audit row and the line in the task's timeline. Never given the value. */
  recordFill(fill: { name: string; host: string; allowed: boolean; reason: string }): void;
}

const ONE = /^\s*\{\{\s*secret:([^{}|]+?)\s*(?:\|\s*(username)\s*)?\}\}\s*$/i;
const ANY = /\{\{\s*secret:/i;

/** Values shorter than this cannot be hidden safely: they turn up in ordinary text. */
export const MIN_SECRET_LENGTH = 6;
export const MIN_USERNAME_LENGTH = 3;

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
export function findLogin(
  names: readonly LoginName[],
  name: string,
): LoginName | 'ambiguous' | null {
  const wanted = name.trim().toLowerCase();
  const found = names.filter((entry) => entry.name.trim().toLowerCase() === wanted);
  if (found.length > 1) return 'ambiguous';
  return found[0] ?? null;
}

/** The saved logins whose site one of these hosts belongs to, for the task's prompt. */
export function loginsFor(names: readonly LoginName[], hosts: readonly string[]): LoginName[] {
  return names.filter((entry) =>
    hosts.some((host) =>
      pageMatchesSite(`https://${host.replace(/^https?:\/\//i, '')}`, entry.site),
    ),
  );
}

/** Labels of a field a password goes into, and of one a user name goes into. */
const PASSWORD_FIELD = /\b(password|passwort|kennwort|passphrase|passcode|pin)\b/i;
const USERNAME_FIELD =
  /\b(e-?mail|user ?name|user|login|log in|sign in|account|benutzer(name)?|anmeldename|phone|telefon|identifier)\b/i;

/** Whether a field with this label takes this part of a login. */
export function fieldTakes(label: string, part: SecretPart): boolean {
  return part === 'secret' ? PASSWORD_FIELD.test(label) : USERNAME_FIELD.test(label);
}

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
  return [...new Set([value, json, singleQuoted, html, link, link.replace(/%20/g, '+')])];
}

/** Matches the text with any whitespace between its characters, as pages and code reflow it. */
function spaced(text: string): RegExp {
  const chars = [...text.replace(/\s+/g, '')];
  return new RegExp(chars.map(escapeRegExp).join('\\s*'), 'g');
}

interface Hidden {
  placeholder: string;
  patterns: RegExp[];
  /** The squeezed writings, for a value cut off at the end of a text. */
  heads: string[];
}

/**
 * Remembers the values filled in this task, in memory only, and hides them in
 * any output: strings, arrays and objects alike, returned as a copy of the same
 * shape. The longest value is hidden first, so a value inside another cannot
 * leave a piece of the longer one.
 */
export class SecretMasker {
  private hidden: Hidden[] = [];

  get size(): number {
    return this.hidden.length;
  }

  add(name: string, part: SecretPart, value: string): void {
    const placeholder = placeholderOf(name, part);
    if (
      this.hidden.some(
        (h) => h.placeholder === placeholder && h.patterns[0]?.source === spaced(value).source,
      )
    ) {
      return;
    }
    const forms = writings(value).filter((form) => form.replace(/\s+/g, '') !== '');
    this.hidden.push({
      placeholder,
      patterns: forms.map(spaced),
      heads: forms.map((form) => form.replace(/\s+/g, '')),
    });
    this.hidden.sort((a, b) => longest(b) - longest(a));
  }

  maskText(text: string): string {
    if (this.hidden.length === 0) return text;
    let out = text;
    for (const entry of this.hidden) {
      for (const pattern of entry.patterns) {
        pattern.lastIndex = 0;
        out = out.replace(pattern, entry.placeholder);
      }
    }
    return this.maskCutEnd(out);
  }

  /** A copy of the value with every string masked; the same shape comes back. */
  mask<T>(value: T, depth = 0): T {
    if (this.hidden.length === 0) return value;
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

function longest(entry: Hidden): number {
  return Math.max(0, ...entry.heads.map((head) => head.length));
}
