import { describe, it, expect } from 'vitest';
import {
  assertSafeHeaderValue,
  assertSafeMailbox,
  buildTextMime,
  encodeSubject,
  isWellFormedMessageId,
  makeMessageId,
  parseSingleMailbox,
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

  it('rejects unbalanced or nested angle brackets', () => {
    expect(isWellFormedMessageId('<unbalanced@x.test')).toBe(false);
    expect(isWellFormedMessageId('unbalanced@x.test>')).toBe(false);
    expect(isWellFormedMessageId('<<nested@x.test>>')).toBe(false);
    expect(isWellFormedMessageId('a<b@x.test>')).toBe(false);
  });
});

describe('single-mailbox validation', () => {
  it('accepts a bare address and a display-name form', () => {
    expect(parseSingleMailbox('recruiter@example.test')).toBe('recruiter@example.test');
    expect(parseSingleMailbox('Jane Recruiter <recruiter@example.test>')).toBe(
      'recruiter@example.test',
    );
    expect(parseSingleMailbox('"Jane, Recruiter" <recruiter@example.test>')).toBe(
      'recruiter@example.test',
    );
  });

  it('rejects multiple, malformed, or injected addresses', () => {
    expect(parseSingleMailbox('a@example.test, b@example.test')).toBeNull();
    expect(parseSingleMailbox('a@example.test, b@example.test <a@example.test>')).toBeNull();
    expect(parseSingleMailbox('<a@example.test>, <b@example.test>')).toBeNull();
    expect(parseSingleMailbox('a@example.test <b@example.test>')).toBeNull();
    expect(parseSingleMailbox('not-an-address')).toBeNull();
    expect(parseSingleMailbox('a@b@c')).toBeNull();
    expect(parseSingleMailbox('a@')).toBeNull();
    expect(parseSingleMailbox('@example.test')).toBeNull();
    expect(parseSingleMailbox('a\r\nBcc: evil@x.test')).toBeNull();
  });

  it('assertSafeMailbox throws on anything but a single mailbox', () => {
    expect(() => assertSafeMailbox('victim@example.test, other@example.test', 'To')).toThrow(
      /exactly one mailbox/,
    );
    expect(assertSafeMailbox('Jane Recruiter <recruiter@example.test>', 'From')).toBe(
      'recruiter@example.test',
    );
  });
});

describe('RFC 2047 long subjects', () => {
  it('splits a long UTF-8 subject into <= 75-char encoded-words', () => {
    const subject = 'caf\u00e9 '.repeat(200).trim();
    const encoded = encodeSubject(subject);
    expect(encoded).toContain('=?UTF-8?B?');
    // Each folded encoded-word must be within the RFC 2047 75-char limit.
    const words = encoded.split('\r\n ');
    expect(words.length).toBeGreaterThan(1);
    for (const word of words) {
      expect(word.length).toBeLessThanOrEqual(75);
      expect(word).toMatch(/^=\?UTF-8\?B\?[A-Za-z0-9+/]+=*\?=$/);
    }
    // The whole subject round-trips when each word is decoded independently.
    const decoded = words
      .map((w) => Buffer.from(w.slice(10, -2), 'base64').toString('utf8'))
      .join('');
    expect(decoded).toBe(subject);
  });

  it('leaves a short ASCII subject unchanged', () => {
    expect(encodeSubject('Re: Interview')).toBe('Re: Interview');
  });
});
