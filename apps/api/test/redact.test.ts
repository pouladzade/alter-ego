import { describe, it, expect } from 'vitest';
import { Redactor, redactSecrets } from '../src/integrations/redact';
import { sanitizeHtmlBody } from '../src/integrations/sanitize';

describe('token redaction', () => {
  it('never leaks a registered secret in output', () => {
    const accessToken = 'ya29.a0-synthetic-access-token';
    const refreshToken = '1//0-synthetic-refresh-token';
    const redactor = new Redactor();
    redactor.register(accessToken);
    redactor.register(refreshToken);

    const message = `gmail api returned 401 with ${accessToken} and ${refreshToken}`;
    const redacted = redactor.redact(message);

    expect(redacted).not.toContain(accessToken);
    expect(redacted).not.toContain(refreshToken);
    expect(redacted).toContain('[REDACTED]');
  });

  it('redacts multiple occurrences of the same secret', () => {
    const token = 'super-secret-token';
    const out = redactSecrets(`a ${token} b ${token} c`, [token]);
    expect(out).toBe('a [REDACTED] b [REDACTED] c');
  });

  it('leaves unrelated text untouched', () => {
    expect(redactSecrets('no secrets here', ['abc123'])).toBe('no secrets here');
  });
});

describe('HTML sanitization', () => {
  it('strips scripts, tags, and decodes entities', () => {
    const html =
      '<html><head><style>.x{}</style></head><body><script>alert(1)</script>' +
      '<p>Hello <b>world</b>&nbsp;&amp; welcome.</p></body></html>';
    const text = sanitizeHtmlBody(html);
    expect(text).toBe('Hello world & welcome.');
    expect(text).not.toContain('<script');
    expect(text).not.toContain('alert(1)');
  });
});
