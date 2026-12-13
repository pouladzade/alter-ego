/**
 * Loopback host/origin validation for the local-only deployment. These helpers
 * derive the effective endpoint from the bound socket and compare the request's
 * `Host` and `Origin` headers against it. They never trust caller-supplied
 * forwarding headers (`X-Forwarded-Host`, `Forwarded`, and friends), which a
 * local attacker or misconfigured proxy could spoof.
 */

export const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '::ffff:127.0.0.1']);

/** Splits a `Host` header value into its host and port (port is `''` when omitted). */
export function splitHostPort(value: string): { host: string; port: string } {
  const trimmed = value.trim();
  if (trimmed.startsWith('[')) {
    const close = trimmed.indexOf(']');
    if (close < 0) {
      return { host: trimmed, port: '' };
    }
    const host = trimmed.slice(1, close);
    const rest = trimmed.slice(close + 1);
    return { host, port: rest.startsWith(':') ? rest.slice(1) : '' };
  }
  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon < 0) {
    return { host: trimmed, port: '' };
  }
  return { host: trimmed.slice(0, lastColon), port: trimmed.slice(lastColon + 1) };
}

/** Normalizes a host name for comparison (lowercase, strip IPv6 brackets). */
export function normalizeHost(host: string): string {
  let normalized = host.trim().toLowerCase();
  if (normalized.startsWith('[') && normalized.endsWith(']')) {
    normalized = normalized.slice(1, -1);
  }
  return normalized;
}

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(normalizeHost(host));
}

export interface ParsedOrigin {
  scheme: string;
  host: string;
  /** Empty string when the URL omits an explicit port (defaults to the scheme default). */
  port: string;
}

/** Parses an `Origin` header value; returns `null` for missing or invalid origins. */
export function parseOrigin(origin: string | undefined): ParsedOrigin | null {
  if (!origin) {
    return null;
  }
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    return { scheme: url.protocol.slice(0, -1), host: url.hostname, port: url.port };
  } catch {
    return null;
  }
}

/**
 * True when the request `Host` header names a loopback endpoint on the
 * effective port. This is the DNS-rebinding gate: a rebinding attacker's Host
 * is a non-loopback name, and a port mismatch is treated as unexpected too.
 */
export function isExpectedLoopbackHost(hostHeader: string, effectivePort: string): boolean {
  const { host, port } = splitHostPort(hostHeader);
  if (!isLoopbackHost(host)) {
    return false;
  }
  const hostPort = port === '' ? '80' : port;
  return hostPort === effectivePort;
}

/**
 * True when an `Origin` is same-origin with this loopback service: `http`
 * scheme (loopback has no TLS), a loopback host, and the effective port.
 */
export function isSameOriginLoopback(origin: ParsedOrigin, effectivePort: string): boolean {
  if (origin.scheme !== 'http') {
    return false;
  }
  if (!isLoopbackHost(origin.host)) {
    return false;
  }
  const originPort = origin.port === '' ? '80' : origin.port;
  return originPort === effectivePort;
}
