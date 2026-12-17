/**
 * Text from experts and websites is plain text. A link is opened only when it
 * is https and its host is one of the expert's own sites (or a subdomain).
 */

/** The address to open, or null when the text must stay text. */
export function safeLink(value: unknown, sites: readonly string[]): string | null {
  if (typeof value !== 'string') return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return null;
  const host = url.hostname.toLowerCase();
  const allowed = sites.some((site) => {
    const name = site.toLowerCase();
    return host === name || host.endsWith(`.${name}`);
  });
  return allowed ? url.href : null;
}
