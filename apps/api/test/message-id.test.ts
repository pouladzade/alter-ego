import { describe, it, expect } from 'vitest';
import {
  assertSafeHeaderValue,
  buildTextMime,
  encodeSubject,
  isWellFormedMessageId,
  makeMessageId,
} from '../src/integrations/message-id';

describe('header injection safety', () => {
  it('rejects CR/LF and null bytes in header values', () => {
    expect(() => assertSafeHeaderValue('a\r\nBcc: evil@x.test', 'To')).toThrow(/line break/);
    expect(() => assertSafeHeaderValue('a\nBcc: evil@x.test', 'To')).toThrow(/line break/);
    expect(() => assertSafeHeaderValue('a\0b', 'From')).toThrow(/null byte/);
    expect(() => assertSafeHeaderValue('plain@example.test', 'To')).not.toThrow();
  });

  it('rejects a build with an injected recipient', () => {
    expect(() =>
      buildTextMime({
        from: 'owner@example.test',
        to: 'victim@example.test\r\nBcc: attacker@evil.test',
        subject: 'hi',
        body: 'body',
        messageId: makeMessageId('1'),
      }),
    ).toThrow();
  });

  it('never emits an untrusted X-Thread-Id header', () => {
    const mime = buildTextMime({
      from: 'owner@example.test',
      to: 'to@example.test',
      subject: 'hi',
      body: 'body',
      messageId: makeMessageId('1'),
      inReplyTo: '<orig@mail.example>',
    });
    expect(mime).not.toContain('X-Thread-Id');
    expect(mime).toContain('In-Reply-To: <orig@mail.example>');
    expect(mime).toContain('References: <orig@mail.example>');
  });

  it('RFC 2047-encodes a UTF-8 subject and leaves ASCII subjects unchanged', () => {
    expect(encodeSubject('Re: Interview')).toBe('Re: Interview');
    const encoded = encodeSubject('Entrevista — café ☕');
    expect(encoded).toMatch(/^=\?UTF-8\?B\?.*\?=$/);
    expect(encoded).not.toContain('☕');
  });
});

describe('message id validation', () => {
  it('accepts well-formed message ids and rejects injection', () => {
    expect(isWellFormedMessageId('<msg-1@mail.example>')).toBe(true);
    expect(isWellFormedMessageId('msg-1@mail.example')).toBe(true);
    expect(isWellFormedMessageId('<a\r\nb@x>')).toBe(false);
    expect(isWellFormedMessageId('no-at-sign')).toBe(false);
  });
});
