import type { SecretEntry } from '@alter-ego/shared';

/** How long a shown secret stays on screen before it hides itself. */
export const SHOW_FOR_MS = 30_000;

/** The server's own sentence from "request failed (400): …", or a plain fallback. */
export function plainError(err: unknown, fallback: string): string {
  const text = err instanceof Error ? err.message : '';
  const match = /^request failed \(\d+\): (.+)$/s.exec(text);
  if (match?.[1]) return match[1];
  return fallback;
}

/** True when the request failed because the vault is locked. */
export function isLockedError(err: unknown): boolean {
  return err instanceof Error && /\(409\)/.test(err.message) && /open the vault/i.test(err.message);
}

/** Entries whose name or site holds every word of the filter, case ignored. */
export function filterEntries(entries: readonly SecretEntry[], query: string): SecretEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...entries];
  return entries.filter((entry) => {
    const text = `${entry.name} ${entry.site ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** "github.com" from "https://github.com/login"; anything else as written. */
export function siteLabel(site: string | null): string | null {
  if (!site) return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(site) ? site : `https://${site}`);
    return url.hostname.replace(/^www\./, '');
  } catch {
    return site;
  }
}

/** The recovery code in its groups, one group per cell, for a calm, legible block. */
export function codeGroups(code: string): string[] {
  return code.split('-').filter(Boolean);
}
