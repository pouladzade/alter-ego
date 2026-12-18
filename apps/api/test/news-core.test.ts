import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  endOfQuietHours,
  isOnSites,
  keyOfAddress,
  normalizeAddress,
  showFrom,
} from '../src/news/news-core';

describe('normalizeAddress', () => {
  it('drops the query, keeps the path and hash, and drops a trailing slash', () => {
    expect(normalizeAddress('https://mail.google.com/mail/u/0/#inbox/abc')).toBe(
      'https://mail.google.com/mail/u/0/#inbox/abc',
    );
    expect(normalizeAddress('https://mail.google.com/mail/u/0/?ui=2#inbox/abc')).toBe(
      'https://mail.google.com/mail/u/0/#inbox/abc',
    );
    expect(normalizeAddress('https://mail.google.com/mail/u/0/#inbox/abc/')).toBe(
      'https://mail.google.com/mail/u/0/#inbox/abc',
    );
  });

  it('keeps the root path', () => {
    expect(normalizeAddress('https://example.com/?a=b')).toBe('https://example.com/');
  });
});

describe('keyOfAddress', () => {
  it('is the sha256 hex of the address', () => {
    expect(keyOfAddress('x')).toBe(createHash('sha256').update('x').digest('hex'));
  });

  it('mixes a value that changes with new content into the key', () => {
    expect(keyOfAddress('x', 'a')).toBe(createHash('sha256').update('x\na').digest('hex'));
    expect(keyOfAddress('x', 'a')).not.toBe(keyOfAddress('x', 'b'));
  });
});

describe('isOnSites', () => {
  it('matches the bare host of one of the sites', () => {
    expect(isOnSites('https://mail.google.com/mail/', ['mail.google.com'])).toBe(true);
    expect(isOnSites('https://www.mail.google.com/mail/', ['mail.google.com'])).toBe(true);
    expect(isOnSites('https://other.example/', ['mail.google.com'])).toBe(false);
    expect(isOnSites('not a url', ['mail.google.com'])).toBe(false);
  });
});

describe('quiet hours', () => {
  const at = (day: number, hour: number, minute = 0): Date => new Date(2026, 11, day, hour, minute);

  it('shows what is found in the evening in the morning, once', () => {
    expect(showFrom(at(17, 23), { from: '22:00', to: '07:00' })).toEqual(at(18, 7));
  });

  it('shows what is found before dawn on the same morning', () => {
    expect(showFrom(at(18, 2), { from: '22:00', to: '07:00' })).toEqual(at(18, 7));
  });

  it('leaves what is found outside quiet hours alone', () => {
    expect(showFrom(at(17, 12), { from: '22:00', to: '07:00' })).toEqual(at(17, 12));
    expect(showFrom(at(17, 7), { from: '22:00', to: '07:00' })).toEqual(at(17, 7));
  });

  it('uses the end of a same-day window', () => {
    expect(showFrom(at(17, 2), { from: '01:00', to: '03:00' })).toEqual(at(17, 3));
    expect(showFrom(at(17, 4), { from: '01:00', to: '03:00' })).toEqual(at(17, 4));
  });

  it('null means no quiet hours', () => {
    expect(showFrom(at(17, 23), null)).toEqual(at(17, 23));
    expect(endOfQuietHours(at(17, 23), null)).toEqual(at(17, 23));
  });
});
