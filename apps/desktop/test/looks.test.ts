import { describe, expect, it } from 'vitest';
import type { DesktopState } from '@alter-ego/shared';
import { canReplace, engineAddress, isOwnPage, isWebLink, NOT_RUNNING, shown } from '../src/looks';

const working: DesktopState = { look: 'busy', label: 'Working', canStop: true, voice: false };

describe('the icon near the clock', () => {
  it('shows what the page reports, and never an old report without the engine', () => {
    expect(shown('up', working)).toBe(working);
    expect(shown('down', working)).toBe(NOT_RUNNING);
    expect(shown('unknown', null).label).toBe('Connecting');
    expect(shown('up', null).canStop).toBe(false);
  });
});

describe('taking over a new version', () => {
  const versions = { own: '/app/a', current: '/app/b' };
  const now = { engine: 'up' as const, inUse: false, state: working };

  it('waits until nobody uses the window', () => {
    expect(canReplace(versions, now)).toBe(true);
    expect(canReplace(versions, { ...now, inUse: true })).toBe(false);
    expect(canReplace(versions, { ...now, state: { ...working, voice: true } })).toBe(false);
    expect(canReplace(versions, { ...now, engine: 'down' })).toBe(false);
  });

  it('does nothing without a new version', () => {
    expect(canReplace({ own: '/app/a', current: '/app/a' }, now)).toBe(false);
    expect(canReplace({ own: '/app/a', current: null }, now)).toBe(false);
  });
});

describe('what may open in the window', () => {
  const engine = engineAddress(undefined);

  it('is the app on this computer only', () => {
    expect(isOwnPage('http://127.0.0.1:3000/#/talk', engine)).toBe(true);
    for (const other of [
      'http://127.0.0.1:3001/',
      'https://www.example.org/',
      'http://127.0.0.1:3000.example.org/',
      'file:///etc/passwd',
      '',
    ]) {
      expect(isOwnPage(other, engine)).toBe(false);
    }
    expect(() => engineAddress('https://www.example.org/')).toThrow('on this computer');
  });

  it('hands only web links to the browser', () => {
    expect(isWebLink('https://www.example.org/')).toBe(true);
    expect(isWebLink('file:///etc/passwd')).toBe(false);
    expect(isWebLink('javascript:alert(1)')).toBe(false);
  });
});
