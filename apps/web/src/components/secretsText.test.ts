import { describe, expect, it } from 'vitest';
import type { SecretEntry } from '@alter-ego/shared';
import { codeGroups, filterEntries, isLockedError, plainError, siteLabel } from './secretsText';

const entry = (name: string, site: string | null): SecretEntry => ({
  id: name,
  name,
  site,
  createdAt: '2026-12-18T10:00:00.000Z',
  updatedAt: '2026-12-18T10:00:00.000Z',
});

describe('secrets text', () => {
  it('keeps the server sentence and hides the status code', () => {
    expect(
      plainError(new Error('request failed (400): Wrong passphrase or recovery code.'), 'x'),
    ).toBe('Wrong passphrase or recovery code.');
    expect(plainError(new Error('request failed (500)'), 'Try again.')).toBe('Try again.');
    expect(plainError('nope', 'Try again.')).toBe('Try again.');
  });

  it('knows a locked vault', () => {
    expect(isLockedError(new Error('request failed (409): Open the vault first.'))).toBe(true);
    expect(isLockedError(new Error('request failed (409): a keyring already exists'))).toBe(false);
  });

  it('filters by every word in the name or site', () => {
    const all = [entry('Bank login', 'https://bank.example'), entry('Wi-Fi', null)];
    expect(filterEntries(all, '').map((e) => e.name)).toEqual(['Bank login', 'Wi-Fi']);
    expect(filterEntries(all, 'bank EXAMPLE').map((e) => e.name)).toEqual(['Bank login']);
    expect(filterEntries(all, 'wi')).toHaveLength(1);
  });

  it('shows a site by its host', () => {
    expect(siteLabel('https://www.github.com/login')).toBe('github.com');
    expect(siteLabel('bank.example')).toBe('bank.example');
    expect(siteLabel(null)).toBeNull();
  });

  it('splits a recovery code into its groups', () => {
    expect(codeGroups('ABCD-EFGH-JKMN')).toEqual(['ABCD', 'EFGH', 'JKMN']);
  });
});
