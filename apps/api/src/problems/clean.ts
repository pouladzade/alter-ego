import { homedir } from 'node:os';

/**
 * Takes out what a problem report does not need and what should not be passed
 * on when the owner copies it: what follows `?` in addresses, email addresses,
 * long keys, and the name of the home folder.
 */
export function clean(text: string, max: number): string {
  const safe = text
    .replaceAll(homedir(), '~')
    .replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/g, '$1')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{32,}\b/gi, '[key]');
  return safe.length <= max ? safe : `${safe.slice(0, max - 1)}…`;
}

/** What makes two problems the same one: the words without numbers and ids. */
export function kindOf(message: string): string {
  return message
    .toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '#')
    .replace(/\d+/g, '#')
    .slice(0, 200);
}
